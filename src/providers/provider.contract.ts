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

export interface SubmitPromptResult {
  threadRef: string;
}

export type StreamEvent =
  { type: 'delta'; text: string } | { type: 'done' } | { type: 'error'; message: string };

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
  submitPrompt(threadRef: string | undefined, prompt: string): Promise<SubmitPromptResult>;
  streamResponse(threadRef: string): AsyncIterable<StreamEvent>;
  cancel?(threadRef: string): Promise<void>;
  resumeSession?(threadRef: string): Promise<void>;
  requestCompaction?(threadRef: string): Promise<void>;
  readQuota?(): Promise<QuotaInfo | undefined>;
  resolvePermissionRequest?(requestId: string, decision: 'approve' | 'deny'): Promise<void>;
}
