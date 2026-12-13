import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStreamEvent, appendOptimisticUserMessage } from '../../../src/ui/chatState.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';

function baseState(): ChatRenderState {
  return { accounts: [], agents: [], history: [], pendingApprovals: [], view: 'chat' };
}

test('delta events accumulate partial text for the active agent', () => {
  let state = applyStreamEvent(baseState(), 'coder', { type: 'delta', text: 'Hel' });
  state = applyStreamEvent(state, 'coder', { type: 'delta', text: 'lo' });
  assert.equal(state.streaming?.agentAlias, 'coder');
  assert.equal(state.streaming?.partialText, 'Hello');
  assert.equal(state.error, undefined);
});

test('done clears the streaming state', () => {
  let state = applyStreamEvent(baseState(), 'coder', { type: 'delta', text: 'Hi' });
  state = applyStreamEvent(state, 'coder', { type: 'done' });
  assert.equal(state.streaming, undefined);
});

test('error clears streaming and records the message', () => {
  let state = applyStreamEvent(baseState(), 'coder', { type: 'delta', text: 'Hi' });
  state = applyStreamEvent(state, 'coder', { type: 'error', message: 'boom' });
  assert.equal(state.streaming, undefined);
  assert.equal(state.error, 'boom');
});

test('switching agents restarts accumulation rather than mixing text', () => {
  let state = applyStreamEvent(baseState(), 'coder', { type: 'delta', text: 'Hi' });
  state = applyStreamEvent(state, 'reviewer', { type: 'delta', text: 'Yo' });
  assert.equal(state.streaming?.agentAlias, 'reviewer');
  assert.equal(state.streaming?.partialText, 'Yo');
});

test('appendOptimisticUserMessage appends the message and marks busy', () => {
  const state = appendOptimisticUserMessage(baseState(), 'agent-1', 'hello there');
  assert.equal(state.busy, true);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].role, 'user');
  assert.equal(state.history[0].agentId, 'agent-1');
  assert.equal(state.history[0].content, 'hello there');
});

test('appendOptimisticUserMessage preserves any existing history entries', () => {
  const base: ChatRenderState = {
    ...baseState(),
    history: [{ agentId: 'agent-1', role: 'assistant', content: 'earlier reply', timestamp: 't' }],
  };
  const state = appendOptimisticUserMessage(base, 'agent-1', 'follow-up');
  assert.equal(state.history.length, 2);
  assert.equal(state.history[0].content, 'earlier reply');
  assert.equal(state.history[1].content, 'follow-up');
});
