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

test('handlePrompt streams deltas and appends history', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(agents, sessions, () => adapter);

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
    const orchestration = new Orchestration(agents, sessions, () => adapter);

    for await (const _event of orchestration.handlePrompt('session-1', 'cox', 'hi there')) {
      // drain so a thread ref is recorded
    }

    await assert.doesNotReject(() => orchestration.cancel('session-1', 'cox'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cancel throws when the adapter does not declare the capability', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const adapter = createFakeCodexAdapter({ cancellable: false });
    const orchestration = new Orchestration(agents, sessions, () => adapter);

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
