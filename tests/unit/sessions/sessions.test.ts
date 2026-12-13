import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';

async function withTempStorage(fn: (storage: FileStorage) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    await fn(new FileStorage(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('session persists thread refs and history across a simulated restart', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-abc');
    await sessions.appendHistory('session-1', {
      agentId: 'agent-1',
      role: 'user',
      content: 'hello',
      timestamp: new Date().toISOString(),
    });

    // Simulate a VS Code restart: fresh SessionStore instance over the same storage dir.
    const reopened = new SessionStore(storage);
    const session = await reopened.get('session-1');
    assert.ok(session);
    assert.equal(session?.providerThreadRefs['agent-1'], 'thread-abc');
    assert.equal(session?.history.length, 1);
    assert.deepEqual(session?.participatingAgentIds, ['agent-1']);
  });
});

test('getThreadRef throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.getThreadRef('missing', 'agent-1'), /Unknown session/);
  });
});
