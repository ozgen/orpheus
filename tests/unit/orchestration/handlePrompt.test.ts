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
  return { dir, agents, sessions };
}

async function setupTwoAgentsOneAccount() {
  const base = await setup();
  await base.agents.create({
    id: 'agent-2',
    alias: 'reviewer',
    accountId: 'acc-1',
    provider: 'codex',
  });
  return base;
}

test('handlePrompt streams deltas and appends history', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    const events = [];
    for await (const event of orchestration.handlePrompt('session-1', 'cox', 'hi there')) {
      events.push(event);
    }

    assert.deepEqual(
      events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text),
      ['Hello ', 'from fake Codex'],
    );

    const session = await sessions.get('session-1');
    assert.equal(session?.history.length, 2);
    assert.equal(session?.history[0].role, 'user');
    assert.equal(session?.history[1].role, 'assistant');
    assert.equal(session?.history[1].content, 'Hello from fake Codex');
    assert.ok(session?.providerThreadRefs['agent-1']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel calls the adapter when the capability is supported', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'hi there')) {
      // drain so a thread ref is recorded
    }

    await assert.doesNotReject(() => orchestration.cancel('session-1', 'cox'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('two agents on the same account get independent provider threads within one session', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'hi from cox')) {
      // drain
    }
    for await (const _e of orchestration.handlePrompt(
      'session-1',
      'reviewer',
      'hi from reviewer',
    )) {
      // drain
    }

    const session = await sessions.get('session-1');
    const coxThread = session?.providerThreadRefs['agent-1'];
    const reviewerThread = session?.providerThreadRefs['agent-2'];
    assert.ok(coxThread);
    assert.ok(reviewerThread);
    assert.notEqual(coxThread, reviewerThread);

    const coxHistory = session?.history.filter((h) => h.agentId === 'agent-1') ?? [];
    const reviewerHistory = session?.history.filter((h) => h.agentId === 'agent-2') ?? [];
    assert.equal(coxHistory.length, 2);
    assert.equal(reviewerHistory.length, 2);
    assert.equal(coxHistory[0].content, 'hi from cox');
    assert.equal(reviewerHistory[0].content, 'hi from reviewer');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('switching agents does not overwrite or reuse another agent’s thread', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'turn 1')) {
      // drain
    }
    const afterFirst = await sessions.get('session-1');
    const coxThreadAfterFirst = afterFirst?.providerThreadRefs['agent-1'];

    for await (const _e of orchestration.handlePrompt('session-1', 'reviewer', 'turn 2')) {
      // drain
    }
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'turn 3')) {
      // drain
    }

    const afterThird = await sessions.get('session-1');
    assert.equal(afterThird?.providerThreadRefs['agent-1'], coxThreadAfterFirst);
    assert.equal(afterThird?.history.filter((h) => h.agentId === 'agent-1').length, 4);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('team-awareness instructions are sent only on a brand-new thread, not on a resumed one', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async (excludingId) =>
        excludingId === 'agent-1' ? [{ alias: 'reviewer', role: 'Reviews code' }] : [],
    );

    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'first turn')) {
      // drain — new thread, should carry the introduction
    }
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'second turn')) {
      // drain — existing thread, should NOT repeat the introduction
    }

    assert.equal(adapter.calls.length, 2);
    assert.match(adapter.calls[0].options?.instructions ?? '', /@reviewer/);
    assert.match(adapter.calls[0].options?.instructions ?? '', /Other agents configured/);
    assert.equal(adapter.calls[1].options?.instructions, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel throws when the adapter does not declare the capability', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter({ cancellable: false });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'hi there')) {
      // drain
    }

    await assert.rejects(
      () => orchestration.cancel('session-1', 'cox'),
      /does not support cancellation/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('user message is durable before preparation/connection failure and appears once', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => {
        throw new Error('Must not execute');
      },
      async () => [],
      undefined,
      {
        prepare: async () => {
          const persisted = await new SessionStore(new FileStorage(dir)).get('session-1');
          assert.equal(persisted?.history.length, 1);
          assert.equal(persisted?.history[0].content, 'Keep this message');
          throw new Error('Connection failed');
        },
      },
    );
    await assert.rejects(async () => {
      for await (const _event of orchestration.handlePrompt(
        'session-1',
        'cox',
        'Keep this message',
      )) {
        /* drain */
      }
    }, /Connection failed/);
    const session = await sessions.get('session-1');
    assert.equal(session?.history.length, 1);
    assert.equal(session?.tasks?.[0].status, 'failed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel during connection preparation persists a cancelled task without executing the provider', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    let prepared!: () => void;
    const ready = new Promise<void>((resolve) => {
      prepared = resolve;
    });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => {
        throw new Error('Must not execute');
      },
      async () => [],
      undefined,
      {
        prepare: async () => {
          prepared();
          await new Promise(() => {});
        },
      },
    );
    const turn = orchestration.handlePrompt('session-1', 'cox', 'Cancel before inference');
    const pending = turn.next();
    await ready;
    await orchestration.cancel('session-1', 'cox');
    await assert.rejects(pending, /cancelled/);
    const session = await sessions.get('session-1');
    assert.equal(session?.history.length, 1);
    assert.equal(session?.tasks?.[0].status, 'cancelled');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('configured execution timeout preserves partial text and marks the task timedOut', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'Partial answer' };
      await new Promise(() => {});
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      undefined,
      { timeoutSeconds: () => 0.02 },
    );
    await assert.rejects(async () => {
      for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'Slow task')) {
        /* drain */
      }
    }, /execution timeout/);
    const session = await sessions.get('session-1');
    assert.equal(session?.tasks?.[0].status, 'timedOut');
    assert.equal(session?.tasks?.[0].partialResult, 'Partial answer');
    assert.equal(session?.history[1].content, 'Partial answer');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('existing threads receive current identity and clear a removed team roster', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    let teammates = [{ alias: 'reviewer' }];
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => teammates,
    );
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'first')) {
      /* drain */
    }
    teammates = [];
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'second')) {
      /* drain */
    }
    assert.match(adapter.calls[1].options?.teammatesContext ?? '', /You are "cox"/);
    assert.match(
      adapter.calls[1].options?.teammatesContext ?? '',
      /No authorized Orpheus teammates/,
    );
    assert.doesNotMatch(adapter.calls[1].options?.teammatesContext ?? '', /@reviewer/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('separate native message segments retain paragraph boundaries and execution history after restart', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    adapter.streamResponse = async function* () {
      yield { type: 'delta', itemId: 'one', text: 'First' };
      yield { type: 'delta', itemId: 'one', text: ' paragraph.' };
      yield {
        type: 'activity',
        activity: {
          type: 'activity',
          id: 'command',
          kind: 'commandExecution',
          title: 'Command',
          command: 'npm test',
          cwd: '/repo',
          status: 'completed',
          durationMs: 100,
        },
      };
      yield { type: 'delta', itemId: 'two', text: 'Second paragraph.' };
      yield { type: 'message', itemId: 'two', text: 'Second paragraph.' };
      yield { type: 'done' };
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'Check')) {
      /* drain */
    }
    const restored = await new SessionStore(new FileStorage(dir)).get('session-1');
    assert.equal(restored?.history[1].content, 'First paragraph.\n\nSecond paragraph.');
    assert.deepEqual(
      restored?.history[1].responseParts?.map((part) => part.id),
      ['one', 'command', 'two'],
    );
    assert.equal(restored?.tasks?.[0].responseParts?.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('each agent receives only its own session permission override, including after reload', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  try {
    await sessions.setAgentPermissions('session-1', 'agent-1', {
      permissionMode: 'workspaceWrite',
      approvalPolicy: 'never',
    });
    await sessions.setAgentPermissions('session-1', 'agent-2', {
      permissionMode: 'readOnly',
      approvalPolicy: 'untrusted',
    });
    const adapter = createFakeCodexAdapter();
    const restarted = new SessionStore(new FileStorage(dir));
    const orchestration = new Orchestration(
      agents,
      restarted,
      () => adapter,
      async () => [],
    );
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'first', '/repo')) {
      /* drain */
    }
    for await (const _event of orchestration.handlePrompt(
      'session-1',
      'reviewer',
      'second',
      '/repo',
    )) {
      /* drain */
    }
    assert.equal(adapter.calls[0].options?.permissionMode, 'workspaceWrite');
    assert.equal(adapter.calls[0].options?.approvalPolicy, 'never');
    assert.equal(adapter.calls[1].options?.permissionMode, 'readOnly');
    assert.equal(adapter.calls[1].options?.approvalPolicy, 'untrusted');
    assert.equal((await agents.get('agent-1'))?.permissionMode, undefined);
    assert.equal((await agents.get('agent-2'))?.permissionMode, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
