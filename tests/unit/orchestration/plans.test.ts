import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from './fakes/fakeCodexAdapter.ts';

async function setup(reviewerOverrides: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-plan-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'architect', accountId: 'acc-1', provider: 'codex' });
  await agents.create({
    id: 'agent-2',
    alias: 'coder',
    accountId: 'acc-1',
    provider: 'codex',
    ...reviewerOverrides,
  });
  await sessions.create('session-1');
  return { dir, accounts, agents, sessions };
}

function orchestrationFor(
  agents: AgentStore,
  sessions: SessionStore,
  hooks: { delegationEnabled?: () => boolean } = {},
): Orchestration {
  const adapter = createFakeCodexAdapter();
  return new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
    async () => false,
    hooks,
  );
}

const basicTasks = [
  { id: 't1', description: 'Implement the feature', acceptanceCriteria: 'Tests pass' },
];

test('proposePlan resolves a suggested assignee alias to an immutable agent id, never the alias itself', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    assert.equal(plan.status, 'pending');
    assert.equal(plan.revision, 1);
    assert.equal(plan.proposedByAgentId, 'agent-1');
    assert.equal(plan.tasks[0].suggestedAssigneeAgentId, 'agent-2');
    assert.equal(plan.tasks[0].suggestedAssigneeAlias, 'coder');
    // Renaming the agent's alias must not retroactively change what was persisted.
    await agents.update({
      id: 'agent-2',
      alias: 'renamed-coder',
      accountId: 'acc-1',
      provider: 'codex',
    });
    const stored = await sessions.getPlan('session-1', plan.id);
    assert.equal(stored?.tasks[0].suggestedAssigneeAgentId, 'agent-2');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('proposePlan rejects an unknown assignee alias rather than inventing an assignment', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    await assert.rejects(
      () =>
        orchestration.proposePlan('session-1', 'architect', 'Ship it', [
          { ...basicTasks[0], suggestedAssigneeAlias: 'ghost' },
        ]),
      /Unknown agent alias/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('proposePlan validates plan structure: duplicate ids, empty fields, self-dependency, unknown dependency, cycles', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const propose = (tasks: Parameters<typeof orchestration.proposePlan>[3]) =>
      orchestration.proposePlan('session-1', 'architect', 'Ship it', tasks);

    await assert.rejects(
      () =>
        propose([
          { id: 't1', description: 'a', acceptanceCriteria: 'x' },
          { id: 't1', description: 'b', acceptanceCriteria: 'y' },
        ]),
      /Duplicate plan task id/,
    );
    await assert.rejects(
      () => propose([{ id: 't1', description: '', acceptanceCriteria: 'x' }]),
      /requires a non-empty description/,
    );
    await assert.rejects(
      () => propose([{ id: 't1', description: 'a', acceptanceCriteria: 'x', dependsOn: ['t1'] }]),
      /cannot depend on itself/,
    );
    await assert.rejects(
      () =>
        propose([{ id: 't1', description: 'a', acceptanceCriteria: 'x', dependsOn: ['missing'] }]),
      /depends on unknown task/,
    );
    await assert.rejects(
      () =>
        propose([
          { id: 't1', description: 'a', acceptanceCriteria: 'x', dependsOn: ['t2'] },
          { id: 't2', description: 'b', acceptanceCriteria: 'y', dependsOn: ['t1'] },
        ]),
      /dependency cycle/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plan proposal, editing and approval are blocked when delegation is disabled, but rejection is always allowed', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const disabled = orchestrationFor(agents, sessions, { delegationEnabled: () => false });
    await assert.rejects(
      () => disabled.proposePlan('session-1', 'architect', 'Ship it', basicTasks),
      /delegation is disabled/,
    );

    const enabled = orchestrationFor(agents, sessions);
    const plan = await enabled.proposePlan('session-1', 'architect', 'Ship it', basicTasks);

    await assert.rejects(
      () => disabled.updatePlanTasks('session-1', plan.id, plan.revision, undefined, basicTasks),
      /delegation is disabled/,
    );
    await assert.rejects(
      () => disabled.decidePlan('session-1', plan.id, plan.revision, 'approved'),
      /delegation is disabled/,
    );
    // Rejection must remain available even when delegation is disabled, so a stale
    // pending plan is never stuck.
    await disabled.decidePlan('session-1', plan.id, plan.revision, 'rejected');
    assert.equal((await sessions.getPlan('session-1', plan.id))?.status, 'rejected');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('decidePlan revalidates assignments before approving and blocks on a removed assignee agent', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await agents.remove('agent-2');

    await assert.rejects(
      () => orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved'),
      /no longer a configured agent/,
    );
    // The failed approval must not have mutated the plan.
    assert.equal((await sessions.getPlan('session-1', plan.id))?.status, 'pending');
    // Rejection does not revalidate assignments and must still succeed.
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'rejected');
    assert.equal((await sessions.getPlan('session-1', plan.id))?.status, 'rejected');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('approving a plan never creates a task, starts a turn, or marks the agent active', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');

    const session = await sessions.get('session-1');
    assert.equal((session?.tasks ?? []).length, 0);
    assert.equal(orchestration.isActive('session-1', 'agent-2'), false);
    assert.equal((await sessions.getPlan('session-1', plan.id))?.status, 'approved');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('previewPlan accurately distinguishes unassigned, self, unknown, and authorization-pending assignees', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { id: 't1', description: 'Implement', acceptanceCriteria: 'x' },
      {
        id: 't2',
        description: 'Self task',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'architect',
      },
      { id: 't3', description: 'Review', acceptanceCriteria: 'x', suggestedAssigneeAlias: 'coder' },
    ]);

    const preview = await orchestration.previewPlan('session-1', plan.id);
    assert.ok(!('error' in preview));
    if ('error' in preview) return;
    assert.equal(preview.assignees['t1'].status, 'unassigned');
    assert.equal(preview.assignees['t2'].status, 'self');
    // No matching grant exists yet; the receiving agent's policy is unset ("ask").
    assert.equal(preview.assignees['t3'].status, 'requiresAuthorization');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('previewPlan reports an assignee whose agent was removed after proposal as unknownAgent', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await agents.remove('agent-2');
    const preview = await orchestration.previewPlan('session-1', plan.id);
    assert.ok(!('error' in preview));
    if ('error' in preview) return;
    assert.equal(preview.assignees['t1'].status, 'unknownAgent');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('previewPlan reports a receiving agent that denies delegation as unavailable', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'deny' });
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    const preview = await orchestration.previewPlan('session-1', plan.id);
    assert.ok(!('error' in preview));
    if ('error' in preview) return;
    assert.equal(preview.assignees['t1'].status, 'unavailable');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('updatePlanTasks rejects a stale revision and re-validates edited structure', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', basicTasks);

    await assert.rejects(
      () =>
        orchestration.updatePlanTasks(
          'session-1',
          plan.id,
          plan.revision + 1,
          undefined,
          basicTasks,
        ),
      /changed since you loaded it/,
    );
    await assert.rejects(
      () =>
        orchestration.updatePlanTasks('session-1', plan.id, plan.revision, undefined, [
          { ...basicTasks[0], suggestedAssigneeAlias: 'ghost' },
        ]),
      /Unknown agent alias/,
    );
    await orchestration.updatePlanTasks('session-1', plan.id, plan.revision, 'Ship it, revised', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    const updated = await sessions.getPlan('session-1', plan.id);
    assert.equal(updated?.objective, 'Ship it, revised');
    assert.equal(updated?.tasks[0].suggestedAssigneeAgentId, 'agent-2');
    assert.equal(updated?.revision, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a cancelled plan can never be approved or rejected again through Orchestration.decidePlan', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = orchestrationFor(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', basicTasks);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');
    const approved = await sessions.getPlan('session-1', plan.id);
    await sessions.cancelPlan('session-1', plan.id, approved!.revision, 'Objective changed');

    await assert.rejects(
      () => orchestration.decidePlan('session-1', plan.id, approved!.revision + 1, 'approved'),
      /Plan already decided/,
    );
    await assert.rejects(
      () => orchestration.decidePlan('session-1', plan.id, approved!.revision + 1, 'rejected'),
      /Plan already decided/,
    );
    const cancelled = await sessions.getPlan('session-1', plan.id);
    assert.equal(cancelled?.status, 'cancelled');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function orchestrationWithAdapter(
  agents: AgentStore,
  sessions: SessionStore,
  hooks: { delegationEnabled?: () => boolean } = {},
) {
  const adapter = createFakeCodexAdapter();
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
    async () => true,
    hooks,
  );
  return { orchestration, adapter };
}

test('execution runs tasks in dependency order, including the objective and prerequisite results in each prompt', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship the feature', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
      {
        id: 't2',
        description: 'Review',
        acceptanceCriteria: 'y',
        suggestedAssigneeAlias: 'coder',
        dependsOn: ['t1'],
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');

    for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
      // drain
    }

    const finished = await sessions.getPlan('session-1', plan.id);
    assert.equal(finished?.execution?.status, 'completed');
    assert.equal(finished?.execution?.taskRuns['t1'].status, 'completed');
    assert.equal(finished?.execution?.taskRuns['t2'].status, 'completed');
    assert.equal(adapter.calls.length, 2);
    assert.match(adapter.calls[0].prompt, /Objective: Ship the feature/);
    assert.match(adapter.calls[0].prompt, /Task: Implement/);
    assert.match(adapter.calls[1].prompt, /Prerequisite "t1" result:/);
    assert.match(adapter.calls[1].prompt, /Hello from fake Codex/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a task assigned to the plan proposer runs as a direct turn and never touches an unrelated queued prompt', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration } = orchestrationWithAdapter(agents, sessions);
    const unrelated = await orchestration.enqueue(
      'session-1',
      'agent-1',
      'unrelated manual prompt',
    );
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Do it myself',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'architect',
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');

    for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
      // drain
    }

    const finished = await sessions.getPlan('session-1', plan.id);
    assert.equal(finished?.execution?.status, 'completed');
    const session = await sessions.get('session-1');
    const dispatched = session?.tasks?.find(
      (t) => t.id === finished?.execution?.taskRuns['t1'].sessionTaskId,
    );
    assert.equal(dispatched?.delegatedBy, undefined);
    assert.equal(dispatched?.recipientAccountId, 'acc-1');
    assert.equal(dispatched?.queueOrder, undefined);
    const unrelatedStored = await sessions.getTask('session-1', unrelated.id);
    assert.equal(unrelatedStored?.status, 'queued');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the first task failure stops the whole run; resume retries only that task and preserves the attempt', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    let callCount = 0;
    const baseStream = adapter.streamResponse.bind(adapter);
    adapter.streamResponse = async function* (threadRef) {
      callCount += 1;
      if (callCount === 1) {
        yield { type: 'error', message: 'boom' };
        return;
      }
      yield* baseStream(threadRef);
    };
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
      {
        id: 't2',
        description: 'Review',
        acceptanceCriteria: 'y',
        suggestedAssigneeAlias: 'coder',
        dependsOn: ['t1'],
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');

    await assert.rejects(async () => {
      for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
        // drain
      }
    }, /boom/);

    const afterFailure = await sessions.getPlan('session-1', plan.id);
    assert.equal(afterFailure?.execution?.status, 'failed');
    assert.equal(afterFailure?.execution?.taskRuns['t1'].status, 'failed');
    assert.equal(afterFailure?.execution?.taskRuns['t2'].status, 'pending');

    for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
      // drain
    }
    const finished = await sessions.getPlan('session-1', plan.id);
    assert.equal(finished?.execution?.status, 'completed');
    assert.equal(finished?.execution?.taskRuns['t1'].status, 'completed');
    assert.equal(finished?.execution?.taskRuns['t1'].previousAttempts?.length, 1);
    assert.equal(finished?.execution?.taskRuns['t1'].previousAttempts?.[0].status, 'failed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('starting execution refuses when a task has no assignee, naming it', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration } = orchestrationWithAdapter(agents, sessions);
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      { id: 't1', description: 'Implement', acceptanceCriteria: 'x' },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');
    await assert.rejects(async () => {
      for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
        // drain
      }
    }, /Task "t1" has no assignee/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a plan cannot be executed twice concurrently', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'working' };
      await pending;
      yield { type: 'done' };
    };
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');
    const first = orchestration.startPlanExecution('session-1', plan.id);
    try {
      await first.next();
      await assert.rejects(async () => {
        for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
          // drain
        }
      }, /already executing/);
    } finally {
      release();
      for await (const _event of first) {
        // drain
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('pause takes effect only after the in-flight task finishes, never mid-task, and resume continues', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'working' };
      await pending;
      yield { type: 'done' };
    };
    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
      {
        id: 't2',
        description: 'Review',
        acceptanceCriteria: 'y',
        suggestedAssigneeAlias: 'coder',
        dependsOn: ['t1'],
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');
    const run = orchestration.startPlanExecution('session-1', plan.id);
    await run.next();

    await orchestration.pausePlanExecution('session-1', plan.id);
    const mid = await sessions.getPlan('session-1', plan.id);
    assert.equal(mid?.execution?.status, 'pausing');
    assert.equal(mid?.execution?.taskRuns['t1'].status, 'running');

    release();
    for await (const _event of run) {
      // drain to the paused stop
    }

    const paused = await sessions.getPlan('session-1', plan.id);
    assert.equal(paused?.execution?.status, 'paused');
    assert.equal(paused?.execution?.taskRuns['t1'].status, 'completed');
    assert.equal(paused?.execution?.taskRuns['t2'].status, 'pending');

    for await (const _event of orchestration.startPlanExecution('session-1', plan.id)) {
      // drain
    }
    const finished = await sessions.getPlan('session-1', plan.id);
    assert.equal(finished?.execution?.status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancelling execution stops only the exact owned task, leaving an unrelated active agent untouched', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.create({
      id: 'agent-3',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
    });
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'working' };
      await pending;
      yield { type: 'done' };
    };
    const unrelatedRun = orchestration.handlePrompt('session-1', 'reviewer', 'unrelated work');
    await unrelatedRun.next();

    const plan = await orchestration.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
    ]);
    await orchestration.decidePlan('session-1', plan.id, plan.revision, 'approved');
    const run = orchestration.startPlanExecution('session-1', plan.id);
    await run.next();

    await orchestration.cancelPlanExecution('session-1', plan.id);
    await assert.rejects(async () => {
      for await (const _event of run) {
        // drain
      }
    });

    const cancelled = await sessions.getPlan('session-1', plan.id);
    assert.equal(cancelled?.execution?.status, 'cancelled');
    assert.equal(cancelled?.execution?.taskRuns['t1'].status, 'cancelled');
    assert.ok(orchestration.isAliasActive('session-1', 'reviewer'));

    release();
    for await (const _event of unrelatedRun) {
      // drain
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel during provider availability check prevents dispatch', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let planId: string;
    const o = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      {},
      async () => {
        await o.cancelPlanExecution('session-1', planId);
        return { available: true };
      },
    );
    const plan = await o.proposePlan('session-1', 'architect', 'Ship it', [
      {
        id: 't1',
        description: 'Implement',
        acceptanceCriteria: 'x',
        suggestedAssigneeAlias: 'coder',
      },
    ]);
    planId = plan.id;
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    try {
      for await (const event of o.startPlanExecution('session-1', plan.id)) void event;
    } catch (error) {
      assert.match(String(error), /cancel/i);
    }
    assert.equal((await sessions.getPlan('session-1', plan.id))?.execution?.status, 'cancelled');
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a queued prompt cannot follow an agent to a different account', async () => {
  const { dir, agents, sessions, accounts } = await setup();
  try {
    const { orchestration, adapter } = orchestrationWithAdapter(agents, sessions);
    const queued = await orchestration.enqueue('session-1', 'agent-1', 'private draft');
    await accounts.create({ id: 'new', label: 'New', provider: 'codex', credentialHandle: {} });
    await agents.update({ ...(await agents.get('agent-1'))!, accountId: 'new' });
    await assert.rejects(
      orchestration.drainQueue('session-1', 'agent-1').next(),
      /account changed/,
    );
    assert.equal(adapter.calls.length, 0);
    assert.equal((await sessions.getTask('session-1', queued.id))?.status, 'failed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('queued steering cannot send a prompt to a reassigned account', async () => {
  const { dir, agents, sessions, accounts } = await setup();
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    adapter.capabilities.steer = true;
    adapter.activeTurnId = () => 'turn';
    let sends = 0;
    adapter.steer = async () => {
      sends++;
      return { accepted: true };
    };
    const queued = await o.enqueue('session-1', 'agent-1', 'private');
    await accounts.create({ id: 'new', label: 'New', provider: 'codex', credentialHandle: {} });
    await agents.update({ ...(await agents.get('agent-1'))!, accountId: 'new' });
    const next = await o.enqueue('session-1', 'agent-1', 'new account prompt');
    const running = o.drainQueue('session-1', 'agent-1', () => true, next.id);
    await running.next();
    try {
      await assert.rejects(
        o.steerQueued('session-1', 'agent-1', queued.id, next.id, 'turn'),
        /account changed/,
      );
      assert.equal(sends, 0);
      assert.equal((await sessions.getTask('session-1', queued.id))?.steering, undefined);
    } finally {
      await running.return(undefined);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an approved plan cannot follow its reviewer to another account', async () => {
  const { dir, agents, sessions, accounts } = await setup();
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    const plan = await o.proposePlan('session-1', 'architect', 'Private review', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    await accounts.create({ id: 'new', label: 'New', provider: 'codex', credentialHandle: {} });
    await agents.update({ ...(await agents.get('agent-2'))!, accountId: 'new' });
    await assert.rejects(o.startPlanExecution('session-1', plan.id).next(), /account changed/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('truncated provider output cannot advance dependent tasks or cross accounts on retry', async () => {
  const { dir, agents, sessions, accounts } = await setup();
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'partial' };
    };
    const plan = await o.proposePlan('session-1', 'architect', 'Review', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
      { ...basicTasks[0], id: 't2', dependsOn: ['t1'], suggestedAssigneeAlias: 'architect' },
    ]);
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    await assert.rejects(async () => {
      for await (const event of o.startPlanExecution('session-1', plan.id)) void event;
    }, /completion/);
    const runs = (await sessions.getPlan('session-1', plan.id))!.execution!.taskRuns;
    assert.equal(runs.t2.status, 'pending');
    assert.equal(runs.t1.status, 'failed');
    await accounts.create({ id: 'new', label: 'New', provider: 'codex', credentialHandle: {} });
    await agents.update({ ...(await agents.get('agent-2'))!, accountId: 'new' });
    await assert.rejects(o.retry('session-1', runs.t1.sessionTaskId!).next(), /account changed/);
    assert.equal(adapter.calls.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('repeated retries store one flat attempt per failure', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    adapter.streamResponse = async function* () {
      yield { type: 'error', message: 'boom' };
    };
    const plan = await o.proposePlan('session-1', 'architect', 'Review', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    for (let i = 0; i < 3; i++)
      await assert.rejects(async () => {
        for await (const event of o.startPlanExecution('session-1', plan.id)) void event;
      }, /boom/);
    const attempts = (await sessions.getPlan('session-1', plan.id))!.execution!.taskRuns.t1
      .previousAttempts!;
    assert.equal(attempts.length, 2);
    assert.ok(attempts.every((a) => !('previousAttempts' in a)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a rejected plan handoff remains delegated when retried', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'deny' });
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    const plan = await o.proposePlan('session-1', 'architect', 'Review', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'coder' },
    ]);
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    await assert.rejects(o.startPlanExecution('session-1', plan.id).next(), /not permitted/);
    const run = (await sessions.getPlan('session-1', plan.id))!.execution!.taskRuns.t1;
    await assert.rejects(o.retry('session-1', run.sessionTaskId!).next(), /Retry denied/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a queued return stays on the original thread across restart and retry', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await sessions.setThreadRef('session-1', 'agent-1', 'original');
    await sessions.enqueue('session-1', {
      id: 'return',
      agentId: 'agent-1',
      recipientAccountId: 'acc-1',
      returnThreadRef: 'original',
      description: 'Reconsider',
      partialResult: '',
      startedAt: 'time',
      status: 'queued',
    });
    const reopened = new SessionStore(new FileStorage(dir));
    await reopened.recoverInterruptedTasks();
    await reopened.setThreadRef('session-1', 'agent-1', 'replacement');
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, reopened);
    await assert.rejects(
      o.drainQueue('session-1', 'agent-1', () => true, 'return').next(),
      /original thread/i,
    );
    assert.equal(adapter.calls.length, 0);
    assert.equal((await reopened.getTask('session-1', 'return'))?.status, 'failed');
    await reopened.setThreadRef('session-1', 'agent-1', 'original');
    await reopened.setQueuePaused('session-1', 'agent-1', false);
    for await (const event of o.retry('session-1', 'return')) void event;
    assert.equal(adapter.calls.length, 1);
    assert.equal(adapter.calls[0].threadRef, 'original');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancelling one plan step requires a named retry and preserves completed prerequisites', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const { orchestration: o, adapter } = orchestrationWithAdapter(agents, sessions);
    const stream = adapter.streamResponse.bind(adapter);
    adapter.streamResponse = async function* (thread) {
      if (adapter.calls.length === 2) {
        yield { type: 'error', message: 'Step stopped', cancelled: true };
        return;
      }
      yield* stream(thread);
    };
    const plan = await o.proposePlan('session-1', 'architect', 'Review', [
      { ...basicTasks[0], suggestedAssigneeAlias: 'architect' },
      { ...basicTasks[0], id: 't2', dependsOn: ['t1'], suggestedAssigneeAlias: 'coder' },
    ]);
    await o.decidePlan('session-1', plan.id, plan.revision, 'approved');
    const run = async (retry?: string) => {
      for await (const event of o.startPlanExecution('session-1', plan.id, retry)) void event;
    };
    await assert.rejects(run(), /Step stopped/);
    await assert.rejects(run(), /explicit retry confirmation/);
    await assert.rejects(run('t1'), /explicit retry confirmation/);
    assert.equal(adapter.calls.length, 2);
    await run('t2');
    const execution = (await sessions.getPlan('session-1', plan.id))!.execution!;
    assert.equal(execution.status, 'completed');
    assert.equal(execution.taskRuns.t2.previousAttempts?.[0].status, 'cancelled');
    assert.equal(adapter.calls.length, 3);
    assert.match(adapter.calls[2].prompt, /Prerequisite "t1" result/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
