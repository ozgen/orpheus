export class SteeringRejectedError extends Error {}

export interface ProviderCapabilities {
  steer?: boolean;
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
  permissionMode?: 'readOnly' | 'workspaceWrite' | 'dangerFullAccess';
  // Codex AskForApproval subset; the granular object variant is not exposed.
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
  // workspaceWrite does not imply network access.
  networkAccess?: boolean;
  // Refresh existing threads only when the roster changes; omit when no teammates exist.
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

export interface QuotaWindow {
  usedPercent: number;
  remainingPercent: number;
  windowDurationMins?: number;
  resetsAt?: number;
}

export interface QuotaBucket {
  id?: string;
  name?: string;
  primary?: QuotaWindow;
  secondary?: QuotaWindow;
  credits?: { hasCredits: boolean; unlimited: boolean; balance?: string };
  individualLimit?: {
    unit?: string;
    limit: string;
    used: string;
    remainingPercent?: number;
    resetsAt?: number;
  };
  spendControlReached?: boolean;
  rateLimitReachedType?: string;
}

export interface QuotaInfo {
  buckets: QuotaBucket[];
  ordinaryUsageAllowed?: boolean;
  observedAt: number;
  raw: unknown;
}

export interface QuotaState {
  status: 'available' | 'unavailable' | 'stale' | 'exhausted';
  info?: QuotaInfo;
  refreshing: boolean;
  error?: string;
}

// Active context size for one provider thread; never account-scoped or cumulative.
export interface ContextUsage {
  totalTokens: number;
  modelContextWindow: number | null;
  observedAt: number;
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
  steer?(threadRef: string, text: string, expectedTurnId: string): Promise<{ accepted: true }>;
  activeTurnId?(threadRef: string): string | undefined;
  cancel?(threadRef: string): Promise<void>;
  resumeSession?(threadRef: string): Promise<void>;
  requestCompaction?(threadRef: string): Promise<void>;
  readQuota?(): Promise<QuotaInfo | undefined>;
  onQuotaUpdated?(listener: (quota: QuotaInfo | undefined) => void): () => void;
  onContextUsageUpdated?(listener: (threadId: string, usage: ContextUsage) => void): () => void;
  resolvePermissionRequest?(requestId: string, decision: 'approve' | 'deny'): Promise<void>;
}
