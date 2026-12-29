import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createServer, type Server } from 'node:net';
import { acquireWindowOwnership } from '../../../src/storage/windowOwnership.ts';

const close = (server: Server) =>
  new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );

async function ownerProcess(directory: string) {
  const child = fork(
    fileURLToPath(new URL('../../fixtures/ownership/windowOwner.ts', import.meta.url)),
    [directory],
    {
      execArgv: ['--experimental-strip-types'],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    },
  );
  const [message] = await once(child, 'message');
  assert.equal(message.error, undefined);
  return { child, owned: message.owned as boolean };
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
}

test('canonical storage aliases exclude each other and release permits a new owner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-window-owner-'));
  let first: Server | undefined;
  let next: Server | undefined;
  try {
    const directory = join(root, 'storage');
    first = await acquireWindowOwnership(directory);
    assert.ok(first);
    await symlink(
      directory,
      join(root, 'alias'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    assert.equal(await acquireWindowOwnership(join(root, 'alias')), undefined);
    await close(first);
    first = undefined;
    next = await acquireWindowOwnership(directory);
    assert.ok(next);
  } finally {
    if (first) await close(first);
    if (next) await close(next);
    await rm(root, { recursive: true, force: true });
  }
});

test('simultaneous processes elect one owner; a killed owner needs no stale-file cleanup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-window-crash-'));
  const children: ChildProcess[] = [];
  let recovered: Server | undefined;
  try {
    const claims = await Promise.all([ownerProcess(root), ownerProcess(root)]);
    children.push(...claims.map((claim) => claim.child));
    assert.equal(claims.filter((claim) => claim.owned).length, 1);
    assert.equal(await acquireWindowOwnership(root), undefined);
    await stop(claims.find((claim) => claim.owned)!.child);
    recovered = await acquireWindowOwnership(root);
    assert.ok(recovered);
  } finally {
    await Promise.all(children.map(stop));
    if (recovered) await close(recovered);
    await rm(root, { recursive: true, force: true });
  }
});

test('an unrelated listener blocks ownership without selecting another port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-window-foreign-'));
  let first: Server | undefined;
  const foreign = createServer((socket) => socket.destroy());
  try {
    first = await acquireWindowOwnership(root);
    assert.ok(first);
    const port = (first.address() as { port: number }).port;
    await close(first);
    first = undefined;
    await new Promise<void>((resolve, reject) => {
      foreign.once('error', reject);
      foreign.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
    assert.equal(await acquireWindowOwnership(root), undefined);
  } finally {
    if (first) await close(first);
    if (foreign.listening) await close(foreign);
    await rm(root, { recursive: true, force: true });
  }
});

test('two host processes can own different workspaces under one profile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orpheus-windows-'));
  const children: ChildProcess[] = [];
  try {
    for (const [folder, expected] of [
      ['a', true],
      ['b', true],
      ['a', false],
    ] as const) {
      const child = await ownerProcess(join(root, 'workspaces', folder));
      children.push(child.child);
      assert.equal(child.owned, expected);
    }
  } finally {
    await Promise.all(children.map(stop));
    await rm(root, { recursive: true, force: true });
  }
});
