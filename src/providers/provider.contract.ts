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

// Codex reports percent-used rolling windows; raw preserves the provider payload.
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
