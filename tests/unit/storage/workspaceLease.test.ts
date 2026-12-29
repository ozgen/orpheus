import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';

async function setup(t: import('node:test').TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-handoff-'));
  // Keep the real file notification and replace only the OS bind for restricted hosts.
  let occupied = false;
  const { WorkspaceLease, claimWorkspace } = await loadHostModule<
    typeof import('../../../src/storage/workspaceLease.ts')
  >(
    fileURLToPath(new URL('../../../src/storage/workspaceLease.ts', import.meta.url)),
    {},
    {
      'node:net': {
        createServer: () =>
          Object.assign(new EventEmitter(), {
            listen(this: EventEmitter, _opts: unknown, ready: () => void) {
              if (occupied) this.emit('error', Object.assign(new Error(), { code: 'EADDRINUSE' }));
              else {
                occupied = true;
                ready();
              }
            },
            unref() {},
            close() {
              assert.ok(occupied);
              occupied = false;
            },
          }),
      },
    },
  );
  const start = async () => {
    const lease = new WorkspaceLease(root, await claimWorkspace(root));
    t.after(() => lease.dispose());
    return lease;
  };
  t.after(() => rm(root, { recursive: true, force: true }));
  return { start };
}

test('switching releases the writer, fences stale callbacks and reconciles once on return', async (t) => {
  const { start } = await setup(t);
  const a = await start();
  let resumed = 0;
  a.listen(
    () => true,
    async () => {
      resumed++;
    },
  );
  await a.run(async () => {
    a.releaseWhenIdle();
    assert.ok(a.owned);
    await a.storage.write('thread', 'first');
  });
  assert.equal(a.owned, false);
  const b = await start();
  b.listen(
    () => true,
    async () => {},
  );
  await b.storage.write('thread', 'second');
  await assert.rejects(a.storage.write('thread', 'stale'), /Another VS Code window/);
  await assert.rejects(a.storage.remove('thread'), /Another VS Code window/);
  const read = () => a.run(() => a.storage.read('thread'));
  assert.deepEqual(await Promise.all([read(), read()]), ['second', 'second']);
  assert.equal(resumed, 1);
  assert.equal(b.owned, false);
});

test('a running task keeps the writer even after the chat is hidden', async (t) => {
  const { start } = await setup(t);
  const a = await start();
  let running = true;
  a.listen(
    () => !running,
    async () => {},
  );
  a.releaseWhenIdle();
  await assert.rejects(start(), /Another VS Code window/);
  assert.ok(a.owned);
  running = false;
  for (let i = 0; i < 30 && a.owned; i++) await delay(20);
  assert.equal(a.owned, false);
  const b = await start();
  assert.ok(b.owned);
});

test('closing during recovery lets the owner finish writes but rejects new foreground work', async (t) => {
  const { start } = await setup(t);
  const a = await start();
  const recovery = a.whileOwned(async () => {
    await Promise.resolve();
    await a.storage.write('bindings', 'recovered');
  });
  a.dispose();
  await recovery;
  assert.equal(await a.storage.read('bindings'), 'recovered');
  await assert.rejects(
    a.run(() => a.storage.write('bindings', 'late')),
    /Another VS Code window/,
  );
  assert.equal(await a.storage.read('bindings'), 'recovered');
});
