export class SteeringRejectedError extends Error {}

export interface ProviderCapabilities {
  steer?: boolean;
  cancel: boolean;
  resumeSession: boolean;
  requestCompaction: boolean;
  readQuota: boolean;
  resolvePermissionRequest: boolean;
  listModels?: boolean;
  // Set only once a live delivery probe (not just a type signature) confirms it; see docs/provider-capabilities.md.
  // pdf omitted/false means no native PDF delivery mechanism; Orchestration falls back to
  // local text-layer extraction when the provider at least supports text attachments.
  attachments?: { images: boolean; text: boolean; pdf?: boolean };
}

// Minimal, shared model/reasoning-effort shape every provider maps its own
// catalog down to. Fields a provider doesn't report stay absent, never guessed.
export interface ModelReasoningEffort {
  effort: string;
  description?: string;
}

export interface ModelInfo {
  id: string;
  displayName?: string;
  isDefault?: boolean;
  reasoningEfforts?: ModelReasoningEffort[];
  // Codex-only today: true only when the live catalog reports a tier it calls "Fast".
  supportsFastSpeed?: boolean;
  // Codex-only today: true only when model/list's inputModalities reports "image".
  supportsImageInput?: boolean;
}

export interface PromptAttachment {
  path: string;
  originalName: string;
  mimeType: string;
  kind: 'image' | 'text' | 'source' | 'log' | 'pdf';
}

export interface PromptOptions {
  planQuestions?: boolean;
  answerQuestions?: import('./codex/userInput.ts').AnswerQuestions;
  excludedRepositoryPaths?: string[];
  repositories?: import('../permissions/repositories.ts').RepositoryScope[];
  model?: string;
  reasoningEffort?: string;
  // Codex-only: maps to the app-server's serviceTier. Unset/omitted means Standard.
  speed?: 'standard' | 'fast';
  instructions?: string;
  // Scopes a Claude native-execution authorization grant to this conversation; unused by
  // other providers.
  sessionId?: string;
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
  // Each adapter translates this into its own native shape; callers must gate on
  // capabilities.attachments first and throw rather than send an unsupported kind.
  attachments?: PromptAttachment[];
}

// Keep agent-authored instructions intact. Only workspace turns can use native prompts.
export function workspaceInstructions(
  provider: 'codex' | 'copilot' | 'claude',
  options?: PromptOptions,
) {
  if (
    options?.workspaceFree !== false ||
    options.repositories ||
    (provider === 'codex' && options.approvalPolicy === 'never')
  )
    return options?.instructions;
  return [
    options.instructions,
    'When a necessary operation needs access, request the narrowest native approval before reporting a blocker. Explain what you need and why. Use the provider permission mechanism instead of asking in chat.',
    provider === 'codex' && (options.approvalPolicy ?? 'on-request') === 'on-request'
      ? 'For a sandbox-blocked command, request approval with sandbox_permissions=require_escalated and a specific justification if supported.'
      : undefined,
    'After approval continue the same task automatically. Do not repeat completed actions. If denied or unavailable, respect the restriction, finish accessible work and explain what remains blocked.',
  ]
    .filter(Boolean)
    .join('\n\n');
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

export type ResponsePart =
  { type: 'text'; id: string; text: string; finalAnswer?: boolean } | ExecutionActivity;

export type StreamEvent =
  | { type: 'delta'; text: string; itemId?: string }
  | { type: 'message'; text: string; itemId: string; finalAnswer?: boolean }
  | { type: 'activity'; activity: ExecutionActivity }
  | { type: 'activityOutput'; itemId: string; text: string }
  | { type: 'done' }
  | {
      type: 'error';
      message: string;
      cancelled?: boolean;
      failureReason?: 'quota' | 'outage';
      stopped?: boolean;
    };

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

// Shared across providers: true only once a QuotaInfo carries an actual reported
// figure, never merely because the object exists.
export function hasQuotaData(info: QuotaInfo | undefined): boolean {
  return (
    info?.ordinaryUsageAllowed !== undefined ||
    !!info?.buckets.some(
      (entry) =>
        entry.primary ||
        entry.secondary ||
        entry.credits ||
        entry.individualLimit ||
        entry.spendControlReached !== undefined ||
        entry.rateLimitReachedType,
    )
  );
}

// Active context size for one provider thread; never account-scoped or cumulative.
export interface ContextUsage {
  totalTokens: number;
  modelContextWindow: number | null;
  observedAt: number;
}

// Minimal shape shared by every per-provider adapter registry (CodexAdapterRegistry,
// CopilotAdapterRegistry), used for provider-agnostic dispatch (registryFor()) in the
// composition root and UI layers. Provider-specific extras (e.g. Codex's native sign-in,
// MCP-vs-dynamicTools mechanism) stay on the concrete registry type, accessed directly.
export interface AdapterRegistry {
  ensureConnected(accountId: string): Promise<ProviderAdapter>;
  isConnected(accountId: string): boolean;
  resolve(accountId: string): ProviderAdapter;
  quotaFor(accountId: string): QuotaState;
  refreshQuota(accountId: string): Promise<void>;
  disconnect(accountId: string): void;
  shutdown(accountId: string): Promise<void>;
  disposeAll(): void;
}

export interface ProviderAdapter {
  canEnforceDelegation?(permissions: {
    permissionMode: string;
    approvalPolicy: string;
    networkAccess: boolean;
  }): boolean;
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
  listModels?(): Promise<ModelInfo[]>;
  onQuotaUpdated?(listener: (quota: QuotaInfo | undefined) => void): () => void;
  onContextUsageUpdated?(listener: (threadId: string, usage: ContextUsage) => void): () => void;
  resolvePermissionRequest?(requestId: string, decision: 'approve' | 'deny'): Promise<void>;
}
