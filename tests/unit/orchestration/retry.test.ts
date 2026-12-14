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

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
  await sessions.create('session-1');
  await sessions.setWorkspacePath('session-1', dir);
  return { dir, agents, sessions };
}

test('T059 checkpoint: threadRef and workspacePath are snapshotted onto the task', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const session = await sessions.get('session-1');
    const task = session?.tasks?.[0];
    assert.equal(task?.workspacePath, dir);
    assert.ok(task?.threadRef);
    assert.equal(task?.status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T059: retry is rejected for a task that is not failed/interrupted/timedOut', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
      /* drain */
    }
    const session = await sessions.get('session-1');
    const task = session?.tasks?.[0];
    assert.equal(task?.status, 'completed');

    await assert.rejects(async () => {
      for await (const _e of orchestration.retry('session-1', task!.id)) {
        /* should throw before yielding */
      }
    }, /not retryable/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T059: an explicit retry resubmits a failed task and preserves the prior attempt in previousAttempts', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let shouldFail = true;
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      if (shouldFail) throw new Error('Simulated connection failure');
      return baseSubmit(ref, prompt, options);
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi', dir)) {
        /* drain */
      }
    }, /Simulated connection failure/);

    let session = await sessions.get('session-1');
    const originalTask = session?.tasks?.[0];
    assert.equal(originalTask?.status, 'failed');
    assert.equal(originalTask?.error, 'Simulated connection failure');
    const originalTaskId = originalTask!.id;

    shouldFail = false;
    const events = [];
    for await (const event of orchestration.retry('session-1', originalTaskId)) {
      events.push(event);
    }
    assert.ok(events.length > 0);

    session = await sessions.get('session-1');
    const retried = session?.tasks?.find((t) => t.id === originalTaskId);
    assert.equal(retried?.status, 'completed');
    // Same logical task id: retry, not a new unrelated task.
    assert.equal(session?.tasks?.length, 1);
    assert.equal(retried?.previousAttempts?.length, 1);
    assert.equal(retried?.previousAttempts?.[0].status, 'failed');
    assert.equal(retried?.previousAttempts?.[0].error, 'Simulated connection failure');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T059: retry of a delegated task re-validates authorization against current state and is denied if delegation is now disabled', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    const adapter = createFakeCodexAdapter();
    let shouldFail = true;
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      if (shouldFail) throw new Error('Simulated connection failure');
      return baseSubmit(ref, prompt, options);
    };
    let delegationEnabled = true;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      { delegationEnabled: () => delegationEnabled },
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'cox', 'reviewer', 'Review it')) {
        /* drain */
      }
    }, /Simulated connection failure/);

    const session = await sessions.get('session-1');
    const task = session?.tasks?.find((t) => t.agentId === 'agent-2');
    assert.equal(task?.status, 'failed');
    assert.equal(task?.delegatedBy, 'agent-1');

    delegationEnabled = false;
    shouldFail = false;
    await assert.rejects(async () => {
      for await (const _e of orchestration.retry('session-1', task!.id)) {
        /* should throw before yielding */
      }
    }, /delegation is disabled/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T059: retry of a delegated task clamps to the more restrictive of the original ceiling and the current configuration', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.update({
      id: 'agent-1',
      alias: 'cox',
      accountId: 'acc-1',
      provider: 'codex',
      permissionMode: 'readOnly',
      approvalPolicy: 'untrusted',
    });
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    const adapter = createFakeCodexAdapter();
    let shouldFail = true;
    const baseSubmit = adapter.submitPrompt;
    const seenApprovalPolicies: Array<string | undefined> = [];
    adapter.submitPrompt = async (ref, prompt, options) => {
      seenApprovalPolicies.push(options?.approvalPolicy);
      if (shouldFail) throw new Error('Simulated connection failure');
      return baseSubmit(ref, prompt, options);
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'cox', 'reviewer', 'Review it')) {
        /* drain */
      }
    }, /Simulated connection failure/);
    const session = await sessions.get('session-1');
    const task = session?.tasks?.find((t) => t.agentId === 'agent-2');
    assert.equal(task?.permissionCeiling?.approvalPolicy, 'untrusted');

    // Loosen the receiving agent's own config after the fact: the retry must
    // still honor the ORIGINAL ceiling (cox's untrusted), not the new config.
    await agents.update({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
      approvalPolicy: 'never',
    });
    shouldFail = false;
    for await (const _e of orchestration.retry('session-1', task!.id)) {
      /* drain */
    }
    assert.equal(seenApprovalPolicies[1], 'untrusted');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T059: cancelling one agent's task in a session does not cancel an unrelated agent's task in the same session", async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.create({ id: 'agent-2', alias: 'other', accountId: 'acc-1', provider: 'codex' });
    const adapter = createFakeCodexAdapter();
    let coxStarted!: () => void;
    let otherStarted!: () => void;
    let releaseOther!: () => void;
    const coxReady = new Promise<void>((resolve) => {
      coxStarted = resolve;
    });
    const otherReady = new Promise<void>((resolve) => {
      otherStarted = resolve;
    });
    const otherHeld = new Promise<void>((resolve) => {
      releaseOther = resolve;
    });
    adapter.streamResponse = async function* (threadRef) {
      if (threadRef === 'other-thread') {
        otherStarted();
        await otherHeld;
        yield { type: 'done' };
        return;
      }
      coxStarted();
      await new Promise(() => {
        /* cox hangs until cancelled */
      });
    };
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, prompt, options) => {
      if (prompt === 'other task') return { threadRef: 'other-thread' };
      return baseSubmit(ref, prompt, options);
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    const coxRunning = (async () => {
      for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'cox task')) {
        /* drain */
      }
    })();
    const otherRunning = (async () => {
      for await (const _e of orchestration.handlePrompt('session-1', 'other', 'other task')) {
        /* drain */
      }
    })();
    await coxReady;
    await otherReady;
    await orchestration.cancel('session-1', 'cox');
    await assert.rejects(coxRunning, /cancelled/);
    assert.equal(orchestration.isAliasActive('session-1', 'other'), true);
    releaseOther();
    await otherRunning;

    const session = await sessions.get('session-1');
    const coxTask = session?.tasks?.find((t) => t.agentId === 'agent-1');
    const otherTask = session?.tasks?.find((t) => t.agentId === 'agent-2');
    assert.equal(coxTask?.status, 'cancelled');
    assert.equal(otherTask?.status, 'completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
