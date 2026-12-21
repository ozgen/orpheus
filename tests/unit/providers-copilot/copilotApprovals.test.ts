import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PermissionHandler } from '@microsoft/copilot-sdk';
import type { CopilotApprovalDecision } from '../../../src/providers/copilot/copilotPermissions.ts';
import { CopilotAdapter } from '../../../src/providers/copilot/copilotAdapter.ts';
import type { CopilotApprovalRequest } from '../../../src/providers/copilot/copilotAdapter.ts';
import { copilotShellRequest } from '../../fixtures/copilotPermission.ts';

async function setup(
  approve: (request: CopilotApprovalRequest) => Promise<CopilotApprovalDecision>,
) {
  let handler!: PermissionHandler;
  const adapter = new CopilotAdapter(approve);
  Object.assign(adapter, {
    client: {
      createSession: async (config: {
        sessionId: string;
        permissions: { onRequest: PermissionHandler };
      }) => {
        handler = config.permissions.onRequest;
        return {
          sessionId: config.sessionId,
          on: () => () => {},
          send: async () => {},
          abort: async () => {},
        };
      },
    },
  });
  const { threadRef } = await adapter.submitPrompt(undefined, 'check the diff');
  return { adapter, handler, invocation: { sessionId: threadRef } };
}

for (const decision of ['approve', 'deny'] as const) {
  test(`Copilot SDK permission callback binds the caller and returns ${decision} once`, async () => {
    const received: CopilotApprovalRequest[] = [];
    const { handler, invocation } = await setup(async (request) => {
      received.push(request);
      return decision;
    });
    const result = await handler(copilotShellRequest, invocation);
    assert.equal(result.kind, decision === 'approve' ? 'approve-once' : 'reject');
    assert.equal(received[0].threadId, invocation.sessionId);
    assert.deepEqual(received[0].request, copilotShellRequest);
    assert.equal((await handler(copilotShellRequest, { sessionId: 'unknown' })).kind, 'reject');
    assert.equal(received.length, 1);
  });
}

test('cancellation denies a late Copilot approval', async () => {
  let resolve!: (decision: 'approve') => void;
  let entered!: () => void;
  const requested = new Promise<void>((ready) => {
    entered = ready;
  });
  const { adapter, handler, invocation } = await setup(async () => {
    entered();
    return new Promise<'approve'>((done) => {
      resolve = done;
    });
  });
  const pending = handler(copilotShellRequest, invocation);
  await requested;
  await adapter.cancel(invocation.sessionId);
  resolve('approve');
  assert.equal((await pending).kind, 'reject');
});

test('session command approvals use SDK scopes and reject unsupported or managed requests', async () => {
  const { handler, invocation } = await setup(async () => 'approve-session');
  const request = { ...copilotShellRequest, canOfferSessionApproval: true };
  assert.deepEqual(await handler(request, invocation), {
    kind: 'approve-for-session',
    approval: { kind: 'commands', commandIdentifiers: ['git'] },
  });
  assert.equal((await handler(copilotShellRequest, invocation)).kind, 'reject');
  assert.equal(
    (await handler({ ...request, managedApprovalRequired: true }, invocation)).kind,
    'reject',
  );
  assert.equal(
    (await handler({ ...request, requestSandboxBypass: true }, invocation)).kind,
    'reject',
  );
});

test('changing Copilot conversation permissions reapplies SDK modes on resumed turns', async () => {
  const modes: unknown[] = [];
  const adapter = new CopilotAdapter();
  let sessionId = '';
  const session = {
    get sessionId() {
      return sessionId;
    },
    on: () => () => {},
    send: async () => {},
    abort: async () => {},
  };
  const configured = (config: { permissions: { mode: unknown } }) => {
    modes.push(config.permissions.mode);
    return session;
  };
  Object.assign(adapter, {
    client: {
      createSession: async (config: { sessionId: string; permissions: { mode: unknown } }) => {
        sessionId = config.sessionId;
        return configured(config);
      },
      resumeSession: async (_id: string, config: { permissions: { mode: unknown } }) =>
        configured(config),
    },
  });
  for (const permissionMode of [
    'readOnly',
    'workspaceWrite',
    'dangerFullAccess',
    'readOnly',
  ] as const) {
    const { threadRef } = await adapter.submitPrompt(sessionId || undefined, 'check the diff', {
      permissionMode,
    });
    await adapter.cancel(threadRef);
    for await (const event of adapter.streamResponse(threadRef)) assert.equal(event.type, 'error');
  }
  assert.deepEqual(modes, ['manual', 'assisted', 'allow-all', 'manual']);
});
