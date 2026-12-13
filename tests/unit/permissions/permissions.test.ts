import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDelegatedAction } from '../../../src/permissions/permissions.ts';
import type { Agent } from '../../../src/agents/agents.types.ts';

function agent(overrides: Partial<Agent>): Agent {
  return { id: 'agent-x', alias: 'x', accountId: 'acc-1', provider: 'codex', ...overrides };
}

test('delegationAuthorization "allow" allows the delegated action', () => {
  assert.equal(evaluateDelegatedAction(agent({ delegationAuthorization: 'allow' })), 'allow');
});

test('delegationAuthorization "ask" asks before allowing', () => {
  assert.equal(evaluateDelegatedAction(agent({ delegationAuthorization: 'ask' })), 'ask');
});

test('delegationAuthorization "deny" denies the delegated action', () => {
  assert.equal(evaluateDelegatedAction(agent({ delegationAuthorization: 'deny' })), 'deny');
});

test('an unset delegationAuthorization defaults to asking, not auto-allowing (fail-closed)', () => {
  assert.equal(evaluateDelegatedAction(agent({})), 'ask');
});

test('Codex-native approvalPolicy never substitutes for delegationAuthorization', () => {
  // Reproduces the real bug this field separates: an agent with a very
  // permissive native approvalPolicy ('never') must NOT be treated as
  // having also authorized delegation — only delegationAuthorization governs
  // that, which is unset here and therefore defaults to 'ask'.
  const nativelyPermissiveButUnauthorizedForDelegation = agent({ approvalPolicy: 'never' });
  assert.equal(evaluateDelegatedAction(nativelyPermissiveButUnauthorizedForDelegation), 'ask');
});

test('a stricter receiving-agent policy is never auto-approved regardless of context — delegation narrows, never escalates', () => {
  // Even though this models "the delegating agent would have allowed it",
  // evaluateDelegatedAction only ever looks at the RECEIVING agent's own
  // delegationAuthorization — there is no parameter through which a
  // delegator's more permissive setting could leak in and escalate the
  // receiving agent's.
  const strictReceiver = agent({ delegationAuthorization: 'ask' });
  assert.equal(evaluateDelegatedAction(strictReceiver), 'ask');
});

test('an unknown delegation authorization fails closed', () => {
  const agent = { delegationAuthorization: 'unexpected' } as unknown as Agent;
  assert.equal(evaluateDelegatedAction(agent), 'deny');
});
