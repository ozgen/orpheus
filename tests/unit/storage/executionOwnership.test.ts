import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ExecutionOwnership, nativeBootIdentity } from '../../../src/storage/executionOwnership.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-owner-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test('native boot identity is stable across independent reads', () => {
  assert.ok(nativeBootIdentity());
  assert.equal(nativeBootIdentity(), nativeBootIdentity());
});
test('exclusive owner gates recovery; clean release fences old callbacks', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    const sessions = new SessionStore(owner.guard(new FileStorage(dir)));
    await sessions.create('s');
    await sessions.saveTask('s', {
      id: 't',
      agentId: 'a',
      agentAlias: 'a',
      description: 'test',
      status: 'running',
      partialResult: '',
      startedAt: 'now',
    });
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    assert.equal((await sessions.getTask('s', 't'))?.status, 'running');
    assert.equal(await owner.close(), true);
    const next = ExecutionOwnership.acquire(dir, 'boot')!;
    await assert.rejects(
      sessions.appendHistory('s', {
        agentId: 'a',
        role: 'user',
        content: 'stale',
        timestamp: 'now',
      }),
      /stopping/,
    );
    assert.equal(await owner.close(), true);
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    const reopened = new SessionStore(next.guard(new FileStorage(dir)));
    await reopened.recoverInterruptedTasks();
    assert.equal((await reopened.getTask('s', 't'))?.status, 'interrupted');
    await next.close();
  }));
test('release waits for persistent writes and denies late secret/grant writes', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    let finish!: () => void;
    const pending = owner.mutate(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await Promise.resolve();
    const close = owner.close();
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    await assert.rejects(
      owner.mutate(async () => {}),
      /stopping/,
    );
    finish();
    await pending;
    await close;
    const next = ExecutionOwnership.acquire(dir, 'boot')!;
    assert.ok(next);
    await next.close();
  }));
test('uncertain provider cleanup retains ownership until a different verified boot', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    owner.onCleanup(async () => {
      throw new Error('Unverified cleanup');
    });
    assert.equal(await owner.close(), false);
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    const next = ExecutionOwnership.acquire(dir, 'next-boot')!;
    assert.ok(next);
    await next.close();
  }));
test('PID reuse never permits takeover', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    const epoch = (await readdir(join(dir, 'execution-ownership')))[0];
    await writeFile(
      join(dir, 'execution-ownership', epoch, '0', 'owner.json'),
      JSON.stringify({ pid: process.pid + 1000000, token: 'different' }),
    );
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    await owner.close();
  }));
test('simultaneous processes have one owner; a killed owner cannot be recovered in the same boot', () =>
  fixture(async (dir) => {
    const children = Array.from({ length: 4 }, () =>
      spawn(
        process.execPath,
        [
          '--experimental-strip-types',
          fileURLToPath(new URL('../../fixtures/ownership/claim.ts', import.meta.url)),
          dir,
          'boot',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      ),
    );
    try {
      const outcomes = await Promise.all(
        children.map(
          (child) =>
            new Promise<boolean>((resolve, reject) => {
              child.once('error', reject);
              child.stdout.once('data', () => resolve(true));
              child.once('exit', (code) => {
                if (code === 2) resolve(false);
                else if (code !== 0) reject(new Error(`child exited ${code}`));
              });
            }),
        ),
      );
      assert.equal(outcomes.filter(Boolean).length, 1);
      const winner = children[outcomes.indexOf(true)];
      const exited = once(winner, 'exit');
      winner.kill('SIGKILL');
      await exited;
      assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
      const next = ExecutionOwnership.acquire(dir, 'next-boot')!;
      assert.ok(next);
      await next.close();
    } finally {
      for (const child of children)
        if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  }));

test('one owner preserves concurrent history and claims a queued task exactly once', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    try {
      const sessions = new SessionStore(owner.guard(new FileStorage(dir)));
      await sessions.create('s');
      await Promise.all(
        ['one', 'two'].map((content) =>
          sessions.appendHistory('s', { agentId: 'a', role: 'user', content, timestamp: 'now' }),
        ),
      );
      assert.equal((await sessions.get('s'))?.history.length, 2);
      await sessions.enqueue('s', {
        id: 'queued',
        agentId: 'a',
        agentAlias: 'a',
        description: 'test',
        status: 'queued',
        partialResult: '',
        startedAt: 'now',
      });
      const claims = await Promise.all([
        sessions.claimNextQueuedTask('s', 'a'),
        sessions.claimNextQueuedTask('s', 'a'),
      ]);
      assert.equal(claims.filter(Boolean).length, 1);
      assert.equal(claims.find(Boolean)?.id, 'queued');
    } finally {
      await owner.close();
    }
  }));

test('surviving fixture descendants do not permit takeover after host crash', () =>
  fixture(async (dir) => {
    const child = spawn(
      process.execPath,
      [
        '--experimental-strip-types',
        fileURLToPath(new URL('../../fixtures/ownership/claim.ts', import.meta.url)),
        dir,
        'boot',
        'survivor',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let survivor: number | undefined;
    try {
      const [data] = await once(child.stdout, 'data');
      survivor = Number(String(data).trim());
      assert.ok(survivor > 0);
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
      assert.doesNotThrow(() => process.kill(survivor!, 0));
      assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    } finally {
      if (survivor) process.kill(survivor, 'SIGKILL');
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  }));

test('a graceful process release admits a successor in the same boot', () =>
  fixture(async (dir) => {
    const child = spawn(
      process.execPath,
      [
        '--experimental-strip-types',
        fileURLToPath(new URL('../../fixtures/ownership/claim.ts', import.meta.url)),
        dir,
        'boot',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    try {
      await once(child.stdout, 'data');
      assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
      const exited = once(child, 'exit');
      child.stdin.write('close');
      await exited;
      assert.equal(child.exitCode, 0);
      const next = ExecutionOwnership.acquire(dir, 'boot')!;
      assert.ok(next);
      await next.close();
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  }));

test('completed short commands and failed initialization do not poison graceful release', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    await owner.operation(async () => 'status');
    await owner.operation(async () => 'quota');
    await assert.rejects(
      owner.operation(async () => {
        throw new Error('spawn failed');
      }),
      /spawn failed/,
    );
    assert.equal(await owner.close(), true);
    const next = ExecutionOwnership.acquire(dir, 'boot')!;
    assert.ok(next);
    await next.close();
  }));
test('deactivation cancels operations, waits for completion and awaits runtime cleanup before release', () =>
  fixture(async (dir) => {
    const owner = ExecutionOwnership.acquire(dir, 'boot')!;
    let finish!: () => void, finishCleanup!: () => void;
    let cleaned = false;
    const work = owner.operation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await Promise.resolve();
    owner.onStop(() => finish());
    owner.onCleanup(
      () =>
        new Promise<void>((resolve) => {
          finishCleanup = () => {
            cleaned = true;
            resolve();
          };
        }),
    );
    const close = owner.close();
    await work;
    while (!finishCleanup) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ExecutionOwnership.acquire(dir, 'boot'), undefined);
    await assert.rejects(
      owner.operation(async () => {}),
      /stopping/,
    );
    finishCleanup();
    assert.equal(await close, true);
    assert.ok(cleaned);
    const next = ExecutionOwnership.acquire(dir, 'boot')!;
    assert.ok(next);
    await next.close();
  }));
