/**
 * Capability-discovery contract (docs/architecture.md). Core operations are
 * required of every adapter; everything else is declared via `capabilities`
 * and must be truthfully reported absent, never faked, when unsupported.
 */
export interface ProviderCapabilities {
  cancel: boolean;
  resumeSession: boolean;
  requestCompaction: boolean;
  readQuota: boolean;
  resolvePermissionRequest: boolean;
}

export interface PromptOptions {
  model?: string;
  reasoningEffort?: string;
  instructions?: string;
  cwd?: string;
  workspaceFree?: boolean;
  conversationDirectory?: string;
  signal?: AbortSignal;
  onThreadReady?: (threadRef: string) => Promise<void>;
  /** Verified against the pinned Codex runtime's generated SandboxMode/SandboxPolicy types. */
  permissionMode?: 'readOnly' | 'workspaceWrite' | 'dangerFullAccess';
  /** Codex's documented AskForApproval enum, minus the `granular` object variant (not exposed yet). */
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
  /** Independent of permissionMode — workspaceWrite never implies network access on its own. */
  networkAccess?: boolean;
  /**
   * Rendered team-roster text for dynamic agent-awareness refresh on an
   * EXISTING thread. Undefined when there are no teammates. Adapters that
   * support this should only actually resend it when it changed since the
   * last turn on that thread — never on every turn.
   */
  teammatesContext?: string;
}

export interface SubmitPromptResult {
  threadRef: string;
}

export interface ProviderFileChange {
  path: string;
  kind: 'add' | 'delete' | 'update';
  diff: string;
  movePath?: string;
  additions?: number;
  deletions?: number;
}

export interface ExecutionActivity {
  changes?: ProviderFileChange[];
  type: 'activity';
  id: string;
  kind: string;
  title: string;
  status: string;
  command?: string;
  cwd?: string;
  output?: string;
  detail?: string;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
}

export type ResponsePart = { type: 'text'; id: string; text: string } | ExecutionActivity;

export type StreamEvent =
  | { type: 'delta'; text: string; itemId?: string }
  | { type: 'message'; text: string; itemId: string }
  | { type: 'activity'; activity: ExecutionActivity }
  | { type: 'activityOutput'; itemId: string; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string; cancelled?: boolean };

/**
 * Normalized to what was actually verified live against Codex's
 * account/rateLimits/read (docs/provider-capabilities.md §2a) — Codex reports
 * percent-used rolling windows, not a used/limit pair. `raw` carries the
 * provider-native payload for anything the normalized fields don't cover,
 * rather than inventing fields no provider actually returns.
 */
export interface QuotaInfo {
  usedPercent: number;
  resetsAt: number;
  raw: unknown;
}

export interface ProviderAdapter {
  readonly capabilities: ProviderCapabilities;
  connect(accountHandle: unknown): Promise<void>;
  submitPrompt(
    threadRef: string | undefined,
    prompt: string,
    options?: PromptOptions,
  ): Promise<SubmitPromptResult>;
  streamResponse(threadRef: string): AsyncIterable<StreamEvent>;
  cancel?(threadRef: string): Promise<void>;
  resumeSession?(threadRef: string): Promise<void>;
  requestCompaction?(threadRef: string): Promise<void>;
  readQuota?(): Promise<QuotaInfo | undefined>;
  resolvePermissionRequest?(requestId: string, decision: 'approve' | 'deny'): Promise<void>;
}
