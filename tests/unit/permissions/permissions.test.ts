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
  // Native command approval must not authorize delegation.
  const nativelyPermissiveButUnauthorizedForDelegation = agent({ approvalPolicy: 'never' });
  assert.equal(evaluateDelegatedAction(nativelyPermissiveButUnauthorizedForDelegation), 'ask');
});

test('a stricter receiving-agent policy is never auto-approved regardless of context — delegation narrows, never escalates', () => {
  // Only the receiving agent's delegation policy can authorize this handoff.
  const strictReceiver = agent({ delegationAuthorization: 'ask' });
  assert.equal(evaluateDelegatedAction(strictReceiver), 'ask');
});

test('an unknown delegation authorization fails closed', () => {
  const agent = { delegationAuthorization: 'unexpected' } as unknown as Agent;
  assert.equal(evaluateDelegatedAction(agent), 'deny');
});
