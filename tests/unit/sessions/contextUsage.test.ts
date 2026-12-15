import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveContextUsage } from '../../../src/sessions/contextUsage.ts';
import type { Session } from '../../../src/sessions/sessions.types.ts';

function baseSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'session-1',
    participatingAgentIds: [],
    providerThreadRefs: { 'agent-1': 'thread-a' },
    history: [],
    contextUsage: {
      'agent-1': {
        totalTokens: 9000,
        modelContextWindow: 8000,
        observedAt: 1,
        threadRef: 'thread-a',
        model: 'gpt-5',
      },
    },
    ...overrides,
  };
}

test('returns the stored usage uncapped, even exceeding the context window', () => {
  const usage = liveContextUsage(baseSession(), 'agent-1', 'gpt-5');
  assert.deepEqual(usage, { totalTokens: 9000, modelContextWindow: 8000, observedAt: 1 });
});

test('returns undefined when nothing has been recorded for this agent', () => {
  assert.equal(liveContextUsage(baseSession({ contextUsage: {} }), 'agent-1', 'gpt-5'), undefined);
});

test('invalidates telemetry when the thread has been replaced (account reassignment or a new thread)', () => {
  const session = baseSession({ providerThreadRefs: { 'agent-1': 'thread-new' } });
  assert.equal(liveContextUsage(session, 'agent-1', 'gpt-5'), undefined);
});

test('invalidates telemetry when the agent model has changed since it was recorded', () => {
  assert.equal(liveContextUsage(baseSession(), 'agent-1', 'gpt-6'), undefined);
});

test('each agent is tracked independently; one agent missing data does not affect another', () => {
  const session = baseSession({
    providerThreadRefs: { 'agent-1': 'thread-a', 'agent-2': 'thread-b' },
    contextUsage: {
      'agent-1': {
        totalTokens: 100,
        modelContextWindow: 8000,
        observedAt: 1,
        threadRef: 'thread-a',
        model: 'gpt-5',
      },
    },
  });
  assert.equal(liveContextUsage(session, 'agent-1', 'gpt-5')?.totalTokens, 100);
  assert.equal(liveContextUsage(session, 'agent-2', 'gpt-5'), undefined);
});
