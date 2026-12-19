import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { DelegationAuthorization } from '../../../src/permissions/delegationAuthorization.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from '../orchestration/fakes/fakeCodexAdapter.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-authorization-'));
  const storage = new FileStorage(dir),
    accounts = new AccountStore(storage),
    agents = new AgentStore(storage, accounts),
    sessions = new SessionStore(storage),
    data = new Map<string, string>();
  const secrets = {
    get: async (key: string) => data.get(key),
    store: async (key: string, value: string) => {
      data.set(key, value);
    },
    delete: async (key: string) => {
      data.delete(key);
    },
  };
  await accounts.create({ id: 'one', provider: 'codex', label: 'One', credentialHandle: {} });
  await accounts.create({ id: 'two', provider: 'codex', label: 'Two', credentialHandle: {} });
  for (const id of ['a', 'b', 'c'])
    await agents.create({
      id,
      alias: id,
      provider: 'codex',
      accountId: id === 'a' ? 'one' : 'two',
      delegationAuthorization: 'allow',
    });
  for (const id of ['s', 's2', 'other', 'general']) await sessions.create(id);
  await mkdir(join(dir, 'other'));
  await sessions.setWorkspacePath('s', dir);
  await sessions.setWorkspacePath('s2', dir);
  await sessions.setWorkspacePath('other', join(dir, 'other'));
  await sessions.setWorkspacePath('general', null);
  const auth = new DelegationAuthorization(secrets, agents, sessions, accounts);
  agents.beforeSecurityChange = (agentId, reason) => auth.beginChange({ agentId }, reason);
  accounts.beforeSecurityChange = (accountId, reason) => auth.beginChange({ accountId }, reason);
  sessions.beforeSecurityChange = (sessionId, agentId, reason) =>
    auth.beginChange({ sessionId, agentId }, reason);
  return { dir, storage, accounts, agents, sessions, data, secrets, auth };
}
const wait = async (check: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail('Timed out');
};

test('manual approval stays one-off; participation and legacy allow never supply trust', async () => {
  const s = await setup();
  try {
    await s.sessions.setThreadRef('s', 'b', 'prior');
    const adapter = createFakeCodexAdapter();
    let asks = 0;
    const core = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => {
        asks++;
        return true;
      },
      {},
      undefined,
      undefined,
      s.auth,
    );
    for (let i = 0; i < 2; i++)
      for await (const event of core.delegate('s', 'a', 'b', 'review')) void event;
    assert.equal(asks, 2);
    assert.equal((await s.auth.list()).length, 0);
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('session and workspace grants are directional, explicit and restart-persistent without transitivity', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'allow');
    assert.equal(await s.auth.decision('s', 'b', 'a'), 'ask');
    assert.equal(await s.auth.decision('s2', 'a', 'b'), 'ask');
    const reopened = new DelegationAuthorization(s.secrets, s.agents, s.sessions, s.accounts);
    assert.equal(await reopened.decision('s', 'a', 'b'), 'allow');
    await s.auth.grant('s', 'a', ['b', 'c'], 'workspace', true);
    for (const to of ['b', 'c']) {
      assert.equal(await s.auth.decision('s2', 'a', to), 'allow');
      assert.equal(await s.auth.decision('s2', to, 'a'), 'allow');
    }
    assert.equal(await s.auth.decision('s', 'b', 'c'), 'ask');
    assert.equal(await s.auth.decision('other', 'a', 'b'), 'ask');
    await assert.rejects(
      () => s.auth.grant('general', 'a', ['b'], 'workspace', false),
      /requires a workspace/,
    );
    await s.sessions.remove('s');
    assert.equal(await s.auth.decision('s2', 'a', 'b'), 'allow');
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('security changes revoke grants permanently; cosmetic renames do not', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'workspace', false);
    const original = (await s.agents.get('a'))!;
    await s.agents.update({ ...original, alias: 'renamed', displayName: 'Display' });
    await s.accounts.rename('one', 'New label');
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'allow');
    await s.agents.update({ ...original, instructions: 'changed' });
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
    await s.agents.update(original);
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
    assert.match((await s.auth.list())[0].reason ?? '', /security configuration/);
    await s.auth.grant('s', 'a', ['b'], 'workspace', false);
    await s.sessions.setAgentPermissions('s', 'b', {
      permissionMode: 'readOnly',
      approvalPolicy: 'never',
    });
    assert.equal(await s.auth.decision('s2', 'a', 'b'), 'ask');
    await s.accounts.remove('two');
    await s.accounts.create({
      id: 'two',
      provider: 'codex',
      label: 'Replacement',
      credentialHandle: {},
    });
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('revocation cancels grant-dependent work and descendants, preserving partial output and independent work', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    await s.auth.grant('s', 'b', ['c'], 'session', false);
    const adapter = createFakeCodexAdapter();
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'Partial findings' };
      await new Promise(() => {});
    };
    const core = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => false,
      {},
      undefined,
      undefined,
      s.auth,
    );
    const independent = core.handlePrompt('s2', 'a', 'independent');
    await independent.next();
    const child = core.delegate('s', 'a', 'b', 'review');
    await child.next();
    const childNext = child.next();
    const nested = core.delegate('s', 'b', 'c', 'nested');
    await nested.next();
    const nestedNext = nested.next();
    const grant = (await s.auth.list()).find((g) => g.fromAgentId === 'a')!;
    await s.auth.revoke(grant.id);
    await assert.rejects(childNext, /revoked/);
    await assert.rejects(nestedNext, /revoked/);
    const tasks = (await s.sessions.get('s'))!.tasks!;
    for (const task of tasks) {
      assert.equal(task.status, 'cancelled');
      assert.equal(task.partialResult, 'Partial findings');
    }
    assert.equal(tasks[0].delegationGrantId, grant.id);
    assert.equal(
      (await s.sessions.get('s'))!.history.filter((h) => h.role === 'assistant').length,
      2,
    );
    assert.equal(core.isActive('s2', 'a'), true);
    await assert.rejects(async () => {
      for await (const event of core.retry('s', tasks[0].id)) void event;
    }, /Delegation was denied/);
    await independent.return(undefined);
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('revocation invalidates pending manual approvals; a separately admitted one-off task is independent', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const grant = (await s.auth.list())[0];
    await s.auth.revoke(grant.id);
    let prompted = false;
    const controller = new AbortController();
    const pending = s.auth.acquire(
      's',
      'a',
      'b',
      async () => {
        prompted = true;
        return new Promise(() => {});
      },
      controller.signal,
    );
    await wait(() => prompted);
    await s.auth.revoke(grant.id);
    await assert.rejects(pending, /revoked/);
    const once = await s.auth.acquire('s', 'a', 'b', async () => true, controller.signal);
    await s.auth.revoke(grant.id);
    assert.equal(once.signal.aborted, false);
    once.release();
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('revocation during preparation prevents native dispatch and does not lose task identity', async () => {
  const s = await setup();
  let release!: () => void;
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let preparing = false;
    const adapter = createFakeCodexAdapter();
    const core = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => false,
      {
        prepare: async () => {
          preparing = true;
          await gate;
        },
      },
      undefined,
      undefined,
      s.auth,
    );
    const iterator = core.delegate('s', 'a', 'b', 'queued preparation');
    const pending = iterator.next();
    await wait(() => preparing);
    await s.auth.revoke((await s.auth.list())[0].id);
    release();
    await assert.rejects(pending, /revoked/);
    assert.equal(adapter.calls.length, 0);
    assert.equal((await s.sessions.get('s'))!.tasks!.length, 1);
    assert.equal((await s.sessions.get('s'))!.tasks![0].status, 'cancelled');
  } finally {
    release?.();
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('review tokens, configuration quarantine and SecretStorage authority fail closed', async () => {
  const s = await setup();
  try {
    const token = await s.auth.review('s', 'a', ['b'], 'workspace', false);
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    await s.auth.revoke((await s.auth.list())[0].id);
    await assert.rejects(
      () => s.auth.grant('s', 'a', ['b'], 'workspace', false, token),
      /review is stale/,
    );
    const finish = await s.auth.beginChange({ agentId: 'a' }, 'Configuring');
    await assert.rejects(() => s.auth.grant('s', 'a', ['b'], 'workspace', false), /changing/);
    finish();
    const session = (await s.sessions.get('s'))!;
    await s.storage.write('sessions/s', {
      ...session,
      delegationGrants: [{ fromAgentId: 'a', toAgentId: 'b' }],
    });
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
    s.data.set('orpheus.delegation-authorizations.v1', 'invalid');
    await assert.rejects(() => s.auth.decision('s', 'a', 'b'), /storage is unavailable or invalid/);
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('a grant cannot bypass provider ceilings, deny policy or global delegation disable', async () => {
  const s = await setup();
  try {
    await s.accounts.create({
      id: 'cp',
      provider: 'copilot',
      label: 'Copilot',
      credentialHandle: {},
    });
    await s.agents.update({ ...(await s.agents.get('b'))!, provider: 'copilot', accountId: 'cp' });
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const adapter = createFakeCodexAdapter();
    const blocked = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => assert.fail('Must not prompt'),
      { delegationCeilingSupported: (agent) => agent.provider === 'codex' },
      undefined,
      undefined,
      s.auth,
    );
    await assert.rejects(async () => {
      for await (const event of blocked.delegate('s', 'a', 'b', 'unsupported')) void event;
    }, /cannot enforce/);
    await s.auth.grant('s', 'b', ['a'], 'session', false);
    for await (const event of blocked.delegate('s', 'b', 'a', 'supported reverse')) void event;
    assert.equal(adapter.calls.length, 1);
    const disabled = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => false,
      { delegationEnabled: () => false },
      undefined,
      undefined,
      s.auth,
    );
    await assert.rejects(async () => {
      for await (const event of disabled.delegate('s', 'a', 'b', 'disabled')) void event;
    }, /disabled/);
    await s.agents.update({ ...(await s.agents.get('b'))!, delegationAuthorization: 'deny' });
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'deny');
    assert.equal(adapter.calls.length, 1);
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('SecretStorage read and write failures abort admitted work and block further admission', async () => {
  for (const operation of ['get', 'store'] as const) {
    const s = await setup();
    try {
      await s.auth.grant('s', 'a', ['b'], 'session', false);
      const grant = (await s.auth.list())[0];
      const admission = await s.auth.acquire(
        's',
        'a',
        'b',
        async () => assert.fail('Grant must supply consent'),
        new AbortController().signal,
      );
      try {
        s.secrets[operation] = async () => {
          throw new Error('Storage unavailable');
        };
        await assert.rejects(() => s.auth.revoke(grant.id), /storage is unavailable or invalid/);
        assert.equal(admission.signal.aborted, true);
        await assert.rejects(
          () => s.auth.acquire('s', 'a', 'b', async () => true, new AbortController().signal),
          /storage is unavailable or invalid/,
        );
      } finally {
        admission.release();
      }
    } finally {
      await rm(s.dir, { recursive: true, force: true });
    }
  }
});

test('queued delegated execution revalidates authority instead of trusting persisted grant IDs', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const grant = (await s.auth.list())[0];
    await s.sessions.enqueue('s', {
      id: 'queued-child',
      agentId: 'b',
      agentAlias: 'b',
      delegatedBy: 'a',
      delegationGrantId: grant.id,
      description: 'queued',
      status: 'queued',
      startedAt: '2026-12-16',
      partialResult: '',
    });
    await s.auth.revoke(grant.id);
    const adapter = createFakeCodexAdapter();
    const core = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => false,
      {},
      undefined,
      undefined,
      s.auth,
    );
    await assert.rejects(async () => {
      for await (const event of core.drainQueue('s', 'b')) void event;
    }, /denied/);
    assert.equal(adapter.calls.length, 0);
    assert.equal((await s.sessions.getTask('s', 'queued-child'))?.status, 'failed');
    assert.equal((await s.sessions.get('s'))?.queuePaused?.b, true);
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('a valid directed grant does not bypass unrelated repository writer protection', async () => {
  const s = await setup();
  try {
    for (const id of ['a', 'b', 'c'])
      await s.agents.update({ ...(await s.agents.get(id))!, permissionMode: 'workspaceWrite' });
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const adapter = createFakeCodexAdapter();
    adapter.streamResponse = async function* () {
      yield { type: 'delta', text: 'Writing' };
      await new Promise(() => {});
    };
    const core = new Orchestration(
      s.agents,
      s.sessions,
      () => adapter,
      async () => [],
      async () => assert.fail('A grant should supply delegation consent'),
      { prepare: async () => ({ cwd: s.dir }) },
      undefined,
      undefined,
      s.auth,
    );
    const writer = core.handlePrompt('s2', 'c', 'independent writer', s.dir);
    await writer.next();
    try {
      await assert.rejects(async () => {
        for await (const event of core.delegate('s', 'a', 'b', 'conflicting writer', s.dir))
          void event;
      }, /Repository write conflict/);
      assert.equal(adapter.calls.length, 1);
      assert.equal(core.isActive('s2', 'c'), true);
    } finally {
      await writer.return(undefined);
    }
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('an external security change detected at use cannot reactivate a grant after reverting', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'workspace', false);
    const original = (await s.agents.get('b'))!;
    await s.storage.write('agents/b', { ...original, instructions: 'external change' });
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
    await s.storage.write('agents/b', original);
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});

test('single-owner concurrent grant updates retain revocation and cancel admitted work', async () => {
  const s = await setup();
  try {
    await s.auth.grant('s', 'a', ['b'], 'session', false);
    const admission = await s.auth.acquire(
      's',
      'a',
      'b',
      async () => false,
      new AbortController().signal,
    );
    await Promise.all([
      s.auth.revoke(admission.grantId!),
      s.auth.grant('s', 'a', ['c'], 'session', false),
    ]);
    assert.equal(admission.signal.aborted, true);
    assert.equal(await s.auth.decision('s', 'a', 'b'), 'ask');
    assert.equal(await s.auth.decision('s', 'a', 'c'), 'allow');
    admission.release();
  } finally {
    await rm(s.dir, { recursive: true, force: true });
  }
});
