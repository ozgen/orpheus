import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentIntroduction, buildTaskRelevantSummary } from '../../../src/context/context.ts';
import type { Agent } from '../../../src/agents/agents.types.ts';

const coder: Agent = {
  id: 'agent-1',
  alias: 'coder',
  role: 'Implements features',
  accountId: 'acc-1',
  provider: 'codex',
};

test('buildAgentIntroduction includes the agent alias and role', () => {
  const text = buildAgentIntroduction(coder, []);
  assert.match(text, /coder/);
  assert.match(text, /Implements features/);
});

test('buildAgentIntroduction omits the roster section when there are no teammates', () => {
  const text = buildAgentIntroduction(coder, []);
  assert.doesNotMatch(text, /Other agents configured/);
});

test('buildAgentIntroduction includes teammate aliases and roles when present', () => {
  const text = buildAgentIntroduction(coder, [{ alias: 'reviewer', role: 'Reviews code' }]);
  assert.match(text, /@reviewer/);
  assert.match(text, /Reviews code/);
  assert.match(text, /Other agents configured/);
});

test('buildAgentIntroduction never contains anything resembling a credential', () => {
  const text = buildAgentIntroduction(coder, [{ alias: 'reviewer' }]);
  assert.doesNotMatch(text, /token|secret|password|accessToken/i);
});

test('buildTaskRelevantSummary contains the task and an attribution, nothing else', () => {
  const summary = buildTaskRelevantSummary(coder, 'Review the auth changes');
  assert.match(summary, /@coder/);
  assert.match(summary, /Review the auth changes/);
});

test('Gemini introduction does not advertise unavailable delegation tools or a teammate roster', () => {
  const text = buildAgentIntroduction({ ...coder, provider: 'antigravity' }, [
    { alias: 'reviewer' },
  ]);
  assert.match(text, /Gemini \(Antigravity\) conversation only/);
  assert.match(text, /Implements features/);
  assert.doesNotMatch(text, /delegate_to_agent|@reviewer|native Codex/);
});
