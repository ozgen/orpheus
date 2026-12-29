import { workspaceInstructions } from '../provider.contract.ts';
import { ClaudePermissions, type ClaudeToolApproval } from './claudePermissions.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { ORPHEUS_MCP_TOOLS } from '../mcp/orpheusMcpTools.ts';
import type {
  ExecutionActivity,
  ModelInfo,
  PromptOptions,
  ProviderAdapter,
  StreamEvent,
  SubmitPromptResult,
} from '../provider.contract.ts';

// Sourced directly from the installed CLI's own `--model` help text ("Use an alias for the
// latest model (e.g. 'fable', 'opus', or 'sonnet') or a model's full name"), confirmed against
// the pinned 2.1.355 build — not a live catalog call, since the CLI exposes no such RPC.
// This is deliberately a small, honest subset: the CLI accepts any other valid alias or full
// model name too, but Orpheus has no way to verify one beyond these documented examples.
// `sonnet` is marked isDefault because it was the model actually used when --model was
// omitted in a real session, not because the CLI declares a fixed default.
const CLAUDE_MODEL_CATALOG: ModelInfo[] = [
  { id: 'fable', displayName: 'Fable' },
  { id: 'opus', displayName: 'Opus' },
  { id: 'sonnet', displayName: 'Sonnet', isDefault: true },
].map((model) => ({
  ...model,
  // --effort is a session-level flag, not model-specific, so every entry gets the same set.
  reasoningEfforts: [
    { effort: 'low' },
    { effort: 'medium' },
    { effort: 'high' },
    { effort: 'xhigh' },
    { effort: 'max' },
  ],
}));

export interface ClaudeAccountHandle {
  executable: string;
  configDirectory: string;
}

export type ClaudeRuntimeLauncher = (
  invocation: ClaudeAccountHandle & {
    args: string[];
    cwd?: string;
  },
) => ChildProcessWithoutNullStreams;

interface McpConnection {
  isReady?(): boolean;
  servers: Record<string, unknown>;
  stop(): Promise<void>;
}

interface Turn {
  id: string;
  queue: StreamEvent[];
  wake?: () => void;
  done: boolean;
  consuming: boolean;
  closed: boolean;
  cancelled: boolean;
  failure?: Error;
  permissions?: ClaudePermissions;
  child?: ChildProcessWithoutNullStreams;
  mcp?: McpConnection;
  cleanup?: Promise<void>;
  stop?: Promise<void>;
  setup: Promise<void>;
  finishSetup(): void;
  closure: Promise<void>;
  finishClosure(): void;
  detachAbort(): void;
  messageId: string;
  textBlocks: Map<string, Map<number, string>>;
  finalBlocks: Set<string>;
  hasText: boolean;
  tools: Map<string, ExecutionActivity>;
  resultSeen: boolean;
  resultText?: string;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid Claude runtime object');
  return value as Record<string, unknown>;
}

function sessionId(value: unknown): string {
  if (typeof value !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
    throw new Error('Invalid Claude session identity');
  return value;
}

export class ClaudeAdapter implements ProviderAdapter {
  readonly capabilities = {
    cancel: true,
    resumeSession: false,
    resolvePermissionRequest: false,
    readQuota: false,
    // Confirmed real (2026-12-22) against the installed 2.1.355 CLI's own --model/--effort
    // help text, not a live catalog RPC — see CLAUDE_MODEL_CATALOG above and
    // docs/provider-capabilities.md. Unlike Codex/Copilot, this is not account-verified.
    listModels: true,
    steer: false,
    requestCompaction: false,
    // Confirmed by a live probe (2026-12-22) through --input-format stream-json against
    // the installed 2.1.351 CLI; see docs/provider-capabilities.md. Gated the same as every
    // other Claude turn by confirmNativeExecution/the native execution policy —
    // not a broader allowance than what already applies to Claude inference generally.
    attachments: { images: true, text: true },
  };
  requestTimeoutMs = 0;
  private handle?: ClaudeAccountHandle;
  private readonly turns = new Map<string, Turn>();

  private readonly approveTool?: ClaudeToolApproval;
  private readonly launch: ClaudeRuntimeLauncher;
  private readonly createMcp?: (threadId: string) => Promise<McpConnection>;
  private readonly confirmNativeExecution?: (context: {
    sessionId?: string;
    cwd?: string;
  }) => Promise<boolean>;

  constructor(
    launch: ClaudeRuntimeLauncher,
    createMcp?: (threadId: string) => Promise<McpConnection>,
    confirmNativeExecution?: (context: { sessionId?: string; cwd?: string }) => Promise<boolean>,
    approveTool?: ClaudeToolApproval,
  ) {
    this.approveTool = approveTool;
    if (typeof launch !== 'function') throw new Error('A runtime launcher is required');
    this.launch = launch;
    this.createMcp = createMcp;
    this.confirmNativeExecution = confirmNativeExecution;
  }

  async connect(accountHandle: unknown): Promise<void> {
    if ([...this.turns.values()].some((turn) => !turn.closed))
      throw new Error('Cannot reconnect an active Claude adapter');
    const handle = object(accountHandle);
    if (
      typeof handle.executable !== 'string' ||
      !handle.executable.trim() ||
      typeof handle.configDirectory !== 'string' ||
      !handle.configDirectory.trim()
    )
      throw new Error('Claude executable and configuration directory references are required');
    this.handle = { executable: handle.executable, configDirectory: handle.configDirectory };
    this.turns.clear();
  }

  static supportsDelegationCeiling(permissions: {
    permissionMode?: string;
    approvalPolicy?: string;
    networkAccess?: boolean;
  }): boolean {
    return (
      permissions.permissionMode === 'dangerFullAccess' &&
      permissions.approvalPolicy === 'never' &&
      permissions.networkAccess === true
    );
  }

  canEnforceDelegation(
    permissions: {
      permissionMode?: string;
      approvalPolicy?: string;
      networkAccess?: boolean;
    } = {},
  ): boolean {
    return !!this.confirmNativeExecution && ClaudeAdapter.supportsDelegationCeiling(permissions);
  }

  collaborationStatus(): { active: 'mcp' | 'mcpPending' } {
    return {
      active: [...this.turns.values()].some((turn) => turn.mcp?.isReady?.()) ? 'mcp' : 'mcpPending',
    };
  }

  async listModels(): Promise<ModelInfo[]> {
    return CLAUDE_MODEL_CATALOG;
  }

  async submitPrompt(
    threadRef: string | undefined,
    prompt: string,
    options: PromptOptions = {},
  ): Promise<SubmitPromptResult> {
    if (!this.handle) throw new Error('Claude adapter is not connected');
    if (
      options.workspaceFree ||
      (this.confirmNativeExecution
        ? !ClaudeAdapter.supportsDelegationCeiling(options)
        : options.permissionMode !== undefined ||
          options.approvalPolicy !== undefined ||
          options.networkAccess !== undefined)
    )
      throw new Error('Claude cannot enforce the requested permission policy');
    options.signal?.throwIfAborted();
    const id = threadRef === undefined ? randomUUID() : sessionId(threadRef);
    const previous = this.turns.get(id);
    if (previous && (!previous.closed || !previous.done || previous.consuming))
      throw new Error('This Claude session already has an active turn');
    let finishSetup!: () => void;
    let finishClosure!: () => void;
    const turn: Turn = {
      id,
      queue: [],
      done: false,
      consuming: false,
      closed: false,
      cancelled: false,
      setup: new Promise<void>((resolve) => {
        finishSetup = resolve;
      }),
      closure: new Promise<void>((resolve) => {
        finishClosure = resolve;
      }),
      finishSetup: () => finishSetup(),
      finishClosure: () => finishClosure(),
      detachAbort: () => {},
      messageId: id,
      textBlocks: new Map(),
      finalBlocks: new Set(),
      hasText: false,
      tools: new Map(),
      resultSeen: false,
    };
    this.turns.set(id, turn);
    const abort = () => {
      turn.cancelled = true;
      void this.stop(turn).catch(() => {});
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    turn.detachAbort = () => options.signal?.removeEventListener('abort', abort);
    try {
      if (
        this.confirmNativeExecution &&
        !(await this.confirmNativeExecution({ sessionId: options.sessionId, cwd: options.cwd }))
      )
        throw new Error('Native Claude execution was not confirmed');
      this.assertRunning(turn);
      await options.onThreadReady?.(id);
      this.assertRunning(turn);
      if (this.createMcp) turn.mcp = await this.createMcp(id);
      this.assertRunning(turn);
      if (this.confirmNativeExecution && this.approveTool && options.sessionId && options.cwd) {
        turn.permissions = new ClaudePermissions(
          { threadId: id, sessionId: options.sessionId, cwd: options.cwd },
          this.approveTool,
          (line) => turn.child?.stdin.write(line),
        );
      }
      const args = [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--permission-mode',
        'default',
        '--permission-prompts',
        turn.permissions ? 'host' : 'none',
      ];
      if (turn.permissions) args.push('--permission-prompt-tool', 'stdio');
      args.push(threadRef === undefined ? '--session-id' : '--resume', id);
      if (options.model !== undefined) args.push('--model', options.model);
      if (options.reasoningEffort !== undefined) args.push('--effort', options.reasoningEffort);
      const instructions = turn.permissions
        ? workspaceInstructions('claude', options)
        : options.instructions;
      if (instructions) args.push('--append-system-prompt', instructions);
      if (turn.mcp) {
        args.push(
          '--mcp-config',
          JSON.stringify({ mcpServers: turn.mcp.servers }),
          '--allowedTools',
          ORPHEUS_MCP_TOOLS.map((tool) => `mcp__orpheus__${tool.name}`).join(','),
        );
      }
      const fullPrompt = options.teammatesContext
        ? `${options.teammatesContext}\n\n${prompt}`
        : prompt;
      if (turn.permissions || options.attachments?.length)
        args.push('--input-format', 'stream-json');
      const child = this.launch({ ...this.handle, args, cwd: options.cwd });
      turn.child = child;
      this.attach(turn, child);
      if (turn.permissions || options.attachments?.length) {
        const blocks: Record<string, unknown>[] = [{ type: 'text', text: fullPrompt }];
        for (const attachment of options.attachments ?? []) {
          if (attachment.kind === 'image')
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: attachment.mimeType,
                data: readFileSync(attachment.path).toString('base64'),
              },
            });
          else
            blocks.push({
              type: 'text',
              text: `Attached file "${attachment.originalName}":\n\n${readFileSync(attachment.path, 'utf8')}`,
            });
        }
        const line = `${JSON.stringify({ type: 'user', message: { role: 'user', content: blocks } })}\n`;
        if (turn.permissions) child.stdin.write(line);
        else child.stdin.end(line);
      } else child.stdin.end(fullPrompt);
      this.assertRunning(turn);
      return { threadRef: id };
    } catch (error) {
      turn.failure ??= error instanceof Error ? error : new Error(String(error));
      if (!turn.child) {
        try {
          await this.cleanup(turn);
        } finally {
          turn.closed = true;
          turn.detachAbort();
          turn.finishClosure();
          this.finish(turn, {
            type: 'error',
            message: turn.failure.message,
            cancelled: turn.cancelled,
          });
          if (this.turns.get(id) === turn) this.turns.delete(id);
        }
      } else {
        void this.stop(turn).catch(() => {});
      }
      throw error;
    } finally {
      turn.finishSetup();
    }
  }

  private assertRunning(turn: Turn): void {
    if (turn.cancelled) throw new Error('Claude turn cancelled');
  }

  private push(turn: Turn, event: StreamEvent): void {
    if (turn.done) return;
    turn.queue.push(event);
    turn.wake?.();
  }

  private finish(turn: Turn, event: StreamEvent): void {
    this.push(turn, event);
    turn.done = true;
    turn.wake?.();
  }

  private cleanup(turn: Turn): Promise<void> {
    turn.permissions?.close();
    return (turn.cleanup ??= Promise.resolve().then(() => turn.mcp?.stop()));
  }

  private attach(turn: Turn, child: ChildProcessWithoutNullStreams): void {
    const decoder = new StringDecoder('utf8');
    let pending = '';
    const fail = (error: Error) => {
      turn.failure ??= error;
      void this.stop(turn).catch(() => {});
    };
    child.stderr.resume();
    child.stdin.on('error', fail);
    child.on('error', fail);
    child.stdout.on('error', fail);
    child.stdout.on('data', (chunk: Buffer) => {
      if (turn.failure || turn.cancelled) return;
      pending += decoder.write(chunk);
      let end: number;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        if (!line.trim()) continue;
        try {
          this.message(turn, object(JSON.parse(line)));
        } catch {
          fail(new Error('Invalid Claude runtime stream frame'));
          break;
        }
      }
    });
    child.stdout.on('end', () => {
      pending += decoder.end();
    });
    child.once('close', (code, signal) => {
      if (pending.trim() && !turn.cancelled)
        turn.failure ??= new Error('Truncated Claude runtime stream frame');
      turn.closed = true;
      turn.detachAbort();
      turn.finishClosure();
      void this.cleanup(turn).then(
        () => {
          const failure =
            turn.failure ??
            (turn.cancelled
              ? new Error('Claude turn cancelled')
              : code !== 0 || signal
                ? new Error(`Claude runtime exited (code=${code}, signal=${signal})`)
                : !turn.resultSeen
                  ? new Error('Claude runtime closed without a result')
                  : undefined);
          if (failure)
            this.finish(turn, {
              type: 'error',
              message: failure.message,
              cancelled: turn.cancelled,
            });
          else {
            if (!turn.hasText && turn.resultText)
              this.push(turn, { type: 'delta', text: turn.resultText });
            this.finish(turn, { type: 'done' });
          }
        },
        (error: Error) => {
          turn.failure ??= error;
          this.finish(turn, { type: 'error', message: 'Claude MCP cleanup failed' });
        },
      );
    });
  }

  private message(turn: Turn, message: Record<string, unknown>): void {
    if (typeof message.type !== 'string') throw new Error('Missing Claude message type');
    if (message.session_id !== undefined && message.session_id !== turn.id)
      throw new Error('Claude session identity changed');
    if (message.type === 'system' && message.subtype === 'init') {
      if (message.session_id !== turn.id) throw new Error('Missing Claude session identity');
      return;
    }
    if (message.type === 'control_request' || message.type === 'control_cancel_request') {
      if (!turn.permissions) throw new Error('Unexpected Claude permission request');
      turn.permissions.handle(message);
      return;
    }
    if (message.parent_tool_use_id != null) return;
    if (message.type === 'stream_event') {
      const event = object(message.event);
      if (event.type === 'message_start') {
        const id = object(event.message).id;
        if (typeof id !== 'string') throw new Error('Missing Claude message identity');
        turn.messageId = id;
      } else if (event.type === 'content_block_delta') {
        const delta = object(event.delta);
        if (delta.type !== 'text_delta') return;
        if (
          typeof delta.text !== 'string' ||
          typeof event.index !== 'number' ||
          !Number.isInteger(event.index)
        )
          throw new Error('Invalid Claude text delta');
        const itemId = `${turn.messageId}:${event.index}`;
        if (turn.finalBlocks.has(itemId)) return;
        const blocks = turn.textBlocks.get(turn.messageId) ?? new Map<number, string>();
        blocks.set(event.index, (blocks.get(event.index) ?? '') + delta.text);
        turn.textBlocks.set(turn.messageId, blocks);
        turn.hasText = true;
        this.push(turn, { type: 'delta', itemId, text: delta.text });
      } else if (event.type === 'content_block_start') {
        this.block(turn, object(event.content_block));
      }
    } else if (message.type === 'assistant' || message.type === 'user') {
      const native = object(message.message);
      if (message.type === 'user' && typeof native.content === 'string') return;
      if (!Array.isArray(native.content)) throw new Error('Invalid Claude content');
      native.content.forEach((value, index) => {
        const block = object(value);
        if (block.type === 'text' && message.type === 'assistant') {
          if (typeof native.id !== 'string' || typeof block.text !== 'string')
            throw new Error('Invalid Claude assistant message');
          const itemId = `${native.id}:${index}`;
          // A final frame can omit thinking/tool blocks and renumber the remaining text.
          const streamed = turn.textBlocks.get(native.id);
          if (streamed && !streamed.has(index)) {
            for (const [original, text] of streamed) {
              if (text === block.text) {
                turn.finalBlocks.add(`${native.id}:${original}`);
                return;
              }
            }
          }
          if (!streamed?.has(index) && !turn.finalBlocks.has(itemId)) {
            this.push(turn, { type: 'message', itemId, text: block.text });
            turn.hasText = true;
          }
          turn.finalBlocks.add(itemId);
        } else this.block(turn, block);
      });
    } else if (message.type === 'result') {
      if (
        message.session_id !== turn.id ||
        typeof message.subtype !== 'string' ||
        typeof message.is_error !== 'boolean'
      )
        throw new Error('Invalid Claude result');
      if (turn.permissions && !turn.resultSeen) {
        turn.permissions.close();
        turn.child?.stdin.end();
      }
      turn.resultSeen = true;
      if (message.is_error || message.subtype !== 'success') {
        const detail =
          typeof message.result === 'string'
            ? message.result
            : Array.isArray(message.errors)
              ? message.errors.filter((e) => typeof e === 'string').join('; ')
              : '';
        turn.failure ??= new Error(detail || `Claude runtime result: ${message.subtype}`);
      } else if (typeof message.result === 'string') turn.resultText = message.result;
    }
  }

  private block(turn: Turn, block: Record<string, unknown>): void {
    if (block.type === 'tool_use') {
      if (typeof block.id !== 'string' || typeof block.name !== 'string')
        throw new Error('Invalid Claude tool');
      if (turn.tools.has(block.id)) return;
      const activity: ExecutionActivity = {
        type: 'activity',
        id: block.id,
        kind: 'tool',
        title: block.name,
        status: 'running',
      };
      turn.tools.set(block.id, activity);
      this.push(turn, { type: 'activity', activity });
    } else if (block.type === 'tool_result') {
      if (typeof block.tool_use_id !== 'string') throw new Error('Invalid Claude tool result');
      const activity = turn.tools.get(block.tool_use_id);
      if (!activity) return;
      const output =
        typeof block.content === 'string' ? block.content : JSON.stringify(block.content);
      this.push(turn, {
        type: 'activity',
        activity: { ...activity, status: block.is_error ? 'failed' : 'completed', output },
      });
    }
  }

  async *streamResponse(threadRef: string): AsyncIterable<StreamEvent> {
    const turn = this.turns.get(threadRef);
    if (!turn || turn.consuming) throw new Error('No available Claude turn stream');
    turn.consuming = true;
    try {
      while (!turn.done || turn.queue.length) {
        if (!turn.queue.length)
          await new Promise<void>((resolve) => {
            turn.wake = resolve;
          });
        turn.wake = undefined;
        const event = turn.queue.shift();
        if (event) yield event;
      }
    } finally {
      turn.consuming = false;
      if (!turn.closed) await this.stop(turn);
    }
  }

  private stop(turn: Turn): Promise<void> {
    turn.permissions?.close();
    return (turn.stop ??= (async () => {
      await turn.setup;
      const cleanup = this.cleanup(turn);
      void cleanup.catch(() => {});
      try {
        if (turn.child && !turn.closed) {
          if (
            turn.child.exitCode === null &&
            turn.child.signalCode === null &&
            !turn.child.kill('SIGINT') &&
            turn.child.exitCode === null &&
            turn.child.signalCode === null
          )
            throw new Error('Claude interruption could not be confirmed');
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await (this.requestTimeoutMs > 0
              ? Promise.race([
                  turn.closure,
                  new Promise<never>((_, reject) => {
                    timer = setTimeout(
                      () => reject(new Error('Claude interruption timed out')),
                      this.requestTimeoutMs,
                    );
                  }),
                ])
              : turn.closure);
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
        await cleanup;
      } catch (error) {
        await cleanup.catch(() => {});
        turn.failure ??= error instanceof Error ? error : new Error(String(error));
        this.finish(turn, {
          type: 'error',
          message: turn.failure.message,
          cancelled: turn.cancelled,
        });
        throw error;
      }
    })());
  }

  cancel(threadRef: string): Promise<void> {
    const turn = this.turns.get(threadRef);
    if (!turn) return Promise.reject(new Error('No Claude turn to cancel'));
    if (!turn.closed) turn.cancelled = true;
    return this.stop(turn);
  }

  async shutdown(): Promise<void> {
    this.handle = undefined;
    await Promise.all(
      [...this.turns.values()].map((turn) => {
        if (!turn.closed) turn.cancelled = true;
        return this.stop(turn);
      }),
    );
    this.turns.clear();
  }
}
