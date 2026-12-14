import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';

async function withTempStorage(fn: (storage: FileStorage) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    await fn(new FileStorage(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('agents.resolve finds an agent by alias', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });

    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });

    const resolved = await agents.resolve('cox');
    assert.equal(resolved.id, 'agent-1');
  });
});

test('agents.create rejects an unknown account id', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await assert.rejects(
      () => agents.create({ id: 'agent-1', alias: 'cox', accountId: 'missing', provider: 'codex' }),
      /does not exist/,
    );
  });
});

test('agents.create rejects a duplicate alias', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await assert.rejects(
      () => agents.create({ id: 'agent-2', alias: 'cox', accountId: 'acc-1', provider: 'codex' }),
      /alias already in use/,
    );
  });
});

test('agents.resolve throws on unknown alias', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    const agents = new AgentStore(storage, accounts);
    await assert.rejects(() => agents.resolve('ghost'), /Unknown agent alias/);
  });
});

test('agents.update saves changed fields and allows re-saving the same alias', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });

    await agents.update({
      id: 'agent-1',
      alias: 'cox',
      accountId: 'acc-1',
      provider: 'codex',
      model: 'o4',
      permissionMode: 'workspaceWrite',
    });

    const updated = await agents.get('agent-1');
    assert.equal(updated?.model, 'o4');
    assert.equal(updated?.permissionMode, 'workspaceWrite');
  });
});

test('agents.update rejects an alias already used by a different agent', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
    });

    await assert.rejects(
      () => agents.update({ id: 'agent-2', alias: 'cox', accountId: 'acc-1', provider: 'codex' }),
      /alias already in use/,
    );
  });
});

test('agents.update rejects an unknown agent id', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await assert.rejects(
      () => agents.update({ id: 'missing', alias: 'cox', accountId: 'acc-1', provider: 'codex' }),
      /Unknown agent/,
    );
  });
});

test('agents.update allows editing an agent whose account was already removed', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await accounts.remove('acc-1');

    await agents.update({
      id: 'agent-1',
      alias: 'cox',
      accountId: 'acc-1',
      provider: 'codex',
      instructions: 'Updated after account removal',
    });

    const updated = await agents.get('agent-1');
    assert.equal(updated?.instructions, 'Updated after account removal');
  });
});

test('agents.update still validates the new account id when reassigning', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await accounts.remove('acc-1');

    await assert.rejects(
      () =>
        agents.update({
          id: 'agent-1',
          alias: 'cox',
          accountId: 'does-not-exist',
          provider: 'codex',
        }),
      /does not exist/,
    );
  });
});

test('agents.update reassigns an orphaned agent to a valid account', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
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
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await accounts.remove('acc-1');

    await agents.update({ id: 'agent-1', alias: 'cox', accountId: 'acc-2', provider: 'codex' });

    const updated = await agents.get('agent-1');
    assert.equal(updated?.accountId, 'acc-2');
  });
});

test('agents.remove deletes the agent', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
    await agents.remove('agent-1');
    assert.equal(await agents.get('agent-1'), undefined);
  });
});

test('multiple agents can share one account and model with independent identities/instructions', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Primary',
      credentialHandle: {},
    });
    const agents = new AgentStore(storage, accounts);
    await agents.create({
      id: 'agent-1',
      alias: 'coder',
      accountId: 'acc-1',
      provider: 'codex',
      model: 'o4',
      instructions: 'Write code',
    });
    await agents.create({
      id: 'agent-2',
      alias: 'reviewer',
      accountId: 'acc-1',
      provider: 'codex',
      model: 'o4',
      instructions: 'Review code',
    });

    const all = await agents.list();
    assert.equal(all.length, 2);
    assert.equal((await agents.resolve('coder')).instructions, 'Write code');
    assert.equal((await agents.resolve('reviewer')).instructions, 'Review code');
  });
});
