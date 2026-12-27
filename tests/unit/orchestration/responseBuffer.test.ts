import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ResponseBuffer } from '../../../src/orchestration/responseBuffer.ts';
import type { SessionTask } from '../../../src/sessions/sessions.types.ts';

test('stream batches updates, saves progress during provider silence and drains before finalization', async () => {
  const saved: string[] = [],
    frames: string[] = [];
  const task: SessionTask = {
    agentId: 'a',
    id: 't',
    description: 'test',
    status: 'running',
    startedAt: 'now',
    partialResult: '',
  };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let checkpoint!: () => void;
  const started = new Promise<void>((resolve) => {
    checkpoint = resolve;
  });
  const buffer = new ResponseBuffer(
    task,
    async (snapshot) => {
      saved.push(snapshot.partialResult);
      if (saved.length === 2) {
        checkpoint();
        await gate;
      }
    },
    (current) => frames.push(current.partialResult),
    (error) => assert.fail(String(error)),
  );
  await buffer.push({ type: 'delta', text: 'a' });
  await buffer.push({ type: 'delta', text: 'b' });
  await started;
  assert.deepEqual(frames, ['ab']);
  await buffer.push({ type: 'delta', text: 'c' });
  let closed = false;
  const closing = buffer.close().then(() => {
    closed = true;
  });
  await Promise.resolve();
  assert.equal(closed, false);
  release();
  await closing;
  assert.deepEqual(saved, ['a', 'ab']);
  assert.equal(task.partialResult, 'abc');
});
