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
