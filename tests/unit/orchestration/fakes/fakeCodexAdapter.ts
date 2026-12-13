import type {
  ProviderAdapter,
  PromptOptions,
  StreamEvent,
} from '../../../../src/providers/provider.contract.ts';

export interface FakeCodexAdapterCall {
  threadRef: string | undefined;
  prompt: string;
  options: PromptOptions | undefined;
}

export type FakeCodexAdapter = ProviderAdapter & { calls: FakeCodexAdapterCall[] };

/**
 * In-memory fake for tests only — never used by src/. Canned responses,
 * no process spawned, no real Codex transport. `calls` records every
 * submitPrompt invocation so tests can assert on what Orchestration sent
 * (e.g. team-awareness instructions on a new thread vs. none on a resumed one).
 */
export function createFakeCodexAdapter(options?: { cancellable?: boolean }): FakeCodexAdapter {
  let threadCounter = 0;
  let cancelled = false;
  const calls: FakeCodexAdapterCall[] = [];

  return {
    calls,
    capabilities: {
      cancel: options?.cancellable ?? true,
      resumeSession: true,
      requestCompaction: true,
      readQuota: true,
      resolvePermissionRequest: true,
    },
    async connect() {},
    async submitPrompt(threadRef, prompt, promptOptions) {
      cancelled = false;
      calls.push({ threadRef, prompt, options: promptOptions });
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
