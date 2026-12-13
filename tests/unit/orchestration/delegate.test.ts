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

async function setup(toAgentOverrides: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
  await agents.create({
    id: 'agent-2',
    alias: 'reviewer',
    accountId: 'acc-1',
    provider: 'codex',
    ...toAgentOverrides,
  });
  await sessions.create('session-1');
  return { dir, agents, sessions };
}

test('self-delegation is rejected without calling the adapter', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'coder', 'coder', 'task')) {
        // should throw before yielding anything
      }
    }, /cannot delegate to itself/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('delegationAuthorization "allow" on the receiving agent allows delegation without asking', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    let approvalCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => {
        approvalCalls += 1;
        return true;
      },
    );

    const events = [];
    for await (const event of orchestration.delegate(
      'session-1',
      'coder',
      'reviewer',
      'Review the diff',
    )) {
      events.push(event);
    }

    assert.equal(approvalCalls, 0);
    assert.ok(events.length > 0);
    const session = await sessions.get('session-1');
    const entry = session?.history.find((h) => h.agentId === 'agent-2' && h.role === 'user');
    assert.equal(entry?.delegatedBy, 'agent-1');
    assert.match(entry?.content ?? '', /Review the diff/);
    assert.match(entry?.content ?? '', /@coder/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an "ask" decision calls the injected approval callback and proceeds only when approved', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'ask' });
  try {
    const adapter = createFakeCodexAdapter();
    const seenArgs: unknown[] = [];
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async (fromAgent, toAgent, taskDescription) => {
        seenArgs.push([fromAgent.alias, toAgent.alias, taskDescription]);
        return true;
      },
    );

    const events = [];
    for await (const event of orchestration.delegate(
      'session-1',
      'coder',
      'reviewer',
      'Review it',
    )) {
      events.push(event);
    }

    assert.deepEqual(seenArgs, [['coder', 'reviewer', 'Review it']]);
    assert.ok(events.length > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('denial on the "ask" path throws and never touches the receiving agent’s thread', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'ask' });
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => false,
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate(
        'session-1',
        'coder',
        'reviewer',
        'Review it',
      )) {
        // should throw before yielding
      }
    }, /was denied/);

    assert.equal(adapter.calls.length, 0);
    const session = await sessions.get('session-1');
    assert.equal(session?.providerThreadRefs['agent-2'], undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the default DelegationApprover fails closed when none is injected', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'ask' });
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate(
        'session-1',
        'coder',
        'reviewer',
        'Review it',
      )) {
        // should throw before yielding
      }
    }, /was denied/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a removed account cannot be authorized by an approval dialog', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'ask' });
  try {
    await new AccountStore(new FileStorage(dir)).remove('acc-1');
    let asked = false;
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => {
        asked = true;
        return true;
      },
    );
    await assert.rejects(async () => {
      for await (const _event of orchestration.delegate('session-1', 'coder', 'reviewer', 'task')) {
        /* drain */
      }
    }, /Account binding/);
    assert.equal(asked, false);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('parent cancellation stops a dependent delegation and preserves the child partial result', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    const baseSubmit = adapter.submitPrompt;
    let rootThread: string | undefined;
    adapter.submitPrompt = async (ref, prompt, options) => {
      const result = await baseSubmit(ref, prompt, options);
      if (!rootThread) rootThread = result.threadRef;
      return result;
    };
    let childStarted!: () => void;
    let childFinished!: () => void;
    const ready = new Promise<void>((resolve) => {
      childStarted = resolve;
    });
    const finished = new Promise<void>((resolve) => {
      childFinished = resolve;
    });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    adapter.streamResponse = async function* (threadRef) {
      if (threadRef === rootThread) {
        try {
          for await (const event of orchestration.delegate(
            'session-1',
            'coder',
            'reviewer',
            'Review',
          ))
            yield event;
        } finally {
          childFinished();
        }
      } else {
        yield { type: 'delta', text: 'Child partial' };
        childStarted();
        await new Promise(() => {});
      }
    };
    const running = (async () => {
      for await (const _event of orchestration.handlePrompt('session-1', 'coder', 'Start')) {
        /* drain */
      }
    })();
    await ready;
    await orchestration.cancel('session-1', 'coder');
    await assert.rejects(running, /cancelled/);
    await finished;
    const session = await sessions.get('session-1');
    assert.equal(session?.tasks?.length, 2);
    assert.ok(session?.tasks?.every((task) => task.status === 'cancelled'));
    const child = session?.tasks?.find((task) => task.agentId === 'agent-2');
    assert.equal(child?.partialResult, 'Child partial');
    assert.equal(
      child?.parentTaskId,
      session?.tasks?.find((task) => task.agentId === 'agent-1')?.id,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a delegated agent cannot delegate back into its waiting ancestor', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const baseSubmit = adapter.submitPrompt;
    let root = true;
    adapter.submitPrompt = async (ref, text, options) => {
      if (root) {
        root = false;
        await assert.rejects(async () => {
          for await (const _event of orchestration.delegate(
            'session-1',
            'reviewer',
            'coder',
            'Cycle',
          )) {
            /* drain */
          }
        }, /Circular/);
      }
      return baseSubmit(ref, text, options);
    };
    for await (const _event of orchestration.handlePrompt('session-1', 'coder', 'Root')) {
      /* drain */
    }
    assert.equal(adapter.calls.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
