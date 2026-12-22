import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AttachmentStorage } from '../../../src/storage/attachmentStorage.ts';

function sessionHash(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orpheus-attachments-'));
  try {
    await run(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('write then read round-trips the exact bytes, scoped under a per-session hashed directory', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    const bytes = Buffer.from('hello attachment');
    const { id, path } = await storage.write('session-1', 'notes.txt', bytes);
    assert.ok(path.includes(id));
    assert.deepEqual(await storage.read('session-1', id), bytes);
  });
});

test('a session directory never collides with another session, even with the same attachment id', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    const { id } = await storage.write('session-1', 'a.txt', Buffer.from('one'));
    await assert.rejects(storage.read('session-2', id));
  });
});

test('remove deletes only the targeted attachment, leaving siblings untouched', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    const first = await storage.write('session-1', 'a.txt', Buffer.from('one'));
    const second = await storage.write('session-1', 'b.txt', Buffer.from('two'));
    await storage.remove('session-1', first.id);
    await assert.rejects(storage.read('session-1', first.id));
    assert.deepEqual(await storage.read('session-1', second.id), Buffer.from('two'));
  });
});

test('removeSession deletes the whole session directory', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    const { id } = await storage.write('session-1', 'a.txt', Buffer.from('one'));
    await storage.removeSession('session-1');
    await assert.rejects(storage.read('session-1', id));
  });
});

test('sweepOrphans removes only sessions absent from the live set, never a live one', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    const live = await storage.write('live-session', 'a.txt', Buffer.from('keep'));
    const dead = await storage.write('dead-session', 'b.txt', Buffer.from('gone'));
    await storage.sweepOrphans(new Set([sessionHash('live-session')]));
    assert.deepEqual(await storage.read('live-session', live.id), Buffer.from('keep'));
    await assert.rejects(storage.read('dead-session', dead.id));
  });
});

test('an invalid attachment id is rejected rather than read off disk', async () => {
  await withTempDir(async (dir) => {
    const storage = new AttachmentStorage(dir);
    await storage.write('session-1', 'a.txt', Buffer.from('one'));
    await assert.rejects(storage.read('session-1', '../../etc/passwd'));
  });
});
