import { eligibleSource } from '../../../src/orchestration/takeover.ts';
import {
  SteeringRejectedError,
  workspaceInstructions,
} from '../../../src/providers/provider.contract.ts';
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
      // drain
    }
    for await (const _e of orchestration.handlePrompt('session-1', 'cox', 'second turn')) {
      // drain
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

test('configured execution timeout preserves partial text and marks the task timedOut', async (t) => {
  const { dir, agents, sessions } = await setup();
  try {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const adapter = createFakeCodexAdapter();
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'Partial answer' };
      // Expire only after the consumer has buffered the first delta, regardless of disk latency.
      t.mock.timers.tick(1000);
      await new Promise(() => {});
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      undefined,
      { timeoutSeconds: () => 1 },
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

test('Codex instructions name delegate_to_agent by default and delegate_task once MCP is actually ready for that account', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const dynamicOrchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    for await (const _event of dynamicOrchestration.handlePrompt('session-1', 'cox', 'hi')) {
      /* drain */
    }
    assert.match(adapter.calls[0].options?.teammatesContext ?? '', /delegate_to_agent/);

    await sessions.create('session-2');
    const mcpOrchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      undefined,
      {
        // Real per-account readiness, e.g. CodexAdapterRegistry.mcpReadyFor — not the raw setting.
        mcpDelegationActive: (agent) => agent.accountId === 'acc-1',
      },
    );
    for await (const _event of mcpOrchestration.handlePrompt('session-2', 'cox', 'hi')) {
      /* drain */
    }
    const lastCall = adapter.calls.at(-1);
    assert.match(lastCall?.options?.teammatesContext ?? '', /delegate_task/);
    assert.doesNotMatch(lastCall?.options?.teammatesContext ?? '', /delegate_to_agent/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Codex instructions fall back to delegate_to_agent when MCP is configured but not actually ready for this connection', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    // Mirrors a reconnect-required/MCP-startup-failure case: the setting intends MCP,
    // but this account's live connection never reported mcpReady.
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      undefined,
      {
        mcpDelegationActive: () => false,
      },
    );
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'hi')) {
      /* drain */
    }
    assert.match(adapter.calls[0].options?.teammatesContext ?? '', /delegate_to_agent/);
    assert.doesNotMatch(adapter.calls[0].options?.teammatesContext ?? '', /delegate_task/);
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
    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'first', dir)) {
      /* drain */
    }
    for await (const _event of orchestration.handlePrompt('session-1', 'reviewer', 'second', dir)) {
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

test('queued execution preserves original task IDs and stops draining on failure', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await sessions.setQueuePaused('session-1', 'agent-1', true);
    const first = await orchestration.enqueue('session-1', 'agent-1', 'first');
    const second = await orchestration.enqueue('session-1', 'agent-1', 'second');
    for await (const _ of orchestration.drainQueue('session-1', 'agent-1')) {
      void _;
    }
    assert.equal((await sessions.getTask('session-1', first.id))?.status, 'queued');
    await sessions.setQueuePaused('session-1', 'agent-1', false);
    for await (const _ of orchestration.drainQueue('session-1', 'agent-1')) {
      void _;
    }
    assert.equal((await sessions.getTask('session-1', first.id))?.status, 'completed');
    assert.equal((await sessions.getTask('session-1', second.id))?.status, 'completed');
    assert.equal((await sessions.get('session-1'))?.tasks?.length, 2);
    const failed = await orchestration.enqueue('session-1', 'agent-1', 'fail');
    const pending = await orchestration.enqueue('session-1', 'agent-1', 'pending');
    adapter.submitPrompt = async () => {
      throw new Error('Uncertain dispatch');
    };
    await assert.rejects(async () => {
      for await (const _ of orchestration.drainQueue('session-1', 'agent-1')) {
        void _;
      }
    }, /Uncertain dispatch/);
    assert.equal((await sessions.getTask('session-1', failed.id))?.status, 'failed');
    assert.equal((await sessions.getTask('session-1', pending.id))?.status, 'queued');
    assert.equal((await sessions.get('session-1'))?.queuePaused?.['agent-1'], true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('steering is bound to the task identity and writes history only after acceptance', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    adapter.capabilities.steer = true;
    adapter.steer = async () => ({ accepted: true });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const running = orchestration.handlePrompt('session-1', 'cox', 'original');
    await running.next();
    const id = orchestration.activeTaskId('session-1', 'agent-1')!;
    await assert.rejects(
      () => orchestration.steer('session-1', 'agent-1', 'old-task', 'turn', 'wrong'),
      /changed/,
    );
    await orchestration.steer('session-1', 'agent-1', id, 'turn', 'accepted');
    assert.equal((await sessions.get('session-1'))?.history.at(-1)?.steered, true);
    assert.equal(adapter.calls.length, 1);
    adapter.steer = async () => {
      throw new Error('Rejected steer');
    };
    await assert.rejects(
      () => orchestration.steer('session-1', 'agent-1', id, 'turn', 'rejected'),
      /Rejected/,
    );
    assert.deepEqual(
      (await sessions.get('session-1'))?.history.map((h) => h.content),
      ['original', 'accepted'],
    );
    for await (const event of running) void event;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('any queued prompt can steer the active turn; acceptance consumes it once with no duplicate history', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    adapter.capabilities.steer = true;
    adapter.activeTurnId = () => 'turn';
    let accept!: () => void;
    const gate = new Promise<void>((resolve) => {
      accept = resolve;
    });
    const instructions: string[] = [];
    let steeringStarted!: () => void;
    const steeringReady = new Promise<void>((resolve) => {
      steeringStarted = resolve;
    });
    adapter.steer = async (_thread, text) => {
      instructions.push(text);
      steeringStarted();
      await gate;
      return { accepted: true };
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const running = orchestration.handlePrompt('session-1', 'cox', 'original');
    await running.next();
    const activeId = orchestration.activeTaskId('session-1', 'agent-1')!;
    const first = await orchestration.enqueue('session-1', 'agent-1', 'First follow-up');
    const last = await orchestration.enqueue('session-1', 'agent-1', 'Promote last');
    const promotion = orchestration.steerQueued('session-1', 'agent-1', last.id, activeId, 'turn');
    await steeringReady;
    assert.equal((await sessions.getTask('session-1', last.id))?.status, 'queued');
    await assert.rejects(
      () => orchestration.steerQueued('session-1', 'agent-1', last.id, activeId, 'turn'),
      /eligible/,
    );
    assert.equal(await sessions.claimNextQueuedTask('session-1', 'agent-1'), undefined);
    for await (const event of running) void event;
    const normal = await sessions.claimNextQueuedTask('session-1', 'agent-1');
    assert.equal(normal?.id, first.id);
    await sessions.finishTask('session-1', {
      ...normal!,
      status: 'completed',
      finishedAt: new Date().toISOString(),
    });
    assert.equal(await sessions.claimNextQueuedTask('session-1', 'agent-1'), undefined);
    accept();
    await promotion;
    assert.deepEqual(instructions, ['Promote last']);
    assert.equal((await sessions.getTask('session-1', last.id))?.status, 'completed');
    const history = (await sessions.get('session-1'))!.history.filter(
      (h) => h.content === 'Promote last',
    );
    assert.equal(history.length, 1);
    assert.equal(history[0].taskId, activeId);
    assert.equal(history[0].queuedTaskId, last.id);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejected steering preserves order; uncertain steering cannot execute without explicit recovery', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    adapter.capabilities.steer = true;
    adapter.activeTurnId = () => 'turn';
    adapter.steer = async () => {
      throw new SteeringRejectedError('Provider rejected instruction');
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const running = orchestration.handlePrompt('session-1', 'cox', 'original');
    await running.next();
    const activeId = orchestration.activeTaskId('session-1', 'agent-1')!;
    const prompt = await orchestration.enqueue('session-1', 'agent-1', 'Preserve me');
    await assert.rejects(
      () => orchestration.steerQueued('session-1', 'agent-1', prompt.id, activeId, 'turn'),
      /rejected/,
    );
    let stored = (await sessions.getTask('session-1', prompt.id))!;
    assert.equal(stored.status, 'queued');
    assert.equal(stored.queueOrder, prompt.queueOrder);
    assert.equal(stored.steering, undefined);
    adapter.steer = async () => {
      throw new Error('Connection lost after request');
    };
    await assert.rejects(
      () => orchestration.steerQueued('session-1', 'agent-1', prompt.id, activeId, 'turn'),
      /Connection lost/,
    );
    stored = (await sessions.getTask('session-1', prompt.id))!;
    assert.equal(stored.status, 'interrupted');
    assert.equal(stored.queueOrder, prompt.queueOrder);
    assert.equal(stored.steering?.state, 'uncertain');
    assert.equal(
      (await sessions.get('session-1'))?.history.some((h) => h.content === 'Preserve me'),
      false,
    );
    assert.equal(orchestration.activeTaskId('session-1', 'agent-1'), activeId);
    for await (const event of running) void event;
    assert.equal(await sessions.claimNextQueuedTask('session-1', 'agent-1'), undefined);
    await sessions.manageQueue('session-1', 'agent-1', 'retry', [prompt.id]);
    assert.equal((await sessions.claimNextQueuedTask('session-1', 'agent-1'))?.id, prompt.id);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('overlapping writers fail before provider submission; read-only work remains independent', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  const adapter = createFakeCodexAdapter();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adapter.streamResponse = async function* () {
    yield { type: 'delta', text: 'working' };
    await gate;
    yield { type: 'done' };
  };
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
  );
  const first = orchestration.handlePrompt('session-1', 'cox', 'writer', dir);
  try {
    await sessions.setAgentPermissions('session-1', 'agent-1', {
      permissionMode: 'workspaceWrite',
    });
    await sessions.setAgentPermissions('session-1', 'agent-2', {
      permissionMode: 'workspaceWrite',
    });
    await first.next();
    const conflict = orchestration.handlePrompt('session-1', 'reviewer', 'conflict', dir);
    await assert.rejects(() => conflict.next(), /write conflict.*cox/);
    assert.equal(adapter.calls.length, 1);
    await sessions.setAgentPermissions('session-1', 'agent-2', { permissionMode: 'readOnly' });
    const read = orchestration.handlePrompt('session-1', 'reviewer', 'read', dir);
    await read.next();
    assert.equal(adapter.calls.length, 2);
    release();
    for await (const _event of read) {
      /* drain */
    }
    for await (const _event of first) {
      /* drain */
    }
  } finally {
    release();
    await first.return(undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

test('writer reservation stays held until provider interruption is acknowledged', async () => {
  const { dir, agents, sessions } = await setupTwoAgentsOneAccount();
  const adapter = createFakeCodexAdapter();
  let acknowledge!: () => void;
  const pending = new Promise<void>((resolve) => {
    acknowledge = resolve;
  });
  adapter.cancel = () => pending;
  adapter.streamResponse = async function* () {
    yield { type: 'delta', text: 'working' };
    await pending;
    yield { type: 'done' };
  };
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
  );
  const writer = orchestration.handlePrompt('session-1', 'cox', 'writer', dir);
  let stopping: Promise<unknown> | undefined;
  try {
    for (const id of ['agent-1', 'agent-2'])
      await sessions.setAgentPermissions('session-1', id, { permissionMode: 'workspaceWrite' });
    await writer.next();
    stopping = writer.next().catch(() => {});
    await orchestration.cancel('session-1', 'cox');
    await assert.rejects(
      () => orchestration.handlePrompt('session-1', 'reviewer', 'conflict', dir).next(),
      /write conflict/,
    );
    assert.equal(adapter.calls.length, 1);
    acknowledge();
    await stopping;
    for await (const _event of orchestration.handlePrompt(
      'session-1',
      'reviewer',
      'after stop',
      dir,
    )) {
      /* drain */
    }
    assert.equal(adapter.calls.length, 2);
  } finally {
    acknowledge();
    await stopping;
    await writer.return(undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

test('repository permissions follow account, restrict cwd and delegation and expire on edits', async () => {
  const { dir, sessions, agents } = await setupTwoAgentsOneAccount();
  try {
    const { mkdir, realpath } = await import('node:fs/promises');
    const paths = await Promise.all(
      ['api', 'web'].map(async (name) => {
        const path = join(dir, name);
        await mkdir(join(path, '.git'), { recursive: true });
        return realpath(path);
      }),
    );
    const grant = (agentId: string) => ({
      agentId,
      accountId: 'acc-1',
      mode: 'workspaceWrite' as const,
    });
    const repos = [
      { path: paths[0], access: [grant('agent-2')] },
      { path: paths[1], access: [grant('agent-1'), grant('agent-2')] },
    ];
    const id = 'session-1';
    await sessions.setWorkspacePath(id, paths[0]);
    await assert.rejects(
      sessions.setRepositories(id, paths[0], undefined, [repos[0], repos[0]]),
      /Duplicate/,
    );
    await sessions.setRepositories(id, paths[0], undefined, repos);
    const adapter = createFakeCodexAdapter();
    const o = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const run = async () => {
      for await (const event of o.handlePrompt(id, 'cox', 'test')) void event;
    };
    await run();
    assert.equal(adapter.calls[0].options?.cwd, paths[1]);
    if (process.platform === 'win32')
      assert.deepEqual(adapter.calls[0].options?.excludedRepositoryPaths, [paths[0]]);
    assert.equal(adapter.calls[0].options?.permissionMode, 'readOnly');
    assert.equal(adapter.calls[0].options?.instructions?.includes(paths[0]), false);
    assert.match(
      JSON.stringify(await o.previewDelegation(id, 'cox', 'reviewer')),
      /expand repository/,
    );
    const revision = (await sessions.get(id))!.repositoryRevision;
    await assert.rejects(sessions.setWorkspacePath(id, null), /Disconnect/);
    await assert.rejects(sessions.setRepositories(id, paths[0], undefined, repos), /changed/);
    repos[0].access.push(grant('agent-1'));
    await sessions.setRepositories(id, paths[0], revision, repos);
    assert.equal(await sessions.getThreadRef(id, 'agent-1'), undefined);
    await sessions.setAgentPermissions(id, 'agent-1', { permissionMode: 'workspaceWrite' });
    await run();
    assert.deepEqual(
      adapter.calls[1].options?.repositories?.map((r) => r.path),
      paths,
    );
    assert.equal(adapter.calls[1].options?.permissionMode, 'workspaceWrite');
    const { repositoryScope } = await import('../../../src/permissions/repositories.ts');
    const awaitAgent = await agents.resolve('cox');
    assert.throws(
      () => repositoryScope(repos, { ...awaitAgent, accountId: 'other' }, 'workspaceWrite'),
      /Assign repository/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('secondary repository lock excludes a writer in a different conversation', async () => {
  const { dir, sessions, agents } = await setupTwoAgentsOneAccount();
  const adapter = createFakeCodexAdapter();
  const o = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
  );
  const first = o.handlePrompt('session-1', 'cox', 'modify both');
  try {
    const { mkdir, realpath } = await import('node:fs/promises');
    const repos = await Promise.all(
      ['api', 'web'].map(async (name) => {
        const path = join(dir, name);
        await mkdir(join(path, '.git'), { recursive: true });
        return {
          path: await realpath(path),
          access: [{ agentId: 'agent-1', accountId: 'acc-1', mode: 'workspaceWrite' as const }],
        };
      }),
    );
    await sessions.setWorkspacePath('session-1', repos[0].path);
    await sessions.setRepositories('session-1', repos[0].path, undefined, repos);
    await sessions.setAgentPermissions('session-1', 'agent-1', {
      permissionMode: 'workspaceWrite',
    });
    await sessions.create('other');
    await sessions.setAgentPermissions('other', 'agent-2', { permissionMode: 'workspaceWrite' });
    await first.next();
    const rev = (await sessions.get('session-1'))!.repositoryRevision;
    await assert.rejects(
      sessions.setRepositories('session-1', repos[0].path, rev, undefined),
      /Finish active/,
    );
    await assert.rejects(
      o.handlePrompt('other', 'reviewer', 'conflict', repos[1].path).next(),
      /write conflict/,
    );
    assert.equal(adapter.calls.length, 1);
    for await (const event of first) void event;
  } finally {
    await first.return(undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

for (const stopFirst of [false, true]) {
  test(
    'stream shutdown preserves partial reply and ' +
      (stopFirst ? 'respects user cancellation' : 'allows reviewed takeover'),
    async () => {
      const { dir, agents, sessions } = await setup();
      try {
        await sessions.setWorkspacePath('session-1', dir);
        const adapter = createFakeCodexAdapter();
        adapter.streamResponse = async function* () {
          yield { type: 'delta', text: 'Partial answer' };
          await new Promise(() => {});
        };
        const runner = new Orchestration(
          agents,
          sessions,
          () => adapter,
          async () => [],
        );
        await assert.rejects(
          async () => {
            for await (const event of runner.handlePrompt(
              'session-1',
              'cox',
              'Synthetic task',
              dir,
            )) {
              if (event.type !== 'delta') continue;
              if (stopFirst) await runner.cancel('session-1', 'cox');
              runner.cancelAll();
            }
          },
          stopFirst ? /cancelled/ : /Extension stopped/,
        );
        await sessions.recoverInterruptedTasks();
        const session = (await sessions.get('session-1'))!;
        const task = session.tasks![0];
        assert.equal(task.status, stopFirst ? 'cancelled' : 'interrupted');
        assert.equal(eligibleSource(session, task), !stopFirst);
        if (!stopFirst) assert.equal(session.queuePaused?.['agent-1'], true);
        assert.deepEqual(
          session.history.filter((e) => e.role === 'assistant').map((e) => e.content),
          ['Partial answer'],
        );
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}

test('workspace approvals pause overlapping waits and continue the same task on new and resumed threads', async (t) => {
  const { dir, agents, sessions } = await setup();
  try {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      undefined,
      { timeoutSeconds: () => 0.25 },
    );
    adapter.streamResponse = async function* () {
      const id = orchestration.activeTaskId('session-1', 'agent-1')!;
      const first = orchestration.pauseForApproval('session-1', 'agent-1', id)!;
      const second = orchestration.pauseForApproval('session-1', 'agent-1', id)!;
      first();
      // Advance past the deadline while the second approval is still pending.
      t.mock.timers.tick(300);
      second();
      yield { type: 'delta', text: 'reviewed' };
      yield { type: 'done' };
    };
    for (const prompt of ['review', 'follow up']) {
      for await (const _event of orchestration.handlePrompt('session-1', 'cox', prompt, dir)) {
        /* drain */
      }
    }
    assert.equal(adapter.calls.length, 2);
    for (const call of adapter.calls)
      assert.match(workspaceInstructions('codex', call.options) ?? '', /narrowest native approval/);
    assert.deepEqual(
      (await sessions.get('session-1'))?.tasks?.map((task) => task.status),
      ['completed', 'completed'],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('access guidance respects conversation mode and Codex Never ask', () => {
  for (const provider of ['codex', 'claude', 'copilot'] as const) {
    assert.equal(
      workspaceInstructions(provider, { workspaceFree: true, instructions: 'custom' }),
      'custom',
    );
    assert.match(
      workspaceInstructions(provider, { workspaceFree: false, instructions: 'custom' }) ?? '',
      /^custom[\s\S]*narrowest native approval/,
    );
  }
  assert.equal(
    workspaceInstructions('codex', { workspaceFree: false, approvalPolicy: 'never' }),
    undefined,
  );
  assert.equal(
    workspaceInstructions('codex', { workspaceFree: false, repositories: [] }),
    undefined,
  );
});
