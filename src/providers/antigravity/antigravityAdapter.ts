import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { join, isAbsolute, relative } from 'node:path';
import { realpath, mkdir } from 'node:fs/promises';
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientConnection,
} from '@agentclientprotocol/sdk';
import type {
  ContextUsage,
  ModelInfo,
  PromptOptions,
  ProviderAdapter,
  QuotaInfo,
  StreamEvent,
  ExecutionActivity,
} from '../provider.contract.ts';
import {
  antigravityEnvironment,
  assertAntigravityExecutionOptions,
  prepareAntigravityProfile,
  stopAntigravityProcess,
} from './antigravityRuntime.ts';

// CLI versions verified live for conversation-only execution (same restricted toolset, no extra capabilities).
export const VERIFIED_ANTIGRAVITY_VERSIONS = ['1.5.32', '1.6.2'];

export interface AntigravityHandle {
  executable: string;
  identity: string;
}
interface Turn {
  events: StreamEvent[];
  wake?: () => void;
  finished: boolean;
  request?: Promise<{ stopReason: string }>;
  activity: ExecutionActivity;
  receivedText?: boolean;
}
interface NativeSession {
  connection: ClientConnection;
  child: ChildProcessWithoutNullStreams;
  cwd: string;
  id?: string;
  turn?: Turn;
  closed: boolean;
  internalTools: Set<string>;
}
export type AntigravityRuntimeLauncher = (invocation: {
  executable: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}) => ChildProcessWithoutNullStreams;
interface AdapterOptions {
  runtimeRoot: string;
  checkAccess(): void;
  verify(): Promise<AntigravityHandle>;
  models(): Promise<ModelInfo[]>;
  quota(): Promise<QuotaInfo | undefined>;
  failure(reason: string): void;
  onContext?(thread: string, usage: ContextUsage): void;
  launch?: AntigravityRuntimeLauncher;
  log?(message: string): void;
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly capabilities = {
    cancel: true,
    resumeSession: true,
    readQuota: true,
    listModels: true,
    requestCompaction: false,
    resolvePermissionRequest: false,
    steer: false,
  };
  private handle?: AntigravityHandle;
  private readonly sessions = new Map<string, NativeSession>();
  private readonly children = new Set<NativeSession>();
  private readonly turns = new Map<string, Turn>();
  private readonly profiles = new Map<string, Promise<string>>();
  private disposed = false;
  private readonly options: AdapterOptions;

  constructor(options: AdapterOptions) {
    this.options = options;
  }
  canEnforceDelegation(): boolean {
    return false;
  }
  async connect(handle: unknown): Promise<void> {
    const value = handle as AntigravityHandle;
    if (!value || !isAbsolute(value.executable) || !value.identity)
      throw new Error('Native Google account metadata is required');
    this.handle = value;
  }
  private emit(turn: Turn, event: StreamEvent): void {
    turn.events.push(event);
    turn.wake?.();
    turn.wake = undefined;
  }
  private progress(
    state: NativeSession,
    title: string,
    detail: string,
    status = 'inProgress',
  ): void {
    const turn = state.turn;
    if (!turn || turn.finished) return;
    const completedAt = status === 'inProgress' ? undefined : Date.now();
    turn.activity = {
      ...turn.activity,
      title,
      detail,
      status,
      completedAt,
      durationMs: completedAt === undefined ? undefined : completedAt - turn.activity.startedAt!,
    };
    this.emit(turn, { type: 'activity', activity: turn.activity });
  }
  private async profile(cwd: string): Promise<string> {
    let pending = this.profiles.get(cwd);
    if (!pending) {
      pending = prepareAntigravityProfile(this.options.runtimeRoot, cwd);
      this.profiles.set(cwd, pending);
    }
    await pending;
    return prepareAntigravityProfile(this.options.runtimeRoot, cwd);
  }
  private async open(cwd: string, previous?: string): Promise<NativeSession> {
    const profile = await this.profile(cwd);
    if (this.disposed) throw new Error('Gemini (Antigravity) was stopped');
    const launch: AntigravityRuntimeLauncher =
      this.options.launch ??
      (({ executable, args, cwd, env }) =>
        spawn(executable, args, {
          cwd,
          env,
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        }));
    const child = launch({
      executable: this.handle!.executable,
      args: [
        'acp',
        '--app-data-dir',
        profile,
        '--cli_dir_name',
        'cli',
        '--sandbox',
        '--agent',
        'orpheus-conversation',
        '--include-default-customizations=false',
      ],
      cwd,
      env: antigravityEnvironment(),
    });
    child.stdin.on('error', () => {});
    const state = { child, cwd, closed: false, internalTools: new Set<string>() } as NativeSession;
    this.children.add(state);
    const stderr = createInterface({ input: child.stderr, crlfDelay: Infinity });
    stderr.on('line', (line: string) => {
      // Only surface the verified capacity diagnostic, never arbitrary native stderr.
      if (!state.turn || state.turn.finished || line.length > 4096) return;
      const retry =
        /Run: attempt (\d+) failed .*HTTP 503.*No capacity available.*retrying in ([\d.hmsµu]+)$/.exec(
          line,
        );
      if (!retry) return;
      const detail = `Native runtime reported HTTP 503: no model capacity. Retry ${retry[1]} waits ${retry[2]}.`;
      this.options.log?.(
        `Antigravity ACP: capacity retry session=${state.id} attempt=${retry[1]} wait=${retry[2]}`,
      );
      this.progress(state, 'Waiting for Gemini model capacity', detail);
    });
    const app = client()
      .onRequest('session/request_permission', ({ params }) => {
        if (params.sessionId === state.id) {
          this.options.log?.(`Antigravity ACP: permission denied session=${state.id}`);
          this.progress(
            state,
            'Gemini request',
            'Unexpected native permission request denied by the conversation-only profile.',
          );
        }
        return { outcome: { outcome: 'cancelled' } };
      })
      .onNotification('session/update', ({ params }) => {
        if (!state.turn || state.turn.finished || params.sessionId !== state.id) return;
        const update = params.update;
        if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
          if (!state.turn.receivedText) {
            state.turn.receivedText = true;
            this.options.log?.(
              `Antigravity ACP: first text session=${state.id} elapsedMs=${Date.now() - state.turn.activity.startedAt!}`,
            );
            this.progress(state, 'Gemini is responding', 'Receiving native response text.');
          }
          this.emit(state.turn, {
            type: 'delta',
            text: update.content.text,
            itemId: typeof update.messageId === 'string' ? update.messageId : undefined,
          });
        }
        if (
          update.sessionUpdate === 'agent_thought_chunk' &&
          !state.turn.receivedText &&
          state.turn.activity.title !== 'Gemini is processing the request'
        )
          this.progress(
            state,
            'Gemini is processing the request',
            'Native processing activity received; response text is pending.',
          );
        if (
          update.sessionUpdate === 'usage_update' &&
          typeof update.used === 'number' &&
          typeof update.size === 'number' &&
          update.used >= 0 &&
          update.size > 0
        )
          this.options.onContext?.(state.id!, {
            totalTokens: update.used,
            modelContextWindow: update.size,
            observedAt: Date.now(),
          });
        if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          if (update.sessionUpdate === 'tool_call' && update.name === 'manage_task')
            state.internalTools.add(update.toolCallId);
          if (
            !state.internalTools.has(update.toolCallId) ||
            (update.name && update.name !== 'manage_task')
          ) {
            this.options.failure(
              'The native conversation profile exposed an unexpected tool. Execution is blocked.',
            );
            void this.close(state).catch((error: Error) => this.options.failure(error.message));
          }
        }
      });
    state.connection = app.connect(
      ndJsonStream(
        Writable.toWeb(child.stdin),
        Readable.toWeb(child.stdout) as Parameters<typeof ndJsonStream>[1],
      ),
    );
    const failed = (message: string) => {
      if (state.turn && !state.turn.finished) {
        this.progress(state, 'Gemini request failed', message, 'failed');
        this.emit(state.turn, { type: 'error', message });
        state.turn.finished = true;
        state.turn.wake?.();
      }
    };
    child.once('error', () => {
      state.closed = true;
      this.children.delete(state);
      state.connection.close();
      failed('Native Antigravity runtime could not start');
    });
    child.once('close', () => {
      stderr.close();
      state.closed = true;
      this.children.delete(state);
      state.connection.close();
      failed('Native Antigravity runtime disconnected');
    });
    try {
      const initialized = await state.connection.agent.request(
        'initialize',
        {
          protocolVersion: PROTOCOL_VERSION,
          clientInfo: { name: 'orpheus', version: '0.0.1' },
          clientCapabilities: {},
        },
        { cancellationSignal: AbortSignal.timeout(20_000), stopWaitingOnCancel: true },
      );
      if (
        initialized.protocolVersion !== PROTOCOL_VERSION ||
        !VERIFIED_ANTIGRAVITY_VERSIONS.includes(initialized.agentInfo?.version ?? '')
      )
        throw new Error(
          'This Antigravity runtime version has not been verified for conversation-only execution',
        );
      const result = previous
        ? await state.connection.agent.request(
            'session/load',
            {
              sessionId: previous,
              cwd,
              mcpServers: [],
            },
            { cancellationSignal: AbortSignal.timeout(20_000), stopWaitingOnCancel: true },
          )
        : await state.connection.agent.request(
            'session/new',
            { cwd, mcpServers: [] },
            { cancellationSignal: AbortSignal.timeout(20_000), stopWaitingOnCancel: true },
          );
      const tier = (result._meta?.antigravity as { tier?: { id?: string } } | undefined)?.tier?.id;
      if (tier !== 'free-tier')
        throw new Error(
          'This native Google plan entitlement has not been verified for subscription-only execution',
        );
      state.id =
        previous ??
        ('sessionId' in result && typeof result.sessionId === 'string'
          ? result.sessionId
          : undefined);
      if (!state.id) throw new Error('Native Antigravity session identity was not returned');
      this.sessions.set(state.id, state);
      return state;
    } catch (error) {
      this.options.failure((error as Error).message);
      await this.close(state);
      throw error;
    }
  }

  async submitPrompt(
    threadRef: string | undefined,
    prompt: string,
    options: PromptOptions = {},
  ): Promise<{ threadRef: string }> {
    if (this.disposed || !this.handle) throw new Error('Gemini (Antigravity) is not connected');
    this.options.checkAccess();
    assertAntigravityExecutionOptions(options);
    const text = [options.instructions, prompt].filter(Boolean).join('\n\n');
    if (/^\s*\//.test(prompt) || /^\s*\//.test(text))
      throw new Error(
        'Native Antigravity slash commands are disabled in the conversation-only profile',
      );
    options.signal?.throwIfAborted();
    const current = await this.options.verify();
    if (current.identity !== this.handle.identity || current.executable !== this.handle.executable)
      throw new Error(
        'Native Google identity or executable changed; check authentication before continuing',
      );
    const base = options.conversationDirectory;
    if (!base || !isAbsolute(base))
      throw new Error('An Orpheus-owned conversation directory is required');
    const directory = join(base, 'antigravity');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const cwd = await realpath(directory);
    const owned = await realpath(base);
    const within = relative(owned, cwd);
    if (!within || within === '..' || within.startsWith('..') || isAbsolute(within))
      throw new Error('Unverified Antigravity conversation directory');
    let state = threadRef ? this.sessions.get(threadRef) : undefined;
    if (state?.turn && !state.turn.finished)
      throw new Error('This native Antigravity session already has an active turn');
    if (state?.closed) state = undefined;
    if (state && state.cwd !== cwd)
      throw new Error('The native session belongs to another conversation directory');
    if (!state) state = await this.open(cwd, threadRef);
    await this.profile(cwd);
    options.signal?.throwIfAborted();
    if (this.disposed || state.closed) throw new Error('Gemini (Antigravity) was stopped');
    const id = state.id!;
    await options.onThreadReady?.(id);
    this.options.checkAccess();
    if (this.disposed || state.closed) throw new Error('Gemini (Antigravity) was stopped');
    const turn: Turn = {
      events: [],
      finished: false,
      activity: {
        type: 'activity',
        id: `antigravity-request-${id}`,
        kind: 'providerRequest',
        title: 'Gemini request',
        detail: 'Waiting for the native response.',
        status: 'inProgress',
        startedAt: Date.now(),
      },
    };
    state.turn = turn;
    this.turns.set(id, turn);
    this.emit(turn, { type: 'activity', activity: turn.activity });
    this.options.log?.(`Antigravity ACP: prompt sent session=${id}`);
    turn.request = state.connection.agent.request('session/prompt', {
      sessionId: id,
      prompt: [{ type: 'text', text }],
    });
    const abort = () => {
      void this.cancel(id).catch(() => this.close(state!));
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
    void turn.request
      .then(
        (result) => {
          if (!turn.finished) {
            this.options.log?.(
              `Antigravity ACP: prompt completed session=${id} stopReason=${result.stopReason} elapsedMs=${Date.now() - turn.activity.startedAt!}`,
            );
            const cancelled = result.stopReason === 'cancelled';
            this.progress(
              state,
              cancelled ? 'Gemini request cancelled' : 'Gemini request completed',
              `Native stop reason: ${result.stopReason}.`,
              cancelled ? 'cancelled' : 'completed',
            );
            this.emit(
              turn,
              cancelled
                ? {
                    type: 'error',
                    message: 'Native Antigravity request cancelled',
                    cancelled: true,
                  }
                : { type: 'done' },
            );
            turn.finished = true;
            turn.wake?.();
          }
        },
        (error) => {
          if (!turn.finished) {
            this.progress(
              state,
              'Gemini request failed',
              'Native prompt request failed.',
              'failed',
            );
            this.emit(turn, { type: 'error', message: (error as Error).message });
            turn.finished = true;
            turn.wake?.();
          }
        },
      )
      .finally(() => options.signal?.removeEventListener('abort', abort));
    return { threadRef: id };
  }

  async *streamResponse(threadRef: string): AsyncIterable<StreamEvent> {
    const turn = this.turns.get(threadRef);
    if (!turn) throw new Error('Unknown Antigravity turn');
    try {
      while (!turn.finished || turn.events.length) {
        if (turn.events.length) yield turn.events.shift()!;
        else
          await new Promise<void>((resolve) => {
            turn.wake = resolve;
          });
      }
    } finally {
      this.turns.delete(threadRef);
    }
  }
  async cancel(threadRef: string): Promise<void> {
    const state = this.sessions.get(threadRef);
    if (!state?.turn || state.turn.finished) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      this.options.log?.(`Antigravity ACP: cancel requested session=${threadRef}`);
      await state.connection.agent.notify('session/cancel', { sessionId: threadRef });
      const result = await Promise.race([
        state.turn.request,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Native cancellation timed out')), 20_000);
        }),
      ]);
      if (result?.stopReason !== 'cancelled')
        throw new Error('Native cancellation acknowledgement was not received');
      this.options.log?.(`Antigravity ACP: cancel acknowledged session=${threadRef}`);
    } catch (error) {
      await this.close(state);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  async resumeSession(threadRef: string): Promise<void> {
    if (!threadRef || this.disposed) throw new Error('Unavailable Antigravity session');
    // session/load needs the conversation directory supplied by submitPrompt.
    await this.options.verify();
  }
  listModels(): Promise<ModelInfo[]> {
    return this.options.models();
  }
  readQuota(): Promise<QuotaInfo | undefined> {
    return this.options.quota();
  }
  private async close(state: NativeSession): Promise<void> {
    if (state.closed) return;
    state.closed = true;
    try {
      await stopAntigravityProcess(state.child);
    } finally {
      state.connection?.close();
      state.child.stdin.end();
      this.children.delete(state);
    }
  }
  async shutdown(): Promise<void> {
    this.disposed = true;
    await Promise.all([...this.children].map((state) => this.close(state)));
    this.sessions.clear();
  }
}
