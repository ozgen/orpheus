import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { resolveThreadIdentity } from '../../../src/providers/mcp/threadIdentity.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await accounts.create({ id: 'acc-2', provider: 'codex', label: 'Other', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
  await agents.create({ id: 'agent-2', alias: 'reviewer', accountId: 'acc-2', provider: 'codex' });
  await sessions.create('session-1');
  return { dir, agents, sessions };
}

test('resolves a threadId to exactly the agent/session it belongs to', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-abc');
    const matches = await resolveThreadIdentity(agents, sessions, 'acc-1', 'thread-abc');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].agentId, 'agent-1');
    assert.equal(matches[0].agentAlias, 'coder');
    assert.equal(matches[0].sessionId, 'session-1');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('returns no match for a missing threadId', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const matches = await resolveThreadIdentity(agents, sessions, 'acc-1', undefined);
    assert.equal(matches.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('returns no match for an unknown threadId', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    const matches = await resolveThreadIdentity(agents, sessions, 'acc-1', 'no-such-thread');
    assert.equal(matches.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a threadId belonging to another account never resolves, even if the value collides', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    // Identical thread refs must not resolve across account boundaries.
    await sessions.setThreadRef('session-1', 'agent-2', 'thread-shared');
    const matches = await resolveThreadIdentity(agents, sessions, 'acc-1', 'thread-shared');
    assert.equal(matches.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an ambiguous threadId (two agents of the same account sharing one ref) returns every match, not a guess', async () => {
  const { dir, agents, sessions } = await setup();
  try {
    await agents.create({ id: 'agent-3', alias: 'second', accountId: 'acc-1', provider: 'codex' });
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-dup');
    await sessions.setThreadRef('session-1', 'agent-3', 'thread-dup');
    const matches = await resolveThreadIdentity(agents, sessions, 'acc-1', 'thread-dup');
    assert.equal(matches.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
