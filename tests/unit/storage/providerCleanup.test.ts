import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stopProviderProcess } from '../../../src/providers/processCleanup.ts';
import { ExecutionOwnership } from '../../../src/storage/executionOwnership.ts';

test('controlled runtime shutdown reaps the process group before ownership release', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-runtime-release-'));
  const owner = ExecutionOwnership.acquire(dir, 'boot')!;
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await once(child, 'spawn');
    owner.onCleanup(() => stopProviderProcess(child));
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    assert.equal(await owner.close(), true);
    assert.ok(child.exitCode !== null || child.signalCode !== null);
    const next = ExecutionOwnership.acquire(dir, 'boot')!;
    assert.ok(next);
    await next.close();
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});
test('failed cleanup after initialization or cancellation keeps the generation reserved', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-failed-cleanup-'));
  try {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    let attempted = 0;
    owner.onCleanup(async () => {
      attempted++;
      throw new Error('tree termination failed');
    });
    owner.onCleanup(async () => {
      attempted++;
    });
    assert.equal(await owner.close(), false);
    assert.equal(attempted, 2);
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'POSIX runtime shutdown terminates a surviving descendant in its owned group',
  {
    skip:
      process.platform === 'win32'
        ? 'POSIX process-group assertion; native Windows tree test is separate'
        : false,
  },
  async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `const {spawn}=require('node:child_process');const descendant=spawn(process.execPath,['-e','setInterval(() => {},1000)'],{stdio:'ignore'});console.log(descendant.pid);setInterval(() => {},1000);`,
      ],
      { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let pid: number | undefined;
    try {
      const [data] = await once(child.stdout!, 'data');
      pid = Number(String(data).trim());
      assert.ok(pid > 0);
      await stopProviderProcess(child);
      // The runtime has been reaped; descendants received the same non-ignorable group signal.
      assert.ok(child.exitCode !== null || child.signalCode !== null);
      let alive = true;
      for (let i = 0; i < 100; i++) {
        try {
          process.kill(pid, 0);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
            alive = false;
            break;
          }
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(alive, false);
    } finally {
      if (child.exitCode === null && child.signalCode === null) await stopProviderProcess(child);
    }
  },
);
