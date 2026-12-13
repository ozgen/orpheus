import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveAgentPermissions } from '../../../src/permissions/agentPermissions.ts';
import type { Agent } from '../../../src/agents/agents.types.ts';
const agent: Agent = { id: 'a', alias: 'coder', accountId: 'account', provider: 'codex' };

test('effective permissions preserve adapter defaults and apply only explicit session fields', () => {
  assert.deepEqual(effectiveAgentPermissions(agent), {
    permissionMode: 'readOnly',
    approvalPolicy: 'on-request',
    networkAccess: false,
  });
  assert.deepEqual(
    effectiveAgentPermissions(
      { ...agent, permissionMode: 'workspaceWrite', networkAccess: true },
      { approvalPolicy: 'never' },
    ),
    { permissionMode: 'workspaceWrite', approvalPolicy: 'never', networkAccess: true },
  );
  assert.equal(agent.permissionMode, undefined);
});
test('workspace-free restrictions override full access and full access accurately reports unrestricted network', () => {
  assert.deepEqual(effectiveAgentPermissions(agent, { permissionMode: 'dangerFullAccess' }), {
    permissionMode: 'dangerFullAccess',
    approvalPolicy: 'on-request',
    networkAccess: true,
  });
  assert.deepEqual(effectiveAgentPermissions(agent, { permissionMode: 'dangerFullAccess' }, true), {
    permissionMode: 'readOnly',
    approvalPolicy: 'never',
    networkAccess: false,
  });
});
