import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { FileStorage } from '../../src/storage/storage.ts';
import { acquire } from './mutex.mjs';

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), 'orpheus-coordination-'));
  const probe = createServer();
  await new Promise((resolve) => probe.listen({ host: '127.0.0.1', port: 0 }, resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const children = [];
  const storage = new FileStorage(directory);
  await storage.write('metadata', { count: 0, revoked: false, grants: [] });
  const launch = async () => {
    const child = fork(new URL('./worker.mjs', import.meta.url), [directory, String(port)], {
      execArgv: ['--experimental-strip-types'],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: tmpdir(),
        TMPDIR: tmpdir(),
      },
    });
    children.push(child);
    let next = 0;
    const pending = new Map();
    let ready;
    const started = new Promise((resolve) => {
      ready = resolve;
    });
    child.on('message', (message) => {
      if (message.ready) {
        ready();
        return;
      }
      const completion = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) completion.reject(new Error(message.error));
      else completion.resolve(message);
    });
    child.on('exit', (code) => {
      for (const waiter of pending.values()) waiter.reject(new Error(`worker exited ${code}`));
      pending.clear();
    });
    await started;
    return {
      request: (action, fields = {}) =>
        new Promise((resolve, reject) => {
          const id = ++next;
          pending.set(id, { resolve, reject });
          child.send({ action, id, ...fields });
        }),
      kill: async () => {
        const exited = once(child, 'exit');
        child.kill('SIGKILL');
        await exited;
      },
    };
  };
  try {
    await run({ directory, port, storage, launch });
  } finally {
    await Promise.all(
      children
        .filter((c) => c.exitCode === null && c.signalCode === null)
        .map(async (c) => {
          const exited = once(c, 'exit');
          c.kill('SIGKILL');
          await exited;
        }),
    );
    await rm(directory, { recursive: true, force: true });
  }
}
const options = { timeout: 15000 };
test(
  'two processes: exactly one short-gate owner; elapsed time does not permit takeover',
  options,
  () =>
    fixture(async ({ launch }) => {
      const a = await launch(),
        b = await launch();
      const held = await Promise.all([a.request('hold'), b.request('hold')]);
      assert.equal(held.filter((r) => r.held).length, 1);
      const [winner, loser] = held[0].held ? [a, b] : [b, a];
      await new Promise((r) => setTimeout(r, 50));
      assert.equal((await loser.request('hold')).held, false);
      await winner.request('release');
      assert.equal((await loser.request('hold')).held, true);
      await winner.request('release');
      assert.equal(
        (await winner.request('hold')).held,
        false,
        'stale release must not close successor handle',
      );
    }),
);
test(
  'two processes: complete read/update/replace sections preserve 60 updates and revocation',
  options,
  () =>
    fixture(async ({ launch, storage }) => {
      const a = await launch(),
        b = await launch();
      await Promise.all([
        a.request('mutate', { count: 30, revoke: true }),
        b.request('mutate', { count: 30, grant: 'synthetic-new-grant' }),
      ]);
      const value = await storage.read('metadata');
      assert.equal(value.count, 60);
      assert.equal(value.revoked, true);
      assert.equal(value.grants.length, 30);
    }),
);
for (const commit of [false, true])
  test(
    `two processes: killed metadata writer recovers without stale-file deletion (published=${commit})`,
    options,
    () =>
      fixture(async ({ launch, storage }) => {
        const a = await launch(),
          b = await launch();
        await a.request('publish', { commit });
        await a.kill();
        await b.request('mutate', { count: 1 });
        assert.equal((await storage.read('metadata')).count, commit ? 11 : 1);
      }),
  );
test(
  'two processes: independent conversations remain owned and each can run two independent agents',
  options,
  () =>
    fixture(async ({ launch }) => {
      const a = await launch(),
        b = await launch();
      const claimed = await Promise.all([
        a.request('own', { conversation: 'a' }),
        b.request('own', { conversation: 'b' }),
      ]);
      assert.ok(claimed.every((r) => r.owned));
      const agents = await Promise.all([a.request('agents'), b.request('agents')]);
      assert.deepEqual(
        agents.map((r) => r.maximum),
        [2, 2],
      );
    }),
);
test(
  'two processes: same conversation is read only in follower; clean handoff fences old callbacks',
  options,
  () =>
    fixture(async ({ launch }) => {
      const a = await launch(),
        b = await launch();
      assert.equal((await a.request('own', { conversation: 'same' })).owned, true);
      assert.equal((await b.request('own', { conversation: 'same' })).owned, false);
      assert.ok((await b.request('view', { conversation: 'same' })).value.owner);
      assert.equal((await b.request('write')).denied, true);
      await a.request('closeConversation');
      assert.equal((await b.request('own', { conversation: 'same' })).owned, true);
      assert.equal((await a.request('staleWrite')).fenced, true);
      await a.request('closeConversation');
      assert.equal((await b.request('write')).written, true);
    }),
);
test(
  'two processes: metadata gate release on death does not reclaim uncertain conversation execution',
  options,
  () =>
    fixture(async ({ launch }) => {
      const a = await launch(),
        b = await launch();
      await a.request('own', { conversation: 'crashed' });
      await a.request('hold');
      await a.kill();
      assert.equal((await b.request('hold')).held, true);
      assert.equal((await b.request('own', { conversation: 'crashed' })).owned, false);
    }),
);
test('foreign endpoint collision fails closed; no alternate endpoint is guessed', options, () =>
  fixture(async ({ port, launch }) => {
    const foreign = await acquire(port);
    try {
      const a = await launch(),
        b = await launch();
      assert.equal((await a.request('hold')).held, false);
      assert.equal((await b.request('hold')).held, false);
    } finally {
      await foreign.release();
    }
  }),
);
