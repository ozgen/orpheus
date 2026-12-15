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

    // Reopen storage to simulate an editor restart.
    const reopened = new SessionStore(storage);
    const session = await reopened.get('session-1');
    assert.ok(session);
    assert.equal(session?.providerThreadRefs['agent-1'], 'thread-abc');
    assert.equal(session?.history.length, 1);
    assert.deepEqual(session?.participatingAgentIds, ['agent-1']);
  });
});

test('clearThreadRefsForAgent removes the ref from every session but leaves other agents untouched', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.create('session-2');
    await sessions.setThreadRef('session-1', 'agent-1', 'thread-abc');
    await sessions.setThreadRef('session-1', 'agent-2', 'thread-xyz');
    await sessions.setThreadRef('session-2', 'agent-1', 'thread-def');

    await sessions.clearThreadRefsForAgent('agent-1');

    const session1 = await sessions.get('session-1');
    const session2 = await sessions.get('session-2');
    assert.equal(session1?.providerThreadRefs['agent-1'], undefined);
    assert.equal(session1?.providerThreadRefs['agent-2'], 'thread-xyz');
    assert.equal(session2?.providerThreadRefs['agent-1'], undefined);
  });
});

test('getThreadRef throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.getThreadRef('missing', 'agent-1'), /Unknown session/);
  });
});

test('list returns every stored session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.create('session-2');
    const all = await sessions.list();
    assert.deepEqual(all.map((s) => s.id).sort(), ['session-1', 'session-2']);
  });
});

test('rename sets the session title', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.rename('session-1', 'My renamed chat');
    const session = await sessions.get('session-1');
    assert.equal(session?.title, 'My renamed chat');
  });
});

test('rename throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.rename('missing', 'title'), /Unknown session/);
  });
});

test('remove deletes the session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.remove('session-1');
    assert.equal(await sessions.get('session-1'), undefined);
  });
});

test('setWorkspacePath persists and restores across a simulated restart', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setWorkspacePath('session-1', '/repo/root');

    const reopened = new SessionStore(storage);
    const session = await reopened.get('session-1');
    assert.equal(session?.workspacePath, '/repo/root');
  });
});

test('setWorkspacePath can clear a previously-set path', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setWorkspacePath('session-1', '/repo/root');
    await sessions.setWorkspacePath('session-1', undefined);
    const session = await sessions.get('session-1');
    assert.equal(session?.workspacePath, undefined);
  });
});

test('setWorkspacePath throws for an unknown session', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await assert.rejects(() => sessions.setWorkspacePath('missing', '/repo'), /Unknown session/);
  });
});

test('restart recovery preserves partial results once and marks abandoned tasks interrupted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-recovery-'));
  try {
    const sessions = new SessionStore(new FileStorage(dir));
    await sessions.create('session');
    await sessions.saveTask('session', {
      id: 'task',
      agentId: 'agent',
      description: 'Work',
      status: 'running',
      startedAt: new Date().toISOString(),
      partialResult: 'Saved partial',
    });
    const restarted = new SessionStore(new FileStorage(dir));
    await restarted.recoverInterruptedTasks();
    await restarted.recoverInterruptedTasks();
    const session = await restarted.get('session');
    assert.equal(session?.tasks?.[0].status, 'interrupted');
    assert.equal(session?.tasks?.[0].partialResult, 'Saved partial');
    assert.equal(session?.history.length, 1);
    assert.equal(session?.history[0].content, 'Saved partial');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setContextUsage persists per agent, independent of other agents, and can decrease', async () => {
  await withTempStorage(async (storage) => {
    const sessions = new SessionStore(storage);
    await sessions.create('session-1');
    await sessions.setContextUsage('session-1', 'agent-1', {
      totalTokens: 5000,
      modelContextWindow: 8000,
      observedAt: 1,
      threadRef: 'thread-a',
    });
    await sessions.setContextUsage('session-1', 'agent-2', {
      totalTokens: 100,
      modelContextWindow: 8000,
      observedAt: 2,
      threadRef: 'thread-b',
    });
    let session = await sessions.get('session-1');
    assert.equal(session?.contextUsage?.['agent-1'].totalTokens, 5000);
    assert.equal(session?.contextUsage?.['agent-2'].totalTokens, 100);

    // Compaction (or any later report) can lower it — never clamped/monotonic.
    await sessions.setContextUsage('session-1', 'agent-1', {
      totalTokens: 200,
      modelContextWindow: 8000,
      observedAt: 3,
      threadRef: 'thread-a',
    });
    session = await sessions.get('session-1');
    assert.equal(session?.contextUsage?.['agent-1'].totalTokens, 200);
    assert.equal(session?.contextUsage?.['agent-2'].totalTokens, 100);
  });
});
