import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApprovalRegistry } from '../../../src/ui/approvalRegistry.ts';
import type { PendingApproval } from '../../../src/ui/approvalRegistry.ts';

function approval(overrides: Partial<PendingApproval> = {}): PendingApproval {
  return {
    requestId: 'req-1',
    accountId: 'acc-1',
    method: 'item/commandExecution/requestApproval',
    summary: 'Run: echo hi',
    ...overrides,
  };
}

test('two simultaneous requests resolve independently without overwriting each other', async () => {
  const registry = new ApprovalRegistry();
  const p1 = registry.register(approval({ requestId: 'req-1' }));
  const p2 = registry.register(approval({ requestId: 'req-2' }));

  assert.equal(registry.list().length, 2);
  assert.equal(registry.resolve('req-2', 'deny'), true);
  assert.equal(await p2, false);
  assert.equal(registry.list().length, 1);

  assert.equal(registry.resolve('req-1', 'approve'), true);
  assert.equal(await p1, true);
  assert.equal(registry.list().length, 0);
});

test('approvals tagged to different sessions/agents stay distinct in list()', () => {
  const registry = new ApprovalRegistry();
  void registry.register(
    approval({ requestId: 'req-1', agentId: 'agent-a', sessionId: 'session-a' }),
  );
  void registry.register(
    approval({ requestId: 'req-2', agentId: 'agent-b', sessionId: 'session-b' }),
  );

  const list = registry.list();
  assert.equal(list.find((a) => a.requestId === 'req-1')?.sessionId, 'session-a');
  assert.equal(list.find((a) => a.requestId === 'req-2')?.sessionId, 'session-b');
});

test('resolve on an unknown requestId is a no-op, never throws', () => {
  const registry = new ApprovalRegistry();
  assert.equal(registry.resolve('ghost', 'approve'), false);
});

test('resolve on an already-resolved requestId (duplicate/stale response) is a no-op', async () => {
  const registry = new ApprovalRegistry();
  const promise = registry.register(approval());
  assert.equal(registry.resolve('req-1', 'approve'), true);
  assert.equal(await promise, true);
  assert.equal(registry.resolve('req-1', 'deny'), false);
});

test('rejectAll(predicate) resolves only matching entries as denied, leaving others pending', async () => {
  const registry = new ApprovalRegistry();
  const matching = registry.register(approval({ requestId: 'req-1', threadId: 'thread-a' }));
  const other = registry.register(approval({ requestId: 'req-2', threadId: 'thread-b' }));

  registry.rejectAll((a) => a.threadId === 'thread-a');

  assert.equal(await matching, false);
  assert.equal(registry.list().length, 1);
  assert.equal(registry.list()[0]?.requestId, 'req-2');
  assert.equal(registry.resolve('req-2', 'approve'), true);
  assert.equal(await other, true);
});

test('rejectAll() with no predicate (disposal case) clears everything as denied', async () => {
  const registry = new ApprovalRegistry();
  const p1 = registry.register(approval({ requestId: 'req-1' }));
  const p2 = registry.register(approval({ requestId: 'req-2' }));

  registry.rejectAll();

  assert.equal(await p1, false);
  assert.equal(await p2, false);
  assert.equal(registry.list().length, 0);
});

test('native option IDs must belong to the independently identified request', async () => {
  const registry = new ApprovalRegistry();
  const one = registry.register(
    approval({
      requestId: 'one',
      options: [{ id: 'acceptForSession', label: 'Allow for session' }],
    }),
  );
  const two = registry.register(
    approval({ requestId: 'two', options: [{ id: 'decline', label: 'Deny' }] }),
  );
  assert.equal(registry.resolve('two', 'acceptForSession'), false);
  assert.equal(registry.resolve('one', 'acceptForSession'), true);
  assert.equal(await one, 'acceptForSession');
  registry.rejectAll();
  assert.equal(await two, false);
});
