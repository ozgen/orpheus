import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAliasTaken, isFormValid } from '../../../src/ui/management/managementState.ts';

const agents = [
  { id: 'agent-1', alias: 'coder' },
  { id: 'agent-2', alias: 'reviewer' },
];

test('isAliasTaken detects a conflict with another agent', () => {
  assert.equal(isAliasTaken(agents, 'coder'), true);
  assert.equal(isAliasTaken(agents, 'new-alias'), false);
});

test('isAliasTaken excludes the agent being edited', () => {
  assert.equal(isAliasTaken(agents, 'coder', 'agent-1'), false);
  assert.equal(isAliasTaken(agents, 'coder', 'agent-2'), true);
});

test('isFormValid requires both an alias and an account', () => {
  assert.equal(isFormValid({ alias: 'coder', accountId: 'acc-1' }), true);
  assert.equal(isFormValid({ alias: '', accountId: 'acc-1' }), false);
  assert.equal(isFormValid({ alias: 'coder', accountId: '' }), false);
  assert.equal(isFormValid({ alias: '  ', accountId: 'acc-1' }), false);
});
