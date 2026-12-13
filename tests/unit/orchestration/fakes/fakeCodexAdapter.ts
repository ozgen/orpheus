import type { ProviderAdapter, StreamEvent } from '../../../../src/providers/provider.contract.ts';

/**
 * In-memory fake for tests only — never used by src/. Canned responses,
 * no process spawned, no real Codex transport.
 */
export function createFakeCodexAdapter(options?: { cancellable?: boolean }): ProviderAdapter {
  let threadCounter = 0;
  let cancelled = false;

  return {
    capabilities: {
      cancel: options?.cancellable ?? true,
      resumeSession: true,
      requestCompaction: true,
      readQuota: true,
      resolvePermissionRequest: true,
    },
    async connect() {},
    async submitPrompt(threadRef) {
      cancelled = false;
      return { threadRef: threadRef ?? `fake-thread-${++threadCounter}` };
    },
    async *streamResponse(): AsyncIterable<StreamEvent> {
      if (cancelled) {
        yield { type: 'error', message: 'cancelled' };
        return;
      }
      yield { type: 'delta', text: 'Hello ' };
      yield { type: 'delta', text: 'from fake Codex' };
      yield { type: 'done' };
    },
    async cancel() {
      cancelled = true;
    },
  };
}
