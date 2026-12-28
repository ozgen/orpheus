import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { SessionStore, collectReferencedAttachmentIds } from '../../../src/sessions/sessions.ts';
import type { AttachmentRef } from '../../../src/sessions/attachments.types.ts';

function attachment(id: string): AttachmentRef {
  return {
    id,
    originalName: `${id}.png`,
    kind: 'image',
    mimeType: 'image/png',
    sizeBytes: 10,
    storagePath: `/tmp/${id}`,
    status: 'ready',
    addedAt: '2026-12-22T00:00:00.000Z',
  };
}

async function withTempStorage(fn: (storage: FileStorage) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    await fn(new FileStorage(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('session persists thread refs and history across a simulated restart', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-abc');
    await sessions.appendHistory('session-1', {
      agentId: 'agent-1',
      role: 'user',
      content: 'hello',
      timestamp: new Date().toISOString(),
    });

    // Reopen storage to simulate an editor restart.
    const reopened = new SessionStore(storage);
    const session = await reopened.get('session-1');
    assert.ok(session);
    assert.equal(session?.providerThreadRefs['agent-1'], 'thread-abc');
    assert.equal(session?.history.length, 1);
    assert.deepEqual(session?.participatingAgentIds, ['agent-1']);
  });
});

test('clearThreadRefsForAgent removes the ref from every session but leaves other agents untouched', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.create('session-2');
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-abc');
    await sessions.setThreadRef('session-1', 'agent-2', 'thread-xyz');
    await sessions.setThreadRef('session-2', 'agent-1', 'thread-def');

    await sessions.clearThreadRefsForAgent('agent-1');

    const session1 = await sessions.get('session-1');
    const session2 = await sessions.get('session-2');
    assert.equal(session1?.providerThreadRefs['agent-1'], undefined);
    assert.equal(session1?.providerThreadRefs['agent-2'], 'thread-xyz');
    assert.equal(session2?.providerThreadRefs['agent-1'], undefined);
  });
});

test('getThreadRef throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.getThreadRef('missing', 'agent-1'), /Unknown session/);
  });
});

test('list returns every stored session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.create('session-2');
    const all = await sessions.list();
    assert.deepEqual(all.map((s) => s.id).sort(), ['session-1', 'session-2']);
  });
});

test('rename sets the session title', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.rename('session-1', 'My renamed chat');
    const session = await sessions.get('session-1');
    assert.equal(session?.title, 'My renamed chat');
  });
});

test('rename throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.rename('missing', 'title'), /Unknown session/);
  });
});

test('remove deletes the session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.remove('session-1');
    assert.equal(await sessions.get('session-1'), undefined);
  });
});

test('setWorkspacePath persists and restores across a simulated restart', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setWorkspacePath('session-1', '/repo/root');

    const reopened = new SessionStore(storage);
    const session = await reopened.get('session-1');
    assert.equal(session?.workspacePath, '/repo/root');
  });
});

test('setWorkspacePath can clear a previously-set path', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setWorkspacePath('session-1', '/repo/root');
    await sessions.setWorkspacePath('session-1', undefined);
    const session = await sessions.get('session-1');
    assert.equal(session?.workspacePath, undefined);
  });
});

test('setWorkspacePath throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.setWorkspacePath('missing', '/repo'), /Unknown session/);
  });
});

test('restart recovery preserves partial results once and marks abandoned tasks interrupted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-recovery-'));
  try {
    const sessions = new SessionStore(new FileStorage(dir));
    await sessions.create('session');
    await sessions.saveTask('session', {
      id: 'task',
      agentId: 'agent',
      description: 'Work',
      status: 'running',
      startedAt: new Date().toISOString(),
      partialResult: 'Saved partial',
    });
    const restarted = new SessionStore(new FileStorage(dir));
    await restarted.recoverInterruptedTasks();
    await restarted.recoverInterruptedTasks();
    const session = await restarted.get('session');
    assert.equal(session?.tasks?.[0].status, 'interrupted');
    assert.equal(session?.tasks?.[0].partialResult, 'Saved partial');
    assert.equal(session?.history.length, 1);
    assert.equal(session?.history[0].content, 'Saved partial');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setContextUsage persists per agent, independent of other agents, and can decrease', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setContextUsage('session-1', 'agent-1', {
      totalTokens: 5000,
      modelContextWindow: 8000,
      observedAt: 1,
      threadRef: 'thread-a',
    });
    await sessions.setContextUsage('session-1', 'agent-2', {
      totalTokens: 100,
      modelContextWindow: 8000,
      observedAt: 2,
      threadRef: 'thread-b',
    });
    let session = await sessions.get('session-1');
    assert.equal(session?.contextUsage?.['agent-1'].totalTokens, 5000);
    assert.equal(session?.contextUsage?.['agent-2'].totalTokens, 100);

    // Compaction (or any later report) can lower it — never clamped/monotonic.
    await sessions.setContextUsage('session-1', 'agent-1', {
      totalTokens: 200,
      modelContextWindow: 8000,
      observedAt: 3,
      threadRef: 'thread-a',
    });
    session = await sessions.get('session-1');
    assert.equal(session?.contextUsage?.['agent-1'].totalTokens, 200);
    assert.equal(session?.contextUsage?.['agent-2'].totalTokens, 100);
  });
});

test('queue claims exclude conflicting tasks, persist ordering and pause after recovery', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('queue');
    const task = (id: string) => ({
      id,
      agentId: 'agent',
      description: id,
      status: 'queued' as const,
      startedAt: 'same timestamp',
      partialResult: '',
    });
    await store.enqueue('queue', task('first'));
    await store.enqueue('queue', task('second'));
    await store.manageQueue('queue', 'agent', 'reorder', ['second', 'first']);
    const claims = await Promise.all([
      store.claimNextQueuedTask('queue', 'agent'),
      store.claimNextQueuedTask('queue', 'agent'),
    ]);
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal(claims.find(Boolean)?.id, 'second');
    await assert.rejects(
      () => store.reserveTask('queue', { ...task('other'), status: 'running' }),
      /reserved task/,
    );
    await assert.rejects(
      () => store.manageQueue('queue', 'agent', 'edit', ['second'], 'changed'),
      /editable/,
    );
    const reopened = new SessionStore(storage);
    await reopened.recoverInterruptedTasks();
    assert.equal((await reopened.getTask('queue', 'second'))?.status, 'interrupted');
    assert.equal((await reopened.getTask('queue', 'first'))?.status, 'queued');
    assert.equal(await reopened.claimNextQueuedTask('queue', 'agent'), undefined);
    await reopened.setQueuePaused('queue', 'agent', false);
    assert.equal((await reopened.claimNextQueuedTask('queue', 'agent'))?.id, 'first');
  });
});

test('reordering persists pending-only dispatch order without changing terminal tasks', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    for (const id of ['one', 'two', 'three'])
      await sessions.enqueue('s', {
        id,
        agentId: 'a',
        description: id,
        status: 'queued',
        startedAt: 'same timestamp',
        partialResult: '',
      });
    await sessions.manageQueue('s', 'a', 'remove', ['two']);
    await assert.rejects(
      () => sessions.manageQueue('s', 'a', 'reorder', ['two', 'one', 'three']),
      /editable/,
    );
    await sessions.manageQueue('s', 'a', 'reorder', ['three', 'one']);
    const reopened = new SessionStore(storage);
    assert.equal((await reopened.getTask('s', 'two'))?.status, 'cancelled');
    const first = (await reopened.claimNextQueuedTask('s', 'a'))!;
    assert.equal(first.id, 'three');
    await assert.rejects(
      () => reopened.manageQueue('s', 'a', 'edit', [first.id], 'late edit'),
      /editable/,
    );
    await reopened.finishTask('s', { ...first, status: 'completed', finishedAt: '2026-12-15' });
    assert.equal((await reopened.claimNextQueuedTask('s', 'a'))?.id, 'one');
    assert.equal((await reopened.getTask('s', 'three'))?.status, 'completed');
  });
});

test('crash recovery retains uncertain pending steering without replay', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    await sessions.saveTask('s', {
      id: 'active',
      agentId: 'a',
      description: 'Original',
      status: 'running',
      startedAt: '2026-12-15',
      partialResult: '',
    });
    await sessions.enqueue('s', {
      id: 'q',
      agentId: 'a',
      description: 'Correction',
      status: 'queued',
      startedAt: '2026-12-15',
      partialResult: '',
    });
    await sessions.reserveQueuedSteering('s', 'a', 'q', 'active', 'turn');
    await assert.rejects(
      () => sessions.manageQueue('s', 'a', 'edit', ['q'], 'replace'),
      /editable/,
    );
    const restarted = new SessionStore(storage);
    await restarted.recoverInterruptedTasks();
    const task = (await restarted.getTask('s', 'q'))!;
    assert.equal(task.steering?.state, 'uncertain');
    assert.equal(task.description, 'Correction');
    await restarted.setQueuePaused('s', 'a', false);
    assert.equal(await restarted.claimNextQueuedTask('s', 'a'), undefined);
  });
});

test('recovery does not pause idle agents for completed or already acknowledged interrupted history', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('queue');
    await store.enqueue('queue', {
      id: 'old',
      agentId: 'idle',
      description: 'done',
      status: 'queued',
      partialResult: '',
      startedAt: '2026-12-16',
    });
    const old = (await store.claimNextQueuedTask('queue', 'idle'))!;
    await store.finishTask('queue', { ...old, status: 'completed' });
    await store.saveTask('queue', { ...old, id: 'interrupted', status: 'interrupted' });
    await store.setQueuePaused('queue', 'idle', false);
    const restarted = new SessionStore(storage);
    await restarted.recoverInterruptedTasks();
    assert.equal((await restarted.get('queue'))?.queuePaused?.idle, false);
    await restarted.enqueue('queue', { ...old, id: 'new', status: 'queued' });
    assert.equal((await restarted.claimNextQueuedTask('queue', 'idle'))?.id, 'new');
    await restarted.setQueuePaused('queue', 'idle', true);
    await restarted.recoverInterruptedTasks();
    assert.equal((await restarted.get('queue'))?.queuePaused?.idle, true);
  });
});

test('Run now claims only the selected paused item atomically and excludes steering or competing dispatch', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('queue');
    for (const id of ['one', 'two', 'held'])
      await store.enqueue('queue', {
        id,
        agentId: 'agent',
        description: id,
        status: 'queued',
        partialResult: '',
        startedAt: '2026-12-16',
      });
    await store.setQueuePaused('queue', 'agent', true);
    assert.equal(await store.claimNextQueuedTask('queue', 'agent'), undefined);
    const results = await Promise.all([
      store.claimNextQueuedTask('queue', 'agent', 'two'),
      store.claimNextQueuedTask('queue', 'agent', 'one'),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(results[0]?.id, 'two');
    assert.equal((await store.getTask('queue', 'one'))?.status, 'queued');
    assert.equal((await store.get('queue'))?.queuePaused?.agent, true);
    await store.finishTask('queue', { ...results[0]!, status: 'completed' });
    const held = (await store.getTask('queue', 'held'))!;
    await store.saveTask('queue', {
      ...held,
      steering: { state: 'pending', taskId: 'active', turnId: 'turn' },
    });
    assert.equal(await store.claimNextQueuedTask('queue', 'agent', 'held'), undefined);
  });
});

test('collaboration plans persist, require matching revision to edit/decide, and survive a simulated restart', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('session-1');
    const plan = {
      id: 'plan-1',
      objective: 'Ship the feature',
      proposedByAgentId: 'agent-1',
      proposedByAlias: 'architect',
      status: 'pending' as const,
      tasks: [
        { id: 't1', description: 'Implement', acceptanceCriteria: 'Tests pass' },
        { id: 't2', description: 'Review', acceptanceCriteria: 'No defects', dependsOn: ['t1'] },
      ],
      createdAt: new Date().toISOString(),
      revision: 1,
    };
    await store.proposePlan('session-1', plan);
    assert.deepEqual(
      (await store.getPlan('session-1', 'plan-1'))?.tasks.map((t) => t.id),
      ['t1', 't2'],
    );

    await assert.rejects(
      () => store.updatePlan('session-1', 'plan-1', 2, undefined, plan.tasks),
      /changed since you loaded it/,
    );
    await store.updatePlan('session-1', 'plan-1', 1, 'Ship the feature, revised', plan.tasks);
    const edited = await store.getPlan('session-1', 'plan-1');
    assert.equal(edited?.objective, 'Ship the feature, revised');
    assert.equal(edited?.revision, 2);

    await assert.rejects(
      () => store.decidePlan('session-1', 'plan-1', 1, 'approved'),
      /changed since you loaded it/,
    );
    await store.decidePlan('session-1', 'plan-1', 2, 'approved');
    assert.equal((await store.getPlan('session-1', 'plan-1'))?.status, 'approved');

    // An approved plan with no execution progress can still be edited; it reverts
    // to pending and requires re-approval.
    await store.updatePlan('session-1', 'plan-1', 3, undefined, plan.tasks);
    const reverted = await store.getPlan('session-1', 'plan-1');
    assert.equal(reverted?.status, 'pending');
    await store.decidePlan('session-1', 'plan-1', 4, 'approved');
    await assert.rejects(
      () => store.decidePlan('session-1', 'plan-1', 5, 'rejected'),
      /Plan already decided/,
    );

    // Reopen storage to simulate an editor restart.
    const reopened = new SessionStore(storage);
    const restored = await reopened.getPlan('session-1', 'plan-1');
    assert.equal(restored?.status, 'approved');
    assert.equal(restored?.objective, 'Ship the feature, revised');
    assert.equal(restored?.revision, 5);
  });
});

test('setPlanDismissed hides a decided plan without touching its persisted content, and refuses to dismiss a pending plan', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('session-1');
    const plan = {
      id: 'plan-1',
      objective: 'Ship the feature',
      proposedByAgentId: 'agent-1',
      status: 'pending' as const,
      tasks: [{ id: 't1', description: 'Implement', acceptanceCriteria: 'Tests pass' }],
      createdAt: new Date().toISOString(),
      revision: 1,
    };
    await store.proposePlan('session-1', plan);

    await assert.rejects(
      () => store.setPlanDismissed('session-1', 'plan-1', true),
      /cannot be dismissed/,
    );

    await store.decidePlan('session-1', 'plan-1', 1, 'approved');
    await store.setPlanDismissed('session-1', 'plan-1', true);
    let stored = await store.getPlan('session-1', 'plan-1');
    assert.equal(stored?.dismissed, true);
    assert.equal(stored?.status, 'approved');
    assert.equal(stored?.revision, 2, 'dismissal does not consume a revision');

    await store.setPlanDismissed('session-1', 'plan-1', false);
    stored = await store.getPlan('session-1', 'plan-1');
    assert.equal(stored?.dismissed, false);
    assert.equal(stored?.objective, 'Ship the feature');
  });
});

test('cancelPlan only transitions an approved plan, preserves the original decision, and rejects invalid transitions', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('session-1');
    const plan = {
      id: 'plan-1',
      objective: 'Ship the feature',
      proposedByAgentId: 'agent-1',
      status: 'pending' as const,
      tasks: [{ id: 't1', description: 'Implement', acceptanceCriteria: 'Tests pass' }],
      createdAt: new Date().toISOString(),
      revision: 1,
    };
    await store.proposePlan('session-1', plan);

    // A pending plan cannot be cancelled; it must be decided first.
    await assert.rejects(
      () => store.cancelPlan('session-1', 'plan-1', 1),
      /Only an approved plan can be cancelled/,
    );

    await store.decidePlan('session-1', 'plan-1', 1, 'approved');
    const approved = await store.getPlan('session-1', 'plan-1');
    assert.equal(approved?.revision, 2);

    // Stale revision is rejected before anything is mutated.
    await assert.rejects(
      () => store.cancelPlan('session-1', 'plan-1', 1, 'No longer needed'),
      /changed since you loaded it/,
    );

    await store.cancelPlan('session-1', 'plan-1', 2, 'No longer needed');
    const cancelled = await store.getPlan('session-1', 'plan-1');
    assert.equal(cancelled?.status, 'cancelled');
    assert.equal(cancelled?.cancellationReason, 'No longer needed');
    assert.ok(cancelled?.cancelledAt);
    // The original approval decision is preserved, not overwritten by cancellation.
    assert.equal(cancelled?.decidedAt, approved?.decidedAt);
    assert.equal(cancelled?.decisionReason, approved?.decisionReason);
    assert.equal(cancelled?.revision, 3);

    // A cancelled plan cannot be approved, rejected, edited, or cancelled again.
    await assert.rejects(
      () => store.decidePlan('session-1', 'plan-1', 3, 'approved'),
      /Plan already decided/,
    );
    await assert.rejects(
      () => store.updatePlan('session-1', 'plan-1', 3, undefined, plan.tasks),
      /can be edited/,
    );
    await assert.rejects(
      () => store.cancelPlan('session-1', 'plan-1', 3),
      /Only an approved plan can be cancelled/,
    );

    // A rejected (never-approved) plan cannot be cancelled either.
    const second = { ...plan, id: 'plan-2', revision: 1 };
    await store.proposePlan('session-1', second);
    await store.decidePlan('session-1', 'plan-2', 1, 'rejected');
    await assert.rejects(
      () => store.cancelPlan('session-1', 'plan-2', 2),
      /Only an approved plan can be cancelled/,
    );

    // Cancellation survives a simulated restart.
    const reopened = new SessionStore(storage);
    const restored = await reopened.getPlan('session-1', 'plan-1');
    assert.equal(restored?.status, 'cancelled');
    assert.equal(restored?.cancellationReason, 'No longer needed');
  });
});

test('plan execution: start/pause/cancel transitions, ownership, and restart reconciliation', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('session-1');
    const plan = {
      id: 'plan-1',
      objective: 'Ship it',
      proposedByAgentId: 'agent-1',
      status: 'pending' as const,
      tasks: [
        {
          id: 't1',
          description: 'Implement',
          acceptanceCriteria: 'x',
          suggestedAssigneeAgentId: 'agent-2',
        },
        {
          id: 't2',
          description: 'Review',
          acceptanceCriteria: 'y',
          suggestedAssigneeAgentId: 'agent-2',
          dependsOn: ['t1'],
        },
      ],
      createdAt: new Date().toISOString(),
      revision: 1,
    };
    await store.proposePlan('session-1', plan);
    await store.decidePlan('session-1', 'plan-1', 1, 'approved');

    await assert.rejects(() => store.pausePlanExecution('session-1', 'plan-1'), /not running/);
    await store.startPlanExecution('session-1', 'plan-1');
    const started = await store.getPlan('session-1', 'plan-1');
    assert.equal(started?.execution?.status, 'running');
    assert.deepEqual(Object.keys(started!.execution!.taskRuns).sort(), ['t1', 't2']);

    await assert.rejects(
      () => store.startPlanExecution('session-1', 'plan-1'),
      /cannot be started from its current status: running/,
    );

    await store.recordPlanTaskDispatch('session-1', 'plan-1', 't1', 'session-task-1');
    await store.markPlanTaskRunning('session-1', 'plan-1', 't1');
    let plan1 = await store.getPlan('session-1', 'plan-1');
    assert.equal(plan1?.execution?.taskRuns['t1'].status, 'running');
    assert.equal(plan1?.execution?.currentTaskId, 't1');

    await store.pausePlanExecution('session-1', 'plan-1');
    plan1 = await store.getPlan('session-1', 'plan-1');
    assert.equal(plan1?.execution?.status, 'pausing');
    assert.equal(await store.recordPlanTaskDispatch('session-1', 'plan-1', 't2', 'late'), false);
    assert.equal(
      (await store.getPlan('session-1', 'plan-1'))?.execution?.taskRuns.t2.status,
      'pending',
    );
    // Resume must not race past a pending pause request.
    await assert.rejects(
      () => store.startPlanExecution('session-1', 'plan-1'),
      /cannot be started from its current status: pausing/,
    );

    await store.finishPlanTaskRun('session-1', 'plan-1', 't1', { status: 'completed' });
    await store.finishPlanExecutionTransition('session-1', 'plan-1', 'paused');
    plan1 = await store.getPlan('session-1', 'plan-1');
    assert.equal(plan1?.execution?.status, 'paused');
    assert.equal(plan1?.execution?.taskRuns['t1'].status, 'completed');
    assert.equal(plan1?.execution?.currentTaskId, undefined);

    // Resume, dispatch t2, then simulate a restart mid-flight.
    await store.startPlanExecution('session-1', 'plan-1');
    await store.recordPlanTaskDispatch('session-1', 'plan-1', 't2', 'session-task-2');
    await store.markPlanTaskRunning('session-1', 'plan-1', 't2');

    const reopened = new SessionStore(storage);
    await reopened.recoverInterruptedTasks();
    const recovered = await reopened.getPlan('session-1', 'plan-1');
    assert.equal(recovered?.execution?.status, 'paused');
    assert.equal(recovered?.execution?.taskRuns['t2'].status, 'interrupted');
    assert.equal(recovered?.execution?.taskRuns['t1'].status, 'completed');

    // Resuming without acknowledging the interrupted task is refused.
    await assert.rejects(
      () => reopened.startPlanExecution('session-1', 'plan-1'),
      /Task "t2" was interrupted by a restart; explicit retry confirmation is required/,
    );
    await reopened.startPlanExecution('session-1', 'plan-1', 't2');
    const resumed = await reopened.getPlan('session-1', 'plan-1');
    assert.equal(resumed?.execution?.status, 'running');
    assert.equal(resumed?.execution?.taskRuns['t2'].status, 'pending');
    assert.equal(resumed?.execution?.taskRuns['t2'].previousAttempts?.length, 1);
    assert.equal(resumed?.execution?.taskRuns['t2'].previousAttempts?.[0].status, 'interrupted');

    // A completed execution cannot be silently restarted.
    await reopened.recordPlanTaskDispatch('session-1', 'plan-1', 't2', 'session-task-3');
    await reopened.finishPlanTaskRun('session-1', 'plan-1', 't2', { status: 'completed' });
    await reopened.finishPlanExecutionTransition('session-1', 'plan-1', 'completed');
    await assert.rejects(
      () => reopened.startPlanExecution('session-1', 'plan-1'),
      /cannot be started from its current status: completed/,
    );
  });
});

test('cancelPlan is refused while execution is running or pausing', async () => {
  await withTempStorage(async (storage) => {
    const store = new SessionStore(storage);
    await store.create('session-1');
    await store.proposePlan('session-1', {
      id: 'plan-1',
      objective: 'Ship it',
      proposedByAgentId: 'agent-1',
      status: 'pending',
      tasks: [
        {
          id: 't1',
          description: 'x',
          acceptanceCriteria: 'y',
          suggestedAssigneeAgentId: 'agent-2',
        },
      ],
      createdAt: new Date().toISOString(),
      revision: 1,
    });
    await store.decidePlan('session-1', 'plan-1', 1, 'approved');
    await store.startPlanExecution('session-1', 'plan-1');
    await assert.rejects(
      () => store.cancelPlan('session-1', 'plan-1', 2),
      /Stop execution before cancelling the plan/,
    );
  });
});

test('manageQueue edit replaces attachments only when explicitly provided', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    await sessions.enqueue('s', {
      id: 't',
      agentId: 'a',
      description: 'first',
      attachments: [attachment('one')],
      status: 'queued',
      startedAt: 'same timestamp',
      partialResult: '',
    });
    await sessions.manageQueue('s', 'a', 'edit', ['t'], 'edited text');
    assert.deepEqual((await sessions.getTask('s', 't'))?.attachments, [attachment('one')]);
    await sessions.manageQueue('s', 'a', 'edit', ['t'], 'edited again', [attachment('two')]);
    assert.deepEqual((await sessions.getTask('s', 't'))?.attachments, [attachment('two')]);
  });
});

test('manageQueue retry snapshots the prior attachments into previousAttempts and carries them forward', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    await sessions.enqueue('s', {
      id: 't',
      agentId: 'a',
      description: 'prompt',
      attachments: [attachment('one')],
      status: 'queued',
      startedAt: 'same timestamp',
      partialResult: '',
    });
    const claimed = await sessions.claimNextQueuedTask('s', 'a');
    await sessions.finishTask('s', {
      ...claimed!,
      status: 'failed',
      error: 'boom',
      finishedAt: 'later',
    });
    await sessions.manageQueue('s', 'a', 'retry', ['t']);
    const retried = await sessions.getTask('s', 't');
    assert.equal(retried?.status, 'queued');
    assert.deepEqual(retried?.attachments, [attachment('one')]);
    assert.deepEqual(retried?.previousAttempts?.[0]?.attachments, [attachment('one')]);
  });
});

test('draft attachments persist across a simulated restart and are cleared independently per agent', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    await sessions.addDraftAttachment('s', 'agent-1', attachment('one'));
    await sessions.addDraftAttachment('s', 'agent-1', attachment('two'));
    await sessions.addDraftAttachment('s', 'agent-2', attachment('three'));

    const reopened = new SessionStore(storage);
    const session = await reopened.get('s');
    assert.deepEqual(session?.draftAttachments?.['agent-1'], [
      attachment('one'),
      attachment('two'),
    ]);
    assert.deepEqual(session?.draftAttachments?.['agent-2'], [attachment('three')]);

    await reopened.removeDraftAttachment('s', 'agent-1', 'one');
    assert.deepEqual((await reopened.get('s'))?.draftAttachments?.['agent-1'], [attachment('two')]);

    await reopened.clearDraftAttachments('s', 'agent-1');
    const cleared = await reopened.get('s');
    assert.equal(cleared?.draftAttachments?.['agent-1'], undefined);
    assert.deepEqual(cleared?.draftAttachments?.['agent-2'], [attachment('three')]);
  });
});

test('collectReferencedAttachmentIds covers tasks, previousAttempts, history and drafts, and nothing else', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    await sessions.enqueue('s', {
      id: 'queued-task',
      agentId: 'a',
      description: 'x',
      attachments: [attachment('queued')],
      status: 'queued',
      startedAt: 'same timestamp',
      partialResult: '',
    });
    await sessions.saveTask('s', {
      id: 'retried-task',
      agentId: 'a',
      description: 'y',
      status: 'failed',
      startedAt: 'same timestamp',
      partialResult: '',
      previousAttempts: [
        {
          status: 'failed',
          partialResult: '',
          startedAt: 'same timestamp',
          attachments: [attachment('previous-attempt')],
        },
      ],
    });
    await sessions.appendHistory('s', {
      agentId: 'a',
      role: 'user',
      content: 'z',
      timestamp: 'same timestamp',
      attachments: [attachment('history')],
    });
    await sessions.addDraftAttachment('s', 'a', attachment('draft'));

    const session = await sessions.get('s');
    const referenced = collectReferencedAttachmentIds(session!);
    assert.deepEqual(
      [...referenced].sort(),
      ['draft', 'history', 'previous-attempt', 'queued'].sort(),
    );
    assert.equal(referenced.has('never-referenced'), false);
  });
});

test('queued steering refuses attachments without consuming the prompt', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    const task = {
      id: 'active',
      agentId: 'a',
      description: 'prompt',
      startedAt: 'time',
      partialResult: '',
    };
    await sessions.saveTask('s', { ...task, status: 'running' });
    await sessions.enqueue('s', {
      ...task,
      id: 'queued',
      status: 'queued',
      attachments: [attachment('one')],
    });
    await assert.rejects(
      () => sessions.reserveQueuedSteering('s', 'a', 'queued', 'active', 'turn'),
      /attachment/i,
    );
    assert.equal((await sessions.getTask('s', 'queued'))?.steering, undefined);
  });
});

test('review and return prompts cannot be steered into an unrelated active turn', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('s');
    const task = { agentId: 'a', description: 'review', startedAt: 'time', partialResult: '' };
    await sessions.saveTask('s', { ...task, id: 'active', status: 'running' });
    for (const item of [
      { id: 'review', reviewFor: { agentId: 'b', accountId: 'two', threadRef: 'thread' } },
      { id: 'return', returnThreadRef: 'thread' },
    ]) {
      await sessions.enqueue('s', { ...task, ...item, status: 'queued' });
      await assert.rejects(
        sessions.reserveQueuedSteering('s', 'a', item.id, 'active', 'turn'),
        /separate turn/,
      );
      const saved = await sessions.getTask('s', item.id);
      assert.equal(saved?.status, 'queued');
      assert.equal(saved?.steering, undefined);
    }
  });
});
