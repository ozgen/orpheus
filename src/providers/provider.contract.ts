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

export interface QuotaInfo {
  used: number;
  limit: number | 'unlimited';
  remainingPercent: number;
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
