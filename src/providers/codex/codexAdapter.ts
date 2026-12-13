import { resolveCodexBinaryPathForCurrentPlatform } from './binaryResolver.ts';
import { JsonRpcClient } from './jsonRpcClient.ts';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  QuotaInfo,
  StreamEvent,
  SubmitPromptResult,
} from '../provider.contract.ts';

export interface CodexAccountHandle {
  /** SIWC access token, supplied as ACCESS_TOKEN to the app-server process. */
  accessToken: string;
}

export interface CodexProcessSpec {
  command: string;
  args: string[];
}

const defaultProcessSpec = (): CodexProcessSpec => ({
  command: resolveCodexBinaryPathForCurrentPlatform(),
  args: ['app-server'],
});

/**
 * Real shapes below are a mix of (a) live-verified against the installed
 * 0.177.4 binary via read-only handshake calls (initialize, account/read,
 * account/rateLimits/read, model/list — see docs/provider-capabilities.md
 * §2a) and (b) documented-but-not-yet-live-verified (thread/start, turn/start,
 * turn/interrupt, thread/resume, thread/compact/start, the three approval
 * RPCs) — flagged inline. Never presented as more verified than it is.
 */

interface AccountReadResult {
  account: { type: string; email: string; planType: string; workspaceName: string | null };
  userId: string;
}

interface RateLimitWindow {
  usedPercent: number;
  windowDurationMins: number;
  resetsAt: number;
}

interface RateLimitsReadResult {
  rateLimits: { primary: RateLimitWindow; secondary: RateLimitWindow };
}

export class CodexAdapter implements ProviderAdapter {
  readonly capabilities: ProviderCapabilities = {
    cancel: true,
    resumeSession: true,
    requestCompaction: true,
    readQuota: true,
    resolvePermissionRequest: true,
  };

  private client: JsonRpcClient | undefined;
  private readonly resolveProcessSpec: () => CodexProcessSpec;

  /**
   * `resolveProcessSpec` defaults to the real installed binary; tests inject
   * a spec that spawns tests/fixtures/codex/fakeAppServer.ts instead, so the
   * real jsonRpcClient/codexAdapter code paths get exercised against
   * realistic NDJSON traffic without a live account.
   */
  constructor(resolveProcessSpec: () => CodexProcessSpec = defaultProcessSpec) {
    this.resolveProcessSpec = resolveProcessSpec;
  }

  async connect(accountHandle: unknown): Promise<void> {
    const { accessToken } = accountHandle as CodexAccountHandle;
    const { command, args } = this.resolveProcessSpec();
    const client = new JsonRpcClient();
    client.spawn(command, args, { ...process.env, ACCESS_TOKEN: accessToken });
    this.client = client;

    // Verified live: initialize's result shape (userAgent/codexHome/platformFamily/platformOs).
    await client.request('initialize', {
      clientInfo: { name: 'orpheus', version: '0.0.1' },
    });
  }

  private requireClient(): JsonRpcClient {
    if (!this.client) throw new Error('CodexAdapter.connect() must succeed before use');
    return this.client;
  }

  // Documented (learn.chatgpt.com/docs/app-server), not yet live-verified —
  // thread/start and turn/start were intentionally not probed live to avoid
  // invoking the agent during development without the user present.
  async submitPrompt(threadRef: string | undefined, prompt: string): Promise<SubmitPromptResult> {
    const client = this.requireClient();
    let threadId = threadRef;
    if (!threadId) {
      const result = await client.request<{ threadId: string }>('thread/start', {});
      threadId = result.threadId;
    }
    await client.request('turn/start', { threadId, prompt });
    return { threadRef: threadId };
  }

  // Notification method names ("turn/output_delta", "turn/completed") are
  // documented-prose-derived, not live-verified — thread/start+turn/start were
  // deliberately not probed live (see class doc comment above).
  async *streamResponse(threadRef: string): AsyncIterable<StreamEvent> {
    const client = this.requireClient();
    const queue: StreamEvent[] = [];
    let resolveNext: (() => void) | undefined;
    let done = false;

    const push = (event: StreamEvent) => {
      queue.push(event);
      resolveNext?.();
    };

    const onDelta = (params: { threadId: string; delta: string }) => {
      if (params.threadId === threadRef) push({ type: 'delta', text: params.delta });
    };
    const onTurnCompleted = (params: { threadId: string }) => {
      if (params.threadId === threadRef) {
        push({ type: 'done' });
        done = true;
      }
    };
    const onDisconnected = () => {
      push({ type: 'error', message: 'Codex app-server disconnected mid-stream' });
      done = true;
    };

    client.on('turn/output_delta', onDelta);
    client.on('turn/completed', onTurnCompleted);
    client.on('disconnected', onDisconnected);

    try {
      while (!done || queue.length > 0) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            resolveNext = resolve;
          });
          resolveNext = undefined;
        }
        const event = queue.shift();
        if (event) yield event;
      }
    } finally {
      client.off('turn/output_delta', onDelta);
      client.off('turn/completed', onTurnCompleted);
      client.off('disconnected', onDisconnected);
    }
  }

  async cancel(threadRef: string): Promise<void> {
    await this.requireClient().request('turn/interrupt', { threadId: threadRef });
  }

  async resumeSession(threadRef: string): Promise<void> {
    await this.requireClient().request('thread/resume', { threadId: threadRef });
  }

  async requestCompaction(threadRef: string): Promise<void> {
    await this.requireClient().request('thread/compact/start', { threadId: threadRef });
  }

  // Verified live against the real binary (read-only; no account mutation).
  async readQuota(): Promise<QuotaInfo | undefined> {
    const result = await this.requireClient().request<RateLimitsReadResult>(
      'account/rateLimits/read',
      {},
    );
    const primary = result.rateLimits.primary;
    return { usedPercent: primary.usedPercent, resetsAt: primary.resetsAt, raw: result };
  }

  // docs/provider-capabilities.md names "three approval-request RPCs" without exact
  // method names; this one method name is an unverified placeholder pending the
  // real-provider test tier (or a live approval-flow probe with the user present).
  async resolvePermissionRequest(requestId: string, decision: 'approve' | 'deny'): Promise<void> {
    await this.requireClient().request('permission/respond', { requestId, decision });
  }

  /** Verified live against the real binary (read-only). Not part of the core contract yet. */
  async readAccount(): Promise<AccountReadResult> {
    return this.requireClient().request<AccountReadResult>('account/read', {});
  }

  dispose(): void {
    this.client?.dispose();
  }
}
