import { delegationTaskGuidance } from '../../context/context.ts';
import { validQuestions } from './userInput.ts';
import { SteeringRejectedError } from '../provider.contract.ts';
import { codexActivity } from './codexActivity.ts';
import { quotaRead, quotaUpdate } from './codexQuota.ts';
import { hasQuotaData } from '../provider.contract.ts';
import {
  nativeApprovalOptions,
  nativeApprovalResponse,
  type ApprovalOption,
} from './codexApprovals.ts';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { overlaps, repositoryRoot } from '../../permissions/repositories.ts';
import { join as joinRoot } from 'node:path';
import { resolveCodexBinaryPathForCurrentPlatform } from './binaryResolver.ts';
import { JsonRpcClient, JsonRpcError, type ServerRequest } from './jsonRpcClient.ts';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  QuotaInfo,
  ContextUsage,
  StreamEvent,
  SubmitPromptResult,
  PromptOptions,
  ModelInfo,
} from '../provider.contract.ts';
import type {
  CodexAuthenticationMethod,
  NativeCodexIdentity,
} from '../../accounts/accounts.types.ts';

export function codexEnvironment(
  source: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of Object.keys(source).sort()) {
    const name = key.toUpperCase();
    if (/^(CODEX_|OPENAI_|CHATGPT_|AZURE_OPENAI_)/.test(name) || name === 'ACCESS_TOKEN') continue;
    const target = platform === 'win32' ? name : key;
    if (!(target in env)) env[target] = source[key];
  }
  return env;
}

export interface CodexAccountHandle {
  accessToken?: string;
  codexHome?: string;
  authenticationMethod?: CodexAuthenticationMethod;
  conversationDirectory?: string;
  protectedPaths?: string[];
}
export interface CodexProcessSpec {
  command: string;
  args: string[];
}
export interface CodexApproval {
  method: string;
  params: unknown;
  options?: ApprovalOption[];
}
export interface DynamicToolCall {
  tool: string;
  namespace: string | null;
  arguments: unknown;
  threadId: string;
  signal?: AbortSignal;
}
export interface DynamicToolCallOutcome {
  success: boolean;
  text?: string;
  error?: string;
}

// Dynamic tool wire shapes follow the pinned runtime's generated app-server protocol.
const DELEGATE_TOOL_SPEC = {
  type: 'function',
  name: 'delegate_to_agent',
  description:
    'Hand off a task to another configured Orpheus teammate agent and receive their response. Only use aliases listed in your own introduction as available teammates.',
  inputSchema: {
    type: 'object',
    properties: {
      alias: { type: 'string', description: "The teammate agent's alias to delegate to." },
      task: {
        type: 'string',
        description: 'A concise, self-contained description of the task. ' + delegationTaskGuidance,
      },
    },
    required: ['alias', 'task'],
  },
};
export interface CodexModel {
  model: string;
  displayName: string;
  isDefault: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
  serviceTiers?: { id: string; name: string; description: string }[];
  // Confirmed via a live probe against the pinned app-server (2026-12-22): a model reporting
  // "image" here genuinely receives and uses a localImage UserInput item, not just accepts it.
  inputModalities?: string[];
}

// Matched against the real tier the vendored Codex catalog reports for "Fast"
// ({id: "priority", name: "Fast"}, verified via the vendored binary). Checking
// both guards against trusting either an opaque-by-spec id or a display-only
// name alone.
function isFastServiceTier(tier: { id: string; name: string }): boolean {
  return tier.id === 'priority' && tier.name?.trim().toLowerCase() === 'fast';
}
interface TurnStream {
  answerQuestions?: PromptOptions['answerQuestions'];
  questions?: AbortController;
  questionId?: string | number;
  signal?: AbortSignal;
  queue: StreamEvent[];
  wake?: () => void;
  done: boolean;
  turnId?: string;
  lastActivityAt: number;
}

// Threads use SandboxMode strings; turns use SandboxPolicy objects.
// Without cwd, workspaceWrite has no writable roots.
function sandboxMode(permissionMode: PromptOptions['permissionMode']): string {
  if (permissionMode === 'dangerFullAccess') return 'danger-full-access';
  return permissionMode === 'workspaceWrite' ? 'workspace-write' : 'read-only';
}

function sandboxPolicy(
  permissionMode: PromptOptions['permissionMode'],
  networkAccess: boolean,
  cwd: string | undefined,
): unknown {
  if (permissionMode === 'dangerFullAccess') return { type: 'dangerFullAccess' };
  if (permissionMode === 'workspaceWrite') {
    return {
      type: 'workspaceWrite',
      writableRoots: cwd ? [cwd] : [],
      networkAccess,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    };
  }
  return { type: 'readOnly', networkAccess };
}

const defaultProcessSpec = (
  native = false,
  command = resolveCodexBinaryPathForCurrentPlatform(),
): CodexProcessSpec => ({
  command,
  args: [
    'app-server',
    '-c',
    'features.default_mode_request_user_input=true',
    '-c',
    'cli_auth_credentials_store="file"',
    '-c',
    'shell_environment_policy.exclude=["ACCESS_TOKEN","OPENAI_*","CODEX_*TOKEN*","CODEX_API_KEY"]',
    ...(native
      ? []
      : [
          'model_provider="openai_chatgpt_plan"',
          'model_providers.openai_chatgpt_plan.name="ChatGPT plan"',
          'model_providers.openai_chatgpt_plan.base_url="https://api.openai.com/v1"',
          'model_providers.openai_chatgpt_plan.env_key="ACCESS_TOKEN"',
          'model_providers.openai_chatgpt_plan.wire_api="responses"',
          'model_providers.openai_chatgpt_plan.requires_openai_auth=false',
          'model_providers.openai_chatgpt_plan.supports_websockets=false',
        ]
    ).flatMap((setting) => ['-c', setting]),
  ],
});

/** Wire shapes verified against `codex app-server generate-ts` from pinned 0.177.4. */
export class CodexAdapter implements ProviderAdapter {
  readonly capabilities: ProviderCapabilities = {
    cancel: true,
    steer: true,
    resumeSession: true,
    requestCompaction: true,
    readQuota: true,
    resolvePermissionRequest: true,
    listModels: true,
    // Confirmed by a live probe (2026-12-22): localImage/mention UserInput items against the
    // pinned 0.177.4 app-server; see docs/provider-capabilities.md. pdf is deliberately
    // omitted: the pinned app-server's UserInput union (text/image/localImage/audio/
    // localAudio/skill/mention) has no document content type at all, so Orchestration falls
    // back to local text-layer extraction (never OCR) for a PDF sent to this adapter.
    attachments: { images: true, text: true },
  };
  requestTimeoutMs = 0;
  connectionTimeoutMs = 0;
  inactivityTimeoutMs = 0;
  private readonly toolCalls = new Map<
    number | string,
    { threadId: string; abort: AbortController }
  >();
  private connected = false;
  private experimentalApi = true;
  collaborationWarning: string | undefined;
  private workingDirectory: string | undefined;
  private native = false;
  private protectedPaths: string[] = [];
  get isConnected(): boolean {
    return this.connected;
  }

  private client: JsonRpcClient | undefined;
  private readonly requiresIsolatedHome: boolean;
  private readonly resolveProcessSpec: () => CodexProcessSpec | Promise<CodexProcessSpec>;
  private readonly approve: (request: CodexApproval) => Promise<boolean | string>;
  private readonly onToolCall?: (call: DynamicToolCall) => Promise<DynamicToolCallOutcome>;
  private readonly streams = new Map<string, TurnStream>();
  private readonly interruptions = new Map<string, Promise<void>>();
  private runtimeCommand?: string;
  private readonly threadScopes = new Map<string, string>();
  private readonly loadedThreads = new Set<string>();
  private readonly approvals = new Map<string, ServerRequest>();
  private quota: QuotaInfo | undefined;
  private quotaReadInFlight: Promise<QuotaInfo | undefined> | undefined;
  private quotaNotifications: unknown[] | undefined;
  private readonly quotaListeners = new Set<(quota: QuotaInfo | undefined) => void>();
  private readonly contextUsageListeners = new Set<
    (threadId: string, usage: ContextUsage) => void
  >();
  private readonly lastSentTeammatesContext = new Map<string, string>();

  private readonly log: (message: string) => void;
  // Use actual MCP readiness; dynamicTools must not advertise duplicate delegation tools.
  private readonly mcpDelegationActive: () => boolean;
  private readonly confirmFullAccess?: () => Promise<boolean>;

  constructor(
    resolveProcessSpec?: () => CodexProcessSpec,
    approve: (request: CodexApproval) => Promise<boolean | string> = async () => false,
    onToolCall?: (call: DynamicToolCall) => Promise<DynamicToolCallOutcome>,
    log: (message: string) => void = () => {},
    mcpDelegationActive: () => boolean = () => false,
    confirmFullAccess?: () => Promise<boolean>,
    resolveRuntime?: () => Promise<string>,
  ) {
    this.requiresIsolatedHome = resolveProcessSpec === undefined;
    this.resolveProcessSpec =
      resolveProcessSpec ?? (async () => defaultProcessSpec(this.native, await resolveRuntime?.()));
    this.approve = approve;
    this.onToolCall = onToolCall;
    this.log = log;
    this.mcpDelegationActive = mcpDelegationActive;
    this.confirmFullAccess = confirmFullAccess;
  }

  async connect(accountHandle: unknown): Promise<void> {
    const handle = accountHandle as CodexAccountHandle;
    const { accessToken, codexHome } = handle;
    this.native = handle.authenticationMethod === 'native';
    if ((this.requiresIsolatedHome || this.native) && !codexHome)
      throw new Error('An isolated Codex runtime home is required');
    if (!this.native && !accessToken)
      throw new Error('An explicit ChatGPT access token is required');
    this.protectedPaths = handle.protectedPaths ?? (this.native ? [codexHome!] : []);
    const { command, args } = await this.resolveProcessSpec();
    const client = new JsonRpcClient();
    const env = codexEnvironment();
    if (codexHome) env.CODEX_HOME = codexHome;
    if (!this.native) env.ACCESS_TOKEN = accessToken;
    this.workingDirectory =
      handle.conversationDirectory ??
      (codexHome && !this.native
        ? join(codexHome, 'conversations')
        : await mkdtemp(join(tmpdir(), 'orpheus-conversations-')));
    await mkdir(this.workingDirectory, { recursive: true, mode: 0o700 });
    this.runtimeCommand = command;
    client.spawn(command, args, env, this.workingDirectory);
    this.client = client;
    // Codex emits retry errors before turn/completed supplies the final stream status.
    // Consume this protocol notification so EventEmitter does not throw it as an exception.
    client.on('error', () => {});
    client.on('steeringRpc', (trace: unknown) => this.log(`[steer-rpc] ${JSON.stringify(trace)}`));
    client.on('notification', (message: { params?: { threadId?: string } }) => {
      const stream = message.params?.threadId
        ? this.streams.get(message.params.threadId)
        : undefined;
      if (stream) stream.lastActivityAt = Date.now();
    });
    client.on('turn/started', (p: { threadId: string; turn: { id: string } }) => {
      const stream = this.streams.get(p.threadId);
      if (stream) stream.turnId = p.turn.id;
    });
    client.on(
      'item/agentMessage/delta',
      (p: { threadId: string; delta: string; itemId?: string }) => {
        this.push(p.threadId, {
          type: 'delta',
          text: p.delta,
          ...(p.itemId ? { itemId: p.itemId } : {}),
        });
      },
    );
    for (const method of ['item/started', 'item/completed']) {
      client.on(
        method,
        (p: {
          threadId: string;
          item: Record<string, unknown>;
          startedAtMs?: number;
          completedAtMs?: number;
        }) => {
          if (
            p.item.type === 'agentMessage' &&
            method === 'item/completed' &&
            typeof p.item.id === 'string' &&
            typeof p.item.text === 'string'
          ) {
            this.push(p.threadId, {
              type: 'message',
              itemId: p.item.id,
              text: p.item.text,
              ...(p.item.phase === 'final_answer' ? { finalAnswer: true } : {}),
            });
            return;
          }
          // Non-deprecated compaction signal (supersedes `thread/compacted`); log-only for
          // now — timing relative to requestCompaction()'s own RPC response is unconfirmed.
          if (p.item.type === 'contextCompaction' && method === 'item/completed') {
            this.log(`[compact] observed contextCompaction item for thread ${p.threadId}`);
          }
          const activity = codexActivity(p.item, p.startedAtMs, p.completedAtMs);
          if (activity) this.push(p.threadId, { type: 'activity', activity });
        },
      );
    }
    client.on(
      'item/commandExecution/outputDelta',
      (p: { threadId: string; itemId: string; delta: string }) => {
        this.push(p.threadId, { type: 'activityOutput', itemId: p.itemId, text: p.delta });
      },
    );
    client.on(
      'turn/completed',
      (p: {
        threadId: string;
        turn: { status: string; error?: { message: string; codexErrorInfo?: unknown } | null };
      }) => {
        const code = p.turn.error?.codexErrorInfo;
        const reason =
          code === 'usageLimitExceeded' || code === 'rateLimitExceeded'
            ? 'quota'
            : code === 'serverOverloaded' || code === 'internalServerError'
              ? 'outage'
              : undefined;
        this.push(
          p.threadId,
          p.turn.status === 'interrupted'
            ? { type: 'error', message: 'Codex turn interrupted', cancelled: true }
            : p.turn.status === 'failed'
              ? {
                  type: 'error',
                  message: p.turn.error?.message ?? 'Codex turn failed',
                  stopped: true,
                  ...(reason ? { failureReason: reason } : {}),
                }
              : { type: 'done' },
        );
      },
    );
    client.on('account/rateLimits/updated', (params: unknown) => {
      this.quotaNotifications?.push(params);
      const updated = quotaUpdate(this.quota, params);
      if (updated === this.quota) return;
      this.quota = updated;
      for (const listener of this.quotaListeners) listener(this.quota);
    });
    // Fires regardless of an active stream: ordinary turns, /compact, and any
    // notification outside one all reach listeners. "last" is the active context
    // size (what the next request would send); "total" is cumulative and never
    // shrinks, so it cannot represent current occupancy.
    client.on(
      'thread/tokenUsage/updated',
      (p: {
        threadId: string;
        tokenUsage: { last: { totalTokens: number }; modelContextWindow: number | null };
      }) => {
        const usage: ContextUsage = {
          totalTokens: p.tokenUsage.last.totalTokens,
          modelContextWindow: p.tokenUsage.modelContextWindow,
          observedAt: Date.now(),
        };
        for (const listener of this.contextUsageListeners) listener(p.threadId, usage);
      },
    );
    client.on('disconnected', () => {
      this.connected = false;
      for (const listener of this.quotaListeners) listener(undefined);
      for (const call of this.toolCalls.values())
        call.abort.abort(new Error('Provider disconnected'));
      this.toolCalls.clear();
      for (const id of this.streams.keys()) {
        this.push(id, { type: 'error', message: 'Codex app-server disconnected mid-stream' });
      }
    });
    // Guardian emits review notifications, not approval requests.
    // Keep diagnostics free of tool arguments and secrets.
    client.on(
      'item/autoApprovalReview/started',
      (p: { action?: { type?: string; toolName?: string; server?: string } }) => {
        const action = p?.action;
        if (action?.type === 'mcpToolCall') {
          this.log(
            `[guardian] auto-review started for MCP tool call: server=${action.server} tool=${action.toolName}`,
          );
        }
      },
    );
    client.on(
      'item/autoApprovalReview/completed',
      (p: {
        action?: { type?: string; toolName?: string; server?: string };
        review?: { status?: string; riskLevel?: string; rationale?: string | null };
        decisionSource?: string;
      }) => {
        if (p?.action?.type === 'mcpToolCall') {
          this.log(
            `[guardian] auto-review completed for MCP tool call: server=${p.action.server} tool=${p.action.toolName} status=${p.review?.status} riskLevel=${p.review?.riskLevel ?? 'unknown'} decisionSource=${p.decisionSource ?? 'unknown'}${p.review?.rationale ? ` rationale=${p.review.rationale}` : ''}`,
          );
        }
      },
    );
    client.on(
      'serverRequest/resolved',
      (event: { threadId: string; requestId: number | string }) => {
        const stream = this.streams.get(event.threadId);
        if (stream && stream.questionId === event.requestId) stream.questions?.abort();
      },
    );
    client.on('serverRequest', (request: ServerRequest) => {
      void this.handleApproval(request).catch((error: unknown) => {
        this.log(
          `[approval] handleApproval threw for method ${request.method}, rejecting: ${error instanceof Error ? error.message : String(error)}`,
        );
        try {
          client.rejectRequest(request.id);
        } catch {
          /* Process already exited. */
        }
      });
    });
    try {
      client.requestTimeoutMs = this.connectionTimeoutMs;
      this.experimentalApi = true;
      this.collaborationWarning = undefined;
      const clientInfo = { name: 'orpheus', title: 'Orpheus', version: '0.0.1' };
      try {
        await client.request('initialize', {
          clientInfo,
          capabilities: { experimentalApi: true, requestAttestation: false },
        });
      } catch (error) {
        if (!this.isExperimentalRejection(error)) throw error;
        this.disableExperimentalApi();
        await client.request('initialize', { clientInfo });
      }
      client.notify('initialized');
      this.connected = true;
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private isExperimentalRejection(error: unknown): boolean {
    return (
      error instanceof Error &&
      /error -3260[02]:/.test(error.message) &&
      (/requires experimentalApi capability/.test(error.message) ||
        /[Uu]nsupported experimentalApi capability/.test(error.message))
    );
  }

  async readNativeIdentity(refreshToken = false): Promise<NativeCodexIdentity> {
    if (!this.native) throw new Error('This account does not use native Codex authentication');
    const result = await this.requireClient().request<{
      account: { type: string } | null;
      userId: string | null;
      workspaceRouting: { chatgptAccountId: string } | null;
    }>('account/read', { refreshToken });
    if (
      result.account?.type !== 'chatgpt' ||
      !result.userId ||
      !result.workspaceRouting?.chatgptAccountId
    )
      throw new Error('Native Codex sign-in is required to verify this account identity');
    return { userId: result.userId, accountId: result.workspaceRouting.chatgptAccountId };
  }

  async signInNative(
    openExternal: (url: string) => Promise<void> | void,
    signal?: AbortSignal,
  ): Promise<NativeCodexIdentity> {
    if (!this.native) throw new Error('This account does not use native Codex authentication');
    signal?.throwIfAborted();
    const client = this.requireClient();
    let loginId: string | undefined;
    let succeeded = false;
    const early: { loginId: string; success: boolean }[] = [];
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const completed = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    void completed.catch(() => {});
    const onCompleted = (params: { loginId: string; success: boolean }): void => {
      if (!loginId) {
        early.push(params);
        return;
      }
      if (params.loginId !== loginId) return;
      if (params.success) resolve();
      else reject(new Error('Native Codex sign-in did not complete'));
    };
    const onAbort = (): void => reject(new Error('Native Codex sign-in cancelled'));
    const onDisconnected = (): void => reject(new Error('Codex disconnected during sign-in'));
    client.on('account/login/completed', onCompleted);
    client.on('disconnected', onDisconnected);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const login = await client.request<{ loginId: string; authUrl: string }>(
        'account/login/start',
        { type: 'chatgpt' },
      );
      loginId = login.loginId;
      const url = new URL(login.authUrl);
      if (url.protocol !== 'https:' || !['auth.openai.com', 'chatgpt.com'].includes(url.hostname))
        throw new Error('Codex returned an unexpected sign-in destination');
      for (const params of early) onCompleted(params);
      signal?.throwIfAborted();
      await openExternal(login.authUrl);
      await completed;
      const identity = await this.readNativeIdentity();
      succeeded = true;
      return identity;
    } finally {
      client.off('account/login/completed', onCompleted);
      client.off('disconnected', onDisconnected);
      signal?.removeEventListener('abort', onAbort);
      if (!succeeded && loginId && this.isConnected)
        await client.request('account/login/cancel', { loginId }).catch(() => {});
    }
  }

  async signOutNative(): Promise<void> {
    if (!this.native) throw new Error('This account does not use native Codex authentication');
    await this.requireClient().request('account/logout');
  }

  async shutdown(): Promise<void> {
    const client = this.client;
    this.dispose();
    await client?.close();
  }

  private disableExperimentalApi(): void {
    this.experimentalApi = false;
    this.collaborationWarning =
      'This Codex runtime does not support experimental collaboration tools. Agent delegation and team-context refresh are unavailable; ordinary chat remains available.';
  }

  private protectedProfiles(): Record<string, unknown> {
    const filesystem = Object.fromEntries(this.protectedPaths.map((path) => [path, 'deny']));
    return Object.fromEntries(
      ['read', 'write'].flatMap((mode) =>
        [false, true].map((network) => [
          `permissions.orpheus-account-${mode}-${network ? 'network' : 'offline'}`,
          {
            extends: mode === 'write' ? ':workspace' : ':read-only',
            filesystem,
            network: { enabled: network },
          },
        ]),
      ),
    );
  }

  private requireClient(): JsonRpcClient {
    if (!this.client) throw new Error('CodexAdapter.connect() must succeed before use');
    this.client.requestTimeoutMs = this.requestTimeoutMs;
    return this.client;
  }

  private push(threadId: string, event: StreamEvent): void {
    const stream = this.streams.get(threadId);
    if (!stream || stream.done) return;
    stream.queue.push(event);
    if (event.type === 'done' || event.type === 'error') {
      stream.done = true;
      stream.questions?.abort();
    }
    stream.wake?.();
  }

  async submitPrompt(
    threadRef: string | undefined,
    prompt: string,
    options?: PromptOptions,
  ): Promise<SubmitPromptResult> {
    const client = this.requireClient();
    if (
      this.protectedPaths.length &&
      !options?.workspaceFree &&
      options?.permissionMode === 'dangerFullAccess'
    ) {
      if (!(await this.confirmFullAccess?.()))
        throw new Error(
          'Full access was not authorized: commands can access stored native credentials',
        );
    }
    if (threadRef && this.interruptions.has(threadRef))
      throw new Error(
        'The provider has not acknowledged the previous cancellation for this thread',
      );
    if (options?.workspaceFree && !this.experimentalApi)
      throw new Error(
        'This runtime cannot enforce workspace-free permissions. Select a workspace to continue ordinary chat.',
      );
    const catalog = options ? await this.fetchModelCatalog() : undefined;
    const selectedModel = catalog?.find((model) =>
      options?.model ? model.model === options.model : model.isDefault,
    );
    if (catalog && !selectedModel)
      throw new Error('Configured model is not present in the Codex catalog; select a model');
    const model = options?.model ?? selectedModel?.model;
    const effort = options?.reasoningEffort ?? selectedModel?.defaultReasoningEffort;
    const fastTier = selectedModel?.serviceTiers?.find(isFastServiceTier);
    const requestedSpeed = options?.speed ?? 'standard';
    if (requestedSpeed === 'fast' && !fastTier)
      throw new Error('Fast speed is not supported by the selected model');
    // Sent unconditionally (never omitted) so a prior Fast selection can never persist:
    // the app-server's serviceTier is sticky across subsequent turns within a thread.
    const serviceTier = requestedSpeed === 'fast' ? fastTier!.id : 'default';
    const repositories = options?.repositories;
    if (
      repositories &&
      (!this.experimentalApi ||
        options.workspaceFree ||
        options.permissionMode === 'dangerFullAccess' ||
        !repositories.length ||
        options.cwd !== repositories[0].path)
    )
      throw new Error('Cannot enforce repository permissions for this turn.');
    const windowsRepositories = repositories && process.platform === 'win32';
    const excluded = windowsRepositories ? (options.excludedRepositoryPaths ?? []) : [];
    const scopeKey = repositories ? JSON.stringify([repositories, excluded]) : 'null';
    if (
      threadRef &&
      this.loadedThreads.has(threadRef) &&
      (this.threadScopes.get(threadRef) ?? 'null') !== scopeKey
    )
      throw new Error('Repository permissions changed. Start a fresh thread.');
    const approvalPolicy =
      repositories || options?.workspaceFree ? 'never' : (options?.approvalPolicy ?? 'on-request');
    const networkAccess = options?.networkAccess ?? false;
    const conversationDirectory =
      options?.conversationDirectory ??
      (options?.workspaceFree ? options.cwd : undefined) ??
      this.workingDirectory!;
    const cwd = options?.cwd ?? conversationDirectory;
    const protectedProfile =
      this.protectedPaths.length > 0 && options?.permissionMode !== 'dangerFullAccess';
    const repositoryProfiles: Record<string, unknown> = {};
    if (repositories) {
      const roots: string[] = [];
      for (const path of [...repositories.map((r) => r.path), ...excluded]) {
        if (
          repositoryRoot(path) !== path ||
          [...this.protectedPaths, ...roots].some((root) => overlaps(root, path))
        )
          throw new Error('Unsafe or overlapping repository path.');
        roots.push(path);
      }
      for (const mode of ['read', 'write']) {
        const filesystem: Record<string, string> = {
          [windowsRepositories ? ':root' : ':minimal']: 'read',
        };
        for (const path of excluded) filesystem[path] = 'deny';
        if (process.platform === 'linux' && this.runtimeCommand)
          filesystem[this.runtimeCommand] = 'read';
        for (const repo of repositories) {
          const write = mode === 'write' && repo.mode === 'workspaceWrite';
          filesystem[repo.path] = write ? 'write' : 'read';
          if (write)
            for (const name of ['.git', '.agents', '.codex'])
              filesystem[joinRoot(repo.path, name)] = 'read';
        }
        for (const path of this.protectedPaths) filesystem[path] = 'deny';
        for (const enabled of [false, true])
          repositoryProfiles[
            'permissions.orpheus-repos-' + mode + (enabled ? '-network' : '-offline')
          ] = { filesystem, network: { enabled } };
      }
    }
    const permissionProfile = repositories
      ? 'orpheus-repos-' +
        (options.permissionMode === 'workspaceWrite' ? 'write' : 'read') +
        (networkAccess ? '-network' : '-offline')
      : options?.workspaceFree
        ? 'orpheus-conversation'
        : protectedProfile
          ? `orpheus-account-${options?.permissionMode === 'workspaceWrite' ? 'write' : 'read'}-${networkAccess ? 'network' : 'offline'}`
          : undefined;
    const denies = Object.fromEntries(this.protectedPaths.map((path) => [path, 'deny']));
    const config = {
      model,
      serviceTier,
      developerInstructions: options?.instructions,
      cwd,
      // Native already has its own logged-in provider; only SIWC needs an explicit
      // override (the custom provider registered in defaultProcessSpec's -c flags).
      modelProvider: this.native ? undefined : 'openai_chatgpt_plan',
      approvalPolicy,
      approvalsReviewer: 'user',
      sandbox: permissionProfile ? undefined : sandboxMode(options?.permissionMode),
      permissions: permissionProfile,
      config: {
        // Native workspace routing reloads this layer without the typed permissions override.
        default_permissions:
          permissionProfile ??
          (options?.permissionMode === 'dangerFullAccess'
            ? ':danger-full-access'
            : options?.permissionMode === 'workspaceWrite'
              ? ':workspace'
              : ':read-only'),
        'permissions.orpheus-conversation': {
          filesystem: { ':minimal': 'read', [conversationDirectory]: 'read', ...denies },
          network: { enabled: false },
        },
        ...this.protectedProfiles(),
        ...(windowsRepositories ? { 'windows.sandbox': 'elevated' } : {}),
        ...repositoryProfiles,
      },
      // Advertise one delegation mechanism only, with an available handler.
      dynamicTools:
        this.onToolCall && this.experimentalApi && !this.mcpDelegationActive()
          ? [DELEGATE_TOOL_SPEC]
          : undefined,
    };
    // Sanitized: no secrets, no prompt/instructions text. Logged so a bootstrap
    // failure (e.g. a provider-rejected config value) shows what was actually sent.
    const bootstrapContext = () =>
      `account=${this.native ? 'native' : 'siwc'} cwd=${cwd} modelProvider=${config.modelProvider ?? '(native default)'} permissions=${permissionProfile ?? sandboxMode(options?.permissionMode)} model=${model ?? '(default)'}`;
    let threadId = threadRef;
    if (!threadId) {
      let result: { thread: { id: string } };
      this.log(`[bootstrap] thread/start ${bootstrapContext()}`);
      try {
        try {
          result = await client.request('thread/start', config);
        } catch (error) {
          if (!config.dynamicTools || !this.isExperimentalRejection(error)) throw error;
          this.disableExperimentalApi();
          if (repositories) throw new Error('Runtime rejected repository permissions.');
          if (options?.workspaceFree)
            throw new Error(
              'This runtime cannot enforce workspace-free permissions; select a workspace for ordinary chat.',
            );
          result = await client.request('thread/start', { ...config, dynamicTools: undefined });
        }
      } catch (error) {
        this.log(
          `[bootstrap] thread/start failed: ${bootstrapContext()} error=${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
      threadId = result.thread.id;
      this.threadScopes.set(threadId, scopeKey);
      this.loadedThreads.add(threadId);
    } else if (!this.loadedThreads.has(threadId)) {
      const resumeConfig = { ...config, dynamicTools: undefined };
      this.log(`[bootstrap] thread/resume ${bootstrapContext()}`);
      try {
        await client.request('thread/resume', { threadId, ...resumeConfig });
      } catch (error) {
        this.log(
          `[bootstrap] thread/resume failed: ${bootstrapContext()} error=${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
      this.threadScopes.set(threadId, scopeKey);
      this.loadedThreads.add(threadId);
    }
    await options?.onThreadReady?.(threadId);
    options?.signal?.throwIfAborted();
    if (this.streams.has(threadId)) throw new Error('This Codex thread already has an active turn');
    // Subscribe before turn/start: notifications can precede its response.
    const stream: TurnStream = {
      answerQuestions: options?.answerQuestions,
      signal: options?.signal,
      queue: [],
      done: false,
      lastActivityAt: Date.now(),
    };
    this.streams.set(threadId, stream);
    try {
      const attachmentItems: Record<string, unknown>[] = [];
      let promptWithAttachments = prompt;
      for (const attachment of options?.attachments ?? []) {
        if (attachment.kind === 'image') {
          if (!selectedModel?.inputModalities?.includes('image'))
            throw new Error(`Model "${model}" does not accept image attachments`);
          attachmentItems.push({ type: 'localImage', path: attachment.path, detail: 'auto' });
          continue;
        }
        // A "mention" item is never actually read by the model (confirmed live 2026-12-22):
        // the model only discovers files via its own cwd exploration, never resolves a
        // mentioned path on its own, so a mention pointing outside cwd — true of every
        // attachment, since Orpheus's attachment storage never lives in the workspace —
        // silently goes unread. Non-image attachments are inlined directly into the prompt
        // text instead, mirroring the same approach already used for Claude.
        promptWithAttachments += `\n\nAttached file "${attachment.originalName}":\n\n${readFileSync(attachment.path, 'utf8')}`;
      }
      // Reassert cwd each turn because Codex otherwise retains the previous directory.
      const turnParams: Record<string, unknown> = {
        threadId,
        input: [
          { type: 'text', text: promptWithAttachments, text_elements: [] },
          ...attachmentItems,
        ],
        model,
        effort,
        serviceTier,
        approvalPolicy,
        approvalsReviewer: 'user',
        sandboxPolicy: permissionProfile
          ? undefined
          : sandboxPolicy(options?.permissionMode, networkAccess, cwd),
        permissions: permissionProfile,
        cwd,
      };
      if (options?.planQuestions && (!this.experimentalApi || !model || !options.answerQuestions))
        throw new Error('This Codex runtime cannot start interactive planning.');
      if (this.experimentalApi && model && options?.answerQuestions)
        turnParams.collaborationMode = {
          mode: options.planQuestions ? 'plan' : 'default',
          settings: { model, reasoning_effort: effort ?? null, developer_instructions: null },
        };
      // Omitting additionalContext retains its current map; send changes as application context.
      const teammatesContext = options?.teammatesContext;
      if (
        this.experimentalApi &&
        teammatesContext !== undefined &&
        teammatesContext !== this.lastSentTeammatesContext.get(threadId)
      ) {
        turnParams.additionalContext = {
          'orpheus-team-roster': { value: teammatesContext, kind: 'application' },
        };
      }
      this.log(`[bootstrap] turn/start ${bootstrapContext()}`);
      const result = await client.request<{ turn: { id: string } }>('turn/start', turnParams);
      if (this.experimentalApi && teammatesContext !== undefined)
        this.lastSentTeammatesContext.set(threadId, teammatesContext);
      stream.turnId = result.turn.id;
      if (options?.signal?.aborted) {
        await this.cancel(threadId);
        options.signal.throwIfAborted();
      }
      return { threadRef: threadId };
    } catch (error) {
      stream.questions?.abort();
      this.streams.delete(threadId);
      this.log(
        `[bootstrap] turn/start failed: ${bootstrapContext()} error=${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  async *streamResponse(threadRef: string): AsyncIterable<StreamEvent> {
    const stream = this.streams.get(threadRef);
    if (!stream) throw new Error('No active turn for this thread');
    try {
      while (!stream.done || stream.queue.length > 0) {
        if (stream.queue.length === 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await new Promise<void>((resolve) => {
              stream.wake = resolve;
              const checkInactivity = () => {
                const waitingForTool = [...this.toolCalls.values()].some(
                  (call) => call.threadId === threadRef,
                );
                const waitingForApproval = [...this.approvals.values()].some(
                  (request) => (request.params as { threadId?: string })?.threadId === threadRef,
                );
                const elapsed = Date.now() - stream.lastActivityAt;
                if (
                  stream.questions ||
                  waitingForTool ||
                  waitingForApproval ||
                  elapsed < this.inactivityTimeoutMs
                ) {
                  timer = setTimeout(checkInactivity, this.inactivityTimeoutMs);
                  return;
                }
                this.push(threadRef, {
                  type: 'error',
                  message: 'Codex stream inactivity timeout: no provider output received',
                });
                void this.cancel(threadRef).catch(() => {});
              };
              if (this.inactivityTimeoutMs > 0)
                timer = setTimeout(checkInactivity, this.inactivityTimeoutMs);
            });
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
        stream.wake = undefined;
        const event = stream.queue.shift();
        if (event) yield event;
      }
    } finally {
      stream.questions?.abort();
      this.streams.delete(threadRef);
    }
  }

  activeTurnId(threadRef: string): string | undefined {
    const stream = this.streams.get(threadRef);
    return stream && !stream.done ? stream.turnId : undefined;
  }

  async steer(
    threadRef: string,
    text: string,
    expectedTurnId: string,
  ): Promise<{ accepted: true }> {
    const stream = this.streams.get(threadRef);
    if (!stream || stream.done || stream.turnId !== expectedTurnId)
      throw new SteeringRejectedError('The active Codex turn changed');
    this.log(`[steer] request thread=${threadRef} expectedTurn=${expectedTurnId}`);
    try {
      const result = await this.requireClient().request<{ turnId: string }>('turn/steer', {
        threadId: threadRef,
        expectedTurnId,
        input: [{ type: 'text', text, text_elements: [] }],
      });
      if (this.streams.get(threadRef) !== stream || stream.turnId !== expectedTurnId || stream.done)
        throw new Error('Steering acknowledgement belongs to a finished turn');
      stream.turnId = result.turnId;
      this.log(`[steer] accepted thread=${threadRef} turn=${result.turnId}`);
      return { accepted: true };
    } catch (error) {
      this.log(
        `[steer] failed thread=${threadRef} expectedTurn=${expectedTurnId} kind=${error instanceof JsonRpcError ? 'provider-rejection' : 'unconfirmed'}`,
      );
      if (error instanceof JsonRpcError) throw new SteeringRejectedError(error.message);
      throw error;
    }
  }

  async cancel(threadRef: string): Promise<void> {
    const pending = this.interruptions.get(threadRef);
    if (pending) return pending;
    for (const [id, call] of this.toolCalls) {
      if (call.threadId !== threadRef) continue;
      call.abort.abort(new Error('Tool call cancelled'));
      this.requireClient().respond(id, {
        contentItems: [{ type: 'inputText', text: 'Task cancelled' }],
        success: false,
      });
      this.toolCalls.delete(id);
    }
    const turnId = this.streams.get(threadRef)?.turnId;
    if (!turnId) throw new Error('No active Codex turn to cancel');
    this.push(threadRef, { type: 'done' });
    const interrupt = this.requireClient()
      .request('turn/interrupt', { threadId: threadRef, turnId })
      .then(() => {});
    this.interruptions.set(threadRef, interrupt);
    try {
      await interrupt;
    } finally {
      this.interruptions.delete(threadRef);
    }
  }
  async resumeSession(threadRef: string): Promise<void> {
    await this.requireClient().request('thread/resume', {
      threadId: threadRef,
      sandbox: this.protectedPaths.length ? undefined : 'read-only',
      permissions: this.protectedPaths.length ? 'orpheus-account-read-offline' : undefined,
      config: this.protectedPaths.length
        ? { default_permissions: 'orpheus-account-read-offline', ...this.protectedProfiles() }
        : undefined,
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      modelProvider: this.native ? undefined : 'openai_chatgpt_plan',
    });
    this.loadedThreads.add(threadRef);
  }
  async requestCompaction(threadRef: string): Promise<void> {
    await this.requireClient().request('thread/compact/start', { threadId: threadRef });
  }
  async readQuota(): Promise<QuotaInfo | undefined> {
    if (this.quotaReadInFlight) return this.quotaReadInFlight;
    this.quotaNotifications = [];
    const pending = (async () => {
      try {
        const result = await this.requireClient().request('account/rateLimits/read', {
          excludeResetCreditDetails: true,
        });
        let info = quotaRead(result);
        for (const notification of this.quotaNotifications ?? [])
          info = quotaUpdate(info, notification);
        this.quota = info;
        this.log(
          `[quota] account/rateLimits/read returned ${info?.buckets.length ?? 0} usage bucket(s)`,
        );
        return hasQuotaData(info) ? info : undefined;
      } catch (error) {
        this.log(
          `[quota] account/rateLimits/read request failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    })();
    this.quotaReadInFlight = pending;
    try {
      return await pending;
    } finally {
      this.quotaReadInFlight = undefined;
      this.quotaNotifications = undefined;
    }
  }

  onQuotaUpdated(listener: (quota: QuotaInfo | undefined) => void): () => void {
    this.quotaListeners.add(listener);
    return () => {
      this.quotaListeners.delete(listener);
    };
  }
  onContextUsageUpdated(listener: (threadId: string, usage: ContextUsage) => void): () => void {
    this.contextUsageListeners.add(listener);
    return () => {
      this.contextUsageListeners.delete(listener);
    };
  }
  private async handleApproval(request: ServerRequest): Promise<void> {
    const client = this.requireClient();
    if (request.method === 'item/tool/requestUserInput') {
      const p = request.params as {
        threadId: string;
        turnId: string;
        questions: unknown;
        isBlocking?: boolean;
      };
      const stream = this.streams.get(p?.threadId);
      if (
        !stream?.answerQuestions ||
        stream.done ||
        !p.turnId ||
        stream.turnId !== p.turnId ||
        stream.questions ||
        !validQuestions(p.questions)
      ) {
        client.rejectRequest(request.id);
        return;
      }
      const pending = new AbortController();
      stream.questions = pending;
      stream.questionId = request.id;
      const signal = stream.signal
        ? AbortSignal.any([pending.signal, stream.signal])
        : pending.signal;
      try {
        const answers = await stream.answerQuestions(p.questions, signal, p.isBlocking !== false);
        if (!signal.aborted && !stream.done) client.respond(request.id, { answers });
      } catch {
        if (!signal.aborted) client.rejectRequest(request.id);
      } finally {
        stream.questions = undefined;
        stream.questionId = undefined;
        stream.lastActivityAt = Date.now();
      }
      return;
    }
    if (request.method === 'item/tool/call') {
      await this.handleDynamicToolCall(request);
      return;
    }
    if (
      ![
        'item/commandExecution/requestApproval',
        'item/fileChange/requestApproval',
        'item/permissions/requestApproval',
        'mcpServer/elicitation/request',
      ].includes(request.method)
    ) {
      // Exclude params from logs; they may contain commands or file content.
      this.log(`[approval] rejecting unrecognized server request method: ${request.method}`);
      client.rejectRequest(request.id);
      return;
    }
    const options = nativeApprovalOptions(request.method, request.params);
    if (request.method === 'mcpServer/elicitation/request') {
      if (options.length === 0) {
        this.log('[approval] declining unsupported MCP elicitation');
        client.respond(request.id, nativeApprovalResponse(request.method, request.params, false));
        return;
      }
      this.log('[approval] MCP tool approval requested');
    }
    const key = `${typeof request.id}:${request.id}`;
    this.approvals.set(key, request);
    try {
      const selection = await this.approve({
        method: request.method,
        params: request.params,
        options: options.map(({ response: _response, ...option }) => option),
      });
      if (this.approvals.has(key)) {
        this.approvals.delete(key);
        client.respond(
          request.id,
          nativeApprovalResponse(request.method, request.params, selection),
        );
      }
    } finally {
      this.approvals.delete(key);
    }
  }
  // Missing or failed handlers return an error; delegation never succeeds by default.
  private async handleDynamicToolCall(request: ServerRequest): Promise<void> {
    const client = this.requireClient();
    const params = request.params as {
      threadId: string;
      tool: string;
      namespace: string | null;
      arguments: unknown;
    };
    if (!this.onToolCall) {
      client.respond(request.id, {
        contentItems: [{ type: 'inputText', text: 'No tool handler is configured' }],
        success: false,
      });
      return;
    }
    const abort = new AbortController();
    this.toolCalls.set(request.id, { threadId: params.threadId, abort });
    try {
      const outcome = await this.onToolCall({
        tool: params.tool,
        namespace: params.namespace,
        arguments: params.arguments,
        threadId: params.threadId,
        signal: abort.signal,
      });
      if (!this.toolCalls.has(request.id)) return;
      if (outcome.success) {
        client.respond(request.id, {
          contentItems: [{ type: 'inputText', text: outcome.text ?? '' }],
          success: true,
        });
      } else {
        client.respond(request.id, {
          contentItems: [{ type: 'inputText', text: outcome.error ?? 'Tool call failed' }],
          success: false,
        });
      }
    } catch (error) {
      if (this.toolCalls.has(request.id))
        client.respond(request.id, {
          contentItems: [{ type: 'inputText', text: (error as Error).message }],
          success: false,
        });
    } finally {
      this.toolCalls.delete(request.id);
      const stream = this.streams.get(params.threadId);
      if (stream) stream.lastActivityAt = Date.now();
    }
  }

  async resolvePermissionRequest(requestId: string, decision: 'approve' | 'deny'): Promise<void> {
    const request = this.approvals.get(requestId);
    if (!request) throw new Error('Unknown or completed Codex approval request');
    this.approvals.delete(requestId);
    this.requireClient().respond(
      request.id,
      nativeApprovalResponse(request.method, request.params, decision),
    );
  }
  private async fetchModelCatalog(): Promise<CodexModel[]> {
    const models: CodexModel[] = [];
    let cursor: string | null = null;
    do {
      const result: { data: CodexModel[]; nextCursor: string | null } =
        await this.requireClient().request('model/list', { cursor });
      models.push(...result.data);
      cursor = result.nextCursor;
    } while (cursor);
    return models;
  }
  /** Full native catalog, for internal use (e.g. a management UI that wants Codex-specific fields). */
  async listCodexModels(): Promise<CodexModel[]> {
    return this.fetchModelCatalog();
  }
  async listModels(): Promise<ModelInfo[]> {
    const models = await this.fetchModelCatalog();
    return models.map((model) => ({
      id: model.model,
      displayName: model.displayName,
      isDefault: model.isDefault,
      reasoningEfforts: model.supportedReasoningEfforts.map((r) => ({
        effort: r.reasoningEffort,
        description: r.description,
      })),
      supportsFastSpeed: model.serviceTiers?.some(isFastServiceTier) || undefined,
      supportsImageInput: model.inputModalities?.includes('image') || undefined,
    }));
  }
  async readAccount(): Promise<unknown> {
    return this.requireClient().request('account/read', {});
  }
  dispose(): void {
    for (const id of this.streams.keys())
      this.push(id, { type: 'error', message: 'Codex connection closed' });
    this.connected = false;
    for (const call of this.toolCalls.values()) call.abort.abort(new Error('Connection closed'));
    this.toolCalls.clear();
    this.client?.dispose();
    this.client = undefined;
    this.threadScopes.clear();
    this.loadedThreads.clear();
    this.interruptions.clear();
    this.approvals.clear();
    this.lastSentTeammatesContext.clear();
  }
}
