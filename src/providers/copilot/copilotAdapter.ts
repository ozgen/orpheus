import { copilotSessionApproval, type CopilotApprovalDecision } from './copilotPermissions.ts';
import { copilotEnvironment } from './copilotAuth.ts';
import { resolveCopilotCliBinaryPathForCurrentPlatform } from './copilotRuntime.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MCPServerConfig } from '@microsoft/copilot-sdk';
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';
import type {
  CopilotSession,
  PermissionHandler,
  PermissionRequest,
  SessionEvent,
} from '@microsoft/copilot-sdk';
import { copilotActivity } from './copilotActivity.ts';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  QuotaInfo,
  StreamEvent,
  SubmitPromptResult,
  PromptOptions,
  ModelInfo,
} from '../provider.contract.ts';

export interface CopilotAccountHandle {
  // Isolated per-account runtime home (sets COPILOT_HOME on the spawned runtime).
  // One subprocess per account: never multiplexed via the SDK's own account.setActive.
  copilotHome: string;
}

// The real PermissionRequest is a large discriminated union (shell/write/read/mcp/url/...);
// passed through opaquely here, same convention as Codex's own CodexApproval.params: unknown.
export interface CopilotApprovalRequest {
  kind: string;
  request: PermissionRequest;
  threadId?: string;
}

type PermissionModeValue = 'manual' | 'assisted' | 'allow-all';

interface TurnStream {
  queue: StreamEvent[];
  wake?: () => void;
  done: boolean;
}

// permissions.onRequest is an approval gate only — it is not an OS-level sandbox.
// Unlike Codex's read-only/workspace-write/danger-full-access sandbox tiers, a Copilot
// agent's file/command access is bounded only by whatever this callback denies; Orpheus's
// delegation permission re-evaluation must not treat a Copilot agent as having the same
// isolation strength as a sandboxed Codex agent.
function permissionsModeFor(permissionMode: PromptOptions['permissionMode']): PermissionModeValue {
  if (permissionMode === 'dangerFullAccess') return 'allow-all';
  return permissionMode === 'workspaceWrite' ? 'assisted' : 'manual';
}

/** Wire shapes verified against the real @microsoft/copilot-sdk@2.0.14 API during the PoC. */
export class CopilotAdapter implements ProviderAdapter {
  readonly capabilities: ProviderCapabilities = {
    cancel: true,
    resumeSession: true,
    requestCompaction: false, // not yet verified against the real v2 RPC surface
    readQuota: true,
    resolvePermissionRequest: false, // onRequest resolves inline per session, no separate RPC
    listModels: true,
    // steer intentionally omitted: no server-enforced precondition exists to detect a
    // steer landing after its turn ended (unlike Codex's expectedTurnId) — deferred.
    // Confirmed by a live probe (2026-12-22): blob (image) and file (text) attachments
    // against the bundled 1.0.127 CLI / 2.0.14 SDK; see docs/provider-capabilities.md.
    // pdf confirmed by a separate live probe the same day: a real PDF sent as a path-backed
    // "file" attachment (the same branch as text/source/log below) was read natively by the
    // runtime's own document pipeline, not locally parsed by Orpheus.
    attachments: { images: true, text: true, pdf: true },
  };

  private client: CopilotClient | undefined;
  private connected = false;
  get isConnected(): boolean {
    return this.connected;
  }

  private readonly mcpSessions = new Map<
    string,
    { servers: Record<string, MCPServerConfig>; isReady?: () => boolean; stop: () => Promise<void> }
  >();
  private mcpFailure: string | undefined;
  private readonly subscriptions = new Map<string, () => void>();
  private readonly sessions = new Map<string, CopilotSession>();
  private readonly streams = new Map<string, TurnStream>();
  private readonly approve: (request: CopilotApprovalRequest) => Promise<CopilotApprovalDecision>;
  private readonly log: (message: string) => void;

  private readonly createMcp?: (threadId: string) => Promise<{
    servers: Record<string, MCPServerConfig>;
    isReady?: () => boolean;
    stop: () => Promise<void>;
  }>;

  private readonly resolveRuntime?: () => Promise<string>;

  constructor(
    approve: (request: CopilotApprovalRequest) => Promise<CopilotApprovalDecision> = async () =>
      'deny',
    log: (message: string) => void = () => {},
    createMcp?: (threadId: string) => Promise<{
      servers: Record<string, MCPServerConfig>;
      isReady?: () => boolean;
      stop: () => Promise<void>;
    }>,
    resolveRuntime?: () => Promise<string>,
  ) {
    this.resolveRuntime = resolveRuntime;
    this.approve = approve;
    this.log = log;
    this.createMcp = createMcp;
  }

  async connect(accountHandle: unknown): Promise<void> {
    const { copilotHome } = accountHandle as CopilotAccountHandle;
    if (!copilotHome) throw new Error('An isolated Copilot runtime home is required');
    const env = copilotEnvironment();
    this.client = new CopilotClient({
      mode: 'coding-agent',
      runtime: RuntimeConnection.forSpawnedStdio({
        path: this.resolveRuntime
          ? await this.resolveRuntime()
          : env.COPILOT_CLI_PATH || resolveCopilotCliBinaryPathForCurrentPlatform(),
        baseDirectory: copilotHome,
        env,
      }),
    });
    await this.client.start();
    this.connected = true;
  }

  private requireClient(): CopilotClient {
    if (!this.client) throw new Error('CopilotAdapter.connect() must succeed before use');
    return this.client;
  }

  private push(sessionId: string, event: StreamEvent): void {
    const stream = this.streams.get(sessionId);
    if (!stream || stream.done) return;
    stream.queue.push(event);
    if (event.type === 'done' || event.type === 'error') stream.done = true;
    stream.wake?.();
  }

  static supportsDelegationCeiling(permissions: {
    permissionMode: string;
    approvalPolicy: string;
    networkAccess: boolean;
  }): boolean {
    return (
      permissions.permissionMode === 'dangerFullAccess' &&
      permissions.networkAccess &&
      permissions.approvalPolicy === 'never'
    );
  }

  canEnforceDelegation(permissions: {
    permissionMode: string;
    approvalPolicy: string;
    networkAccess: boolean;
  }): boolean {
    return CopilotAdapter.supportsDelegationCeiling(permissions);
  }

  collaborationStatus(): { active: 'mcp' | 'mcpPending'; error?: string } {
    return {
      active: [...this.mcpSessions.values()].some((entry) => entry.isReady?.())
        ? 'mcp'
        : 'mcpPending',
      error: this.mcpFailure,
    };
  }

  private onRequestHandler(): PermissionHandler {
    return async (request, invocation) => {
      if (
        this.createMcp &&
        request.kind === 'mcp' &&
        request.serverName === 'orpheus' &&
        [
          'list_teammates',
          'delegate_task',
          'propose_plan',
          'get_plan',
          'orpheus-list_teammates',
          'orpheus-delegate_task',
          'orpheus-propose_plan',
          'orpheus-get_plan',
        ].includes(request.toolName) &&
        !request.managedApprovalRequired
      ) {
        this.log(
          `[permission] authorized Orpheus MCP kind=${request.kind} tool=${request.toolName}`,
        );
        return { kind: 'approve-once' };
      }
      const threadId = invocation?.sessionId;
      const stream = threadId ? this.streams.get(threadId) : undefined;
      if (!threadId || !stream || stream.done)
        return { kind: 'reject', feedback: 'No active Copilot turn for this permission request.' };
      const decision = await this.approve({ kind: request.kind, request, threadId });
      if (
        (decision === 'approve' || decision === 'approve-session') &&
        !stream.done &&
        this.streams.get(threadId) === stream
      ) {
        const result =
          decision === 'approve-session'
            ? (copilotSessionApproval(request) ?? {
                kind: 'reject' as const,
                feedback: 'Session approval is unavailable for this request.',
              })
            : { kind: 'approve-once' as const, approvedInteractively: true };
        this.log(
          `[permission] kind=${request.kind} decision=${decision} result=${result.kind} thread=${threadId}`,
        );
        return result;
      }
      this.log(
        `[permission] denied kind=${request.kind}${request.kind === 'mcp' ? ` server=${request.serverName} tool=${request.toolName} managed=${!!request.managedApprovalRequired}` : ''}`,
      );
      return { kind: 'reject', feedback: 'Denied by Orpheus permission policy.' };
    };
  }

  private attachSession(sessionId: string, session: CopilotSession): void {
    this.sessions.set(sessionId, session);
    this.subscriptions.get(sessionId)?.();
    this.subscriptions.set(
      sessionId,
      session.on((event: SessionEvent) => {
        switch (event.type) {
          case 'assistant.message_delta':
            this.push(sessionId, {
              type: 'delta',
              text: event.data.deltaContent,
              itemId: event.data.messageId,
            });
            break;
          case 'assistant.message':
            this.push(sessionId, {
              type: 'message',
              itemId: event.data.messageId,
              text: event.data.content,
            });
            break;
          case 'tool.execution_start': {
            const activity = copilotActivity('start', event.data);
            if (activity) this.push(sessionId, { type: 'activity', activity });
            break;
          }
          case 'tool.execution_complete': {
            const activity = copilotActivity('complete', event.data);
            if (activity) this.push(sessionId, { type: 'activity', activity });
            break;
          }
          case 'session.error':
            this.push(sessionId, { type: 'error', message: event.data.message });
            break;
          case 'session.idle':
            this.push(sessionId, { type: 'done' });
            break;
          default:
            break;
        }
      }),
    );
  }

  async submitPrompt(
    threadRef: string | undefined,
    prompt: string,
    options?: PromptOptions,
  ): Promise<SubmitPromptResult> {
    const client = this.requireClient();
    if (threadRef && this.streams.has(threadRef))
      throw new Error('This Copilot session already has an active turn');
    let sessionId = threadRef ?? randomUUID();
    if (!this.mcpSessions.has(sessionId) && this.createMcp) {
      try {
        this.mcpSessions.set(sessionId, await this.createMcp(sessionId));
        this.mcpFailure = undefined;
      } catch (error) {
        this.mcpFailure = error instanceof Error ? error.message : String(error);
        throw error;
      }
    }
    const mcp = this.mcpSessions.get(sessionId);
    const systemMessage = options?.instructions
      ? { mode: 'append' as const, content: options.instructions }
      : undefined;
    let session = sessionId ? this.sessions.get(sessionId) : undefined;
    if (threadRef) {
      // threadRef is known (persisted from a prior process) but not attached in this
      // adapter instance yet — resume it rather than silently starting a new session.
      const resumed = await client.resumeSession(sessionId, {
        mcp: mcp ? { servers: mcp.servers } : undefined,
        systemMessage,
        permissions: {
          mode: permissionsModeFor(options?.permissionMode),
          onRequest: this.onRequestHandler(),
        },
      });
      this.attachSession(sessionId, resumed);
      session = resumed;
    } else if (!session) {
      const created = await client.createSession({
        sessionId,
        mcp: mcp ? { servers: mcp.servers } : undefined,
        systemMessage,
        model: options?.model,
        workingDirectory: options?.cwd,
        events: { streaming: true },
        inference: options?.reasoningEffort
          ? { reasoningEffort: options.reasoningEffort }
          : undefined,
        permissions: {
          mode: permissionsModeFor(options?.permissionMode),
          onRequest: this.onRequestHandler(),
        },
      });
      if (created.sessionId !== sessionId)
        throw new Error('Copilot did not preserve the requested session identity');
      sessionId = created.sessionId;
      this.attachSession(sessionId, created);
      session = created;
    }
    if (!sessionId || !session) throw new Error('Copilot session resolution failed unexpectedly');
    await options?.onThreadReady?.(sessionId);
    options?.signal?.throwIfAborted();
    if (this.streams.has(sessionId))
      throw new Error('This Copilot session already has an active turn');
    this.streams.set(sessionId, { queue: [], done: false });
    try {
      // pdf falls into the same "file" branch as text/source/log: the runtime's own
      // document pipeline reads and natively understands a path-backed PDF (confirmed live).
      const attachments = (options?.attachments ?? []).map((attachment) =>
        attachment.kind === 'image'
          ? ({
              type: 'blob' as const,
              data: readFileSync(attachment.path).toString('base64'),
              mimeType: attachment.mimeType,
              displayName: attachment.originalName,
            } as const)
          : ({
              type: 'file' as const,
              path: attachment.path,
              displayName: attachment.originalName,
            } as const),
      );
      await session.send({
        prompt,
        mode: 'enqueue',
        attachments: attachments.length ? attachments : undefined,
      });
      if (options?.signal?.aborted) {
        await this.cancel(sessionId);
        options.signal.throwIfAborted();
      }
      return { threadRef: sessionId };
    } catch (error) {
      this.streams.delete(sessionId);
      throw error;
    }
  }

  async *streamResponse(threadRef: string): AsyncIterable<StreamEvent> {
    const stream = this.streams.get(threadRef);
    if (!stream) throw new Error('No active turn for this Copilot session');
    try {
      while (!stream.done || stream.queue.length > 0) {
        if (stream.queue.length === 0) {
          await new Promise<void>((resolve) => {
            stream.wake = resolve;
          });
        }
        stream.wake = undefined;
        const event = stream.queue.shift();
        if (event) yield event;
      }
    } finally {
      this.streams.delete(threadRef);
    }
  }

  async cancel(threadRef: string): Promise<void> {
    const session = this.sessions.get(threadRef);
    if (!session || !this.streams.has(threadRef))
      throw new Error('No active Copilot turn to cancel');
    this.push(threadRef, { type: 'error', message: 'Copilot turn cancelled', cancelled: true });
    await session.abort();
  }

  async resumeSession(threadRef: string): Promise<void> {
    const client = this.requireClient();
    const existing = this.sessions.get(threadRef);
    if (existing) return;
    const session = await client.resumeSession(threadRef, {
      permissions: { onRequest: this.onRequestHandler() },
    });
    this.attachSession(threadRef, session);
  }

  async readQuota(): Promise<QuotaInfo | undefined> {
    const result = await this.requireClient().rpc.account.getQuota({});
    const snapshots = result.quotaSnapshots ?? {};
    const buckets = Object.entries(snapshots)
      .filter((entry): entry is [string, NonNullable<(typeof snapshots)[string]>] => !!entry[1])
      .map(([name, snapshot]) => ({
        id: name,
        name,
        primary: {
          usedPercent: 100 - snapshot.remainingPercentage,
          remainingPercent: snapshot.isUnlimitedEntitlement ? 100 : snapshot.remainingPercentage,
          resetsAt: snapshot.resetDate
            ? Math.floor(new Date(snapshot.resetDate).getTime() / 1000)
            : undefined,
        },
      }));
    if (buckets.length === 0) return undefined;
    return { buckets, observedAt: Date.now(), raw: result };
  }

  async listModels(): Promise<ModelInfo[]> {
    const result = await this.requireClient().rpc.models.list({});
    return result.models.map((model) => ({
      id: model.id,
      displayName: model.name,
      reasoningEfforts: model.supportedReasoningEfforts?.map((effort) => ({ effort })),
    }));
  }

  dispose(): void {
    for (const id of this.streams.keys())
      this.push(id, { type: 'error', message: 'Copilot connection closed' });
    this.connected = false;
    this.sessions.clear();
    for (const unsubscribe of this.subscriptions.values()) unsubscribe();
    this.subscriptions.clear();
    for (const mcp of this.mcpSessions.values()) void mcp.stop();
    this.mcpSessions.clear();
    void this.client?.stop();
    this.client = undefined;
  }

  async shutdown(): Promise<void> {
    for (const id of this.streams.keys())
      this.push(id, { type: 'error', message: 'Copilot connection closed' });
    const client = this.client;
    this.connected = false;
    this.sessions.clear();
    for (const unsubscribe of this.subscriptions.values()) unsubscribe();
    this.subscriptions.clear();
    await Promise.all([...this.mcpSessions.values()].map((mcp) => mcp.stop()));
    this.mcpSessions.clear();
    this.client = undefined;
    if (client) await client.stop();
  }
}
