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

test('legacy allow and session participation do not infer a directed grant', async () => {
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
    // Participation represents prior human approval of this agent in the session.
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');

    const events = [];
    for await (const event of orchestration.delegate(
      'session-1',
      'coder',
      'reviewer',
      'Review the diff',
    )) {
      events.push(event);
    }

    assert.equal(approvalCalls, 1);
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

test('T042 Session layer: a non-participating receiving agent is floored to "ask" even when configured "allow", and discoverability/teammate-roster membership does not substitute for that approval', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    let approvalCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      // Discoverability must not count as session authorization.
      async () => [{ alias: 'reviewer' }],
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

    assert.equal(approvalCalls, 1);
    assert.ok(events.length > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Account layer: a cross-account delegation forces an explicit approval even when the receiving agent is configured "allow" and already participating', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'acc-2',
      provider: 'codex',
      label: 'Secondary',
      credentialHandle: {},
    });
    await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-2',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.create('session-1');
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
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

    assert.equal(approvalCalls, 1);
    assert.ok(events.length > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Global layer: delegationEnabled=false rejects delegation without touching the adapter, while direct prompts still work', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      { delegationEnabled: () => false },
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'coder', 'reviewer', 'task')) {
        // should throw before yielding
      }
    }, /delegation is disabled/);
    assert.equal(adapter.calls.length, 0);

    for await (const _e of orchestration.handlePrompt('session-1', 'coder', 'Direct prompt')) {
      /* direct turns are unaffected */
    }
    assert.equal(adapter.calls.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Provider layer: a connection failure surfaces the actual reason, not a generic "not available" message', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      {},
      async () => ({ available: false, reason: 'No stored Codex credentials for account acc-1' }),
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'coder', 'reviewer', 'task')) {
        // should throw before yielding
      }
    }, /No stored Codex credentials for account acc-1/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Provider layer: delegation to an authenticated but not-yet-connected account succeeds (the restart-regression case) — isConnected is never used as a hard gate', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    const adapter = createFakeCodexAdapter();
    let ensureConnectedCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      {},
      async () => {
        ensureConnectedCalls += 1;
        return { available: true };
      },
      () => false,
    );

    const events = [];
    for await (const event of orchestration.delegate('session-1', 'coder', 'reviewer', 'task')) {
      events.push(event);
    }
    assert.ok(events.length > 0);
    assert.equal(ensureConnectedCalls, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Provider layer: a genuinely denied receiving agent is rejected for its own policy, independent of connection state', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'deny' });
  try {
    const adapter = createFakeCodexAdapter();
    let availabilityCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      {},
      async () => {
        availabilityCalls += 1;
        return { available: true };
      },
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'coder', 'reviewer', 'task')) {
        // should throw before yielding
      }
    }, /delegation authorization/);
    assert.equal(availabilityCalls, 0);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T042 Provider layer: previewDelegation stays read-only and unblocked when the account is merely disconnected — it never calls the connecting availability check', async () => {
  const { dir, agents, sessions } = await setup({ delegationAuthorization: 'allow' });
  try {
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    const adapter = createFakeCodexAdapter();
    let availabilityCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      {},
      async () => {
        availabilityCalls += 1;
        return { available: true };
      },
      () => false, // connectionHint: not connected right now
    );

    const preview = await orchestration.previewDelegation('session-1', 'coder', 'reviewer');
    assert.ok(!('error' in preview));
    if (!('error' in preview)) {
      assert.equal(preview.decision, 'ask');
      assert.equal(preview.providerConnected, false);
    }
    assert.equal(availabilityCalls, 0);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("T042 Task layer: a two-hop delegation chain clamps the grandchild to the chain's original ceiling, not merely the immediate parent", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    await agents.create({
      id: 'agent-1',
      alias: 'lead',
      accountId: 'acc-1',
      provider: 'codex',
      permissionMode: 'readOnly',
      approvalPolicy: 'untrusted',
      delegationAuthorization: 'allow',
    });
    await agents.create({
      id: 'agent-2',
      alias: 'mid',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await agents.create({
      id: 'agent-3',
      alias: 'leaf',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.create('session-1');
    // A workspace-free session would override the permission tuples under test.
    await sessions.setWorkspacePath('session-1', dir);
    await sessions.setThreadRef('session-1', 'agent-2', 'prior-thread');
    await sessions.setThreadRef('session-1', 'agent-3', 'prior-thread');
    // Full access is available only through a session override.
    await sessions.setAgentPermissions('session-1', 'agent-2', {
      permissionMode: 'dangerFullAccess',
      approvalPolicy: 'never',
    });
    await sessions.setAgentPermissions('session-1', 'agent-3', {
      permissionMode: 'dangerFullAccess',
      approvalPolicy: 'never',
    });
    const adapter = createFakeCodexAdapter();
    const seenPermissions: Array<{
      permissionMode?: string;
      approvalPolicy?: string;
      networkAccess?: boolean;
    }> = [];
    const baseSubmit = adapter.submitPrompt;
    adapter.submitPrompt = async (ref, text, options) => {
      seenPermissions.push({
        permissionMode: options?.permissionMode,
        approvalPolicy: options?.approvalPolicy,
        networkAccess: options?.networkAccess,
      });
      return baseSubmit(ref, text, options);
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
    );
    let midThread: string | undefined;
    adapter.streamResponse = async function* (threadRef) {
      if (!midThread && seenPermissions.length === 1) {
        midThread = threadRef;
        for await (const event of orchestration.delegate('session-1', 'mid', 'leaf', 'Leaf work'))
          yield event;
        return;
      }
      yield { type: 'done' };
    };
    for await (const _event of orchestration.delegate('session-1', 'lead', 'mid', 'Mid work')) {
      /* drain */
    }
    assert.equal(seenPermissions.length, 2);
    // The original ceiling must hold through the entire delegation chain.
    assert.equal(seenPermissions[1].permissionMode, 'readOnly');
    assert.equal(seenPermissions[1].approvalPolicy, 'untrusted');
    assert.equal(seenPermissions[1].networkAccess, false);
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
      async () => true,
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

test('previewDelegation returns the same decision/ceiling delegate would use, without registering a task or asking for approval', async () => {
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

    const preview = await orchestration.previewDelegation('session-1', 'coder', 'reviewer');
    assert.ok(!('error' in preview));
    if (!('error' in preview)) {
      assert.equal(preview.decision, 'ask');
      assert.equal(preview.alreadyParticipating, false);
      assert.equal(preview.crossAccount, false);
      assert.equal(preview.permissionCeiling.permissionMode, 'readOnly');
    }
    assert.equal(approvalCalls, 0);
    assert.equal(adapter.calls.length, 0);
    assert.equal((await sessions.get('session-1'))?.tasks, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('previewDelegation never throws: self-delegation, an unknown agent and an unknown session all come back as { error }', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );

    const selfPreview = await orchestration.previewDelegation('session-1', 'coder', 'coder');
    assert.ok('error' in selfPreview);

    const unknownSessionPreview = await orchestration.previewDelegation(
      'no-such-session',
      'coder',
      'reviewer',
    );
    assert.ok('error' in unknownSessionPreview);

    const unknownAgentPreview = await orchestration.previewDelegation(
      'session-1',
      'coder',
      'no-such-alias',
    );
    assert.ok('error' in unknownAgentPreview);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a delegated turn sends the receiving agent the same cwd/workspaceFree/conversationDirectory a direct turn would, across mixed SIWC/native accounts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'acc-siwc',
      provider: 'codex',
      label: 'SIWC',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'acc-native',
      provider: 'codex',
      label: 'Native',
      credentialHandle: {},
      authenticationMethod: 'native',
    });
    await agents.create({ id: 'rev', alias: 'rev', accountId: 'acc-siwc', provider: 'codex' });
    await agents.create({
      id: 'coder',
      alias: 'coder',
      accountId: 'acc-native',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    await sessions.create('session-direct');
    await sessions.create('session-delegate');
    await sessions.setWorkspacePath('session-direct', dir);
    await sessions.setWorkspacePath('session-delegate', dir);

    const adapter = createFakeCodexAdapter();
    // Mirrors chatViewProvider.prepareWorkspace: session-scoped, identical for every
    // turn regardless of which agent or whether it's a direct or delegated call.
    const prepare = async (sessionId: string) => ({
      cwd: (await sessions.get(sessionId))?.workspacePath ?? undefined,
    });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
      { prepare },
    );

    for await (const _e of orchestration.handlePrompt('session-direct', 'coder', 'hi')) {
      /* drain */
    }
    for await (const _e of orchestration.delegate(
      'session-delegate',
      'rev',
      'coder',
      'Review the diff',
    )) {
      /* drain */
    }

    assert.equal(adapter.calls.length, 2);
    const [direct, delegated] = adapter.calls;
    assert.equal(delegated.options?.cwd, direct.options?.cwd);
    assert.equal(delegated.options?.workspaceFree, direct.options?.workspaceFree);
    assert.equal(delegated.options?.conversationDirectory, direct.options?.conversationDirectory);
    assert.equal(direct.options?.cwd, dir);
    assert.equal(direct.options?.workspaceFree, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cross-account delegation between SIWC and native accounts still requires explicit consent, not bypassed by differing auth methods', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    const storage = new FileStorage(dir);
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    const sessions = new SessionStore(storage);
    await accounts.create({
      id: 'acc-siwc',
      provider: 'codex',
      label: 'SIWC',
      credentialHandle: {},
    });
    await accounts.create({
      id: 'acc-native',
      provider: 'codex',
      label: 'Native',
      credentialHandle: {},
      authenticationMethod: 'native',
    });
    await agents.create({ id: 'rev', alias: 'rev', accountId: 'acc-siwc', provider: 'codex' });
    await agents.create({
      id: 'coder',
      alias: 'coder',
      accountId: 'acc-native',
      provider: 'codex',
      // Even an unconditional "allow" must still be forced to "ask" across accounts.
      delegationAuthorization: 'allow',
    });
    await sessions.create('session-1');

    const adapter = createFakeCodexAdapter();
    let approvalCalls = 0;
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => {
        approvalCalls += 1;
        return false;
      },
    );

    await assert.rejects(async () => {
      for await (const _e of orchestration.delegate('session-1', 'rev', 'coder', 'task')) {
        /* should throw before yielding anything */
      }
    }, /was denied/);
    assert.equal(approvalCalls, 1);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'one-turn approval follows an active agent handoff and expires for both participants',
  { skip: process.platform === 'win32' },
  async () => {
    const { dir, agents, sessions } = await setup();
    try {
      const { mkdir } = await import('node:fs/promises');
      const { buildRequest, promptRoots } =
        await import('../../../src/permissions/repositoryGrants.ts');
      const primary = join(dir, 'backend'),
        secondary = join(dir, 'frontend');
      for (const root of [primary, secondary]) await mkdir(join(root, '.git'), { recursive: true });
      const id = 'session-1';
      await sessions.setWorkspacePath(id, primary);
      for (const a of await agents.list())
        await sessions.setAgentPermissions(id, a.id, { permissionMode: 'workspaceWrite' });
      const adapter = createFakeCodexAdapter();
      let approvals = 0;
      const o = new Orchestration(
        agents,
        sessions,
        () => adapter,
        async () => [],
        async () => {
          approvals++;
          return true;
        },
      );
      const text = 'Delegate to @reviewer to update ' + secondary;
      const ticket = buildRequest(
        (await sessions.get(id))!,
        await agents.list(),
        await agents.resolve('coder'),
        text,
        promptRoots(text),
      )!;
      await o.enqueue(
        id,
        'agent-1',
        text,
        undefined,
        undefined,
        'acc-1',
        undefined,
        undefined,
        undefined,
        ticket,
      );
      const parent = o.drainQueue(id, 'agent-1');
      await parent.next();
      for await (const event of o.delegate(id, 'coder', 'reviewer', 'Implement the change'))
        void event;
      for await (const event of parent) void event;
      assert.equal(approvals, 1);
      assert.equal(adapter.calls.length, 2);
      for (const call of adapter.calls) {
        assert.equal(call.options?.repositories?.[1].path, promptRoots(text)[0]);
        assert.equal(call.options?.repositories?.[1].mode, 'workspaceWrite');
      }
      assert.deepEqual((await sessions.get(id))?.providerThreadRefs, {});
      for await (const event of o.handlePrompt(id, 'reviewer', 'What changed?', primary))
        void event;
      assert.equal(adapter.calls.at(-1)?.options?.repositories, undefined);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
