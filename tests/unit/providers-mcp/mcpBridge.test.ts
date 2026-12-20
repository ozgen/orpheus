import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { on, once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { Readable } from 'node:stream';
import { resolveWindowsPipePath } from '../../../src/providers/mcp/mcpServerHost.ts';

const BRIDGE_PATH = join(import.meta.dirname, '../../../src/providers/mcp/mcpBridge.ts');

async function readUntil(stream: Readable, expected: string, signal: AbortSignal): Promise<string> {
  let received = '';
  for await (const [chunk] of on(stream, 'data', { signal, close: ['end', 'close'] })) {
    received += chunk.toString('utf8');
    if (received.includes(expected)) return received;
  }
  throw new Error(`Stream closed before receiving ${JSON.stringify(expected)}`);
}

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-bridge-'));
  const socketPath =
    process.platform === 'win32' ? resolveWindowsPipePath('bridge-test') : join(dir, 'm.sock');
  const sockets = new Set<Socket>();
  const children: { child: ChildProcessWithoutNullStreams; closed: Promise<unknown[]> }[] = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  t.after(async () => {
    try {
      for (const { child, closed } of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        await closed;
      }
    } finally {
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  });
  const listening = once(server, 'listening', { signal: t.signal });
  server.listen(socketPath);
  await listening;
  function track(child: ChildProcessWithoutNullStreams) {
    const closed = once(child, 'close');
    void closed.catch(() => {});
    children.push({ child, closed });
    return { child, closed };
  }
  async function connectBridge() {
    const connected = once(server, 'connection', { signal: t.signal });
    const bridge = track(
      spawn(process.execPath, ['--experimental-strip-types', BRIDGE_PATH, socketPath], {
        env: { ...process.env, ORPHEUS_MCP_TOKEN: 'secret-token' },
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    );
    const [socket] = (await connected) as [Socket];
    assert.equal(await readUntil(socket, '\n', t.signal), 'secret-token\n');
    return { ...bridge, socket };
  }
  return { server, socketPath, track, connectBridge };
}

test('sends the token first, then relays stdin bytes to the socket verbatim', async (t) => {
  const { connectBridge } = await setup(t);
  const { child, socket } = await connectBridge();
  const received = readUntil(socket, '\n', t.signal);
  child.stdin.write('hello-from-stdin\n');
  assert.equal(await received, 'hello-from-stdin\n');
});

test('relays socket bytes back to its own stdout verbatim', async (t) => {
  const { connectBridge } = await setup(t);
  const { child, socket } = await connectBridge();
  const received = readUntil(child.stdout, '\n', t.signal);
  socket.write('reply-from-server\n');
  assert.equal(await received, 'reply-from-server\n');
});

test('exits when its own stdin reaches EOF', async (t) => {
  const { connectBridge } = await setup(t);
  const { child, closed } = await connectBridge();
  child.stdin.end();
  assert.deepEqual(await closed, [0, null]);
});

test('exits when the socket closes from the server side', async (t) => {
  const { connectBridge } = await setup(t);
  const { socket, closed } = await connectBridge();
  socket.destroy();
  assert.deepEqual(await closed, [0, null]);
});

test('exits on SIGTERM with native platform termination semantics', async (t) => {
  const { connectBridge } = await setup(t);
  const { child, closed } = await connectBridge();
  child.kill('SIGTERM');
  assert.deepEqual(await closed, process.platform === 'win32' ? [null, 'SIGTERM'] : [0, null]);
});

// The parent owns stdin, so killing it must also terminate the bridge.
test('does not orphan when its own parent is hard-killed', async (t) => {
  const { server, socketPath, track } = await setup(t);
  const connected = once(server, 'connection', { signal: t.signal });
  const wrapperScript = `
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ${JSON.stringify([
      '--experimental-strip-types',
      BRIDGE_PATH,
      socketPath,
    ])}, { env: { ...process.env, ORPHEUS_MCP_TOKEN: 'secret-token' }, stdio: ['pipe', 'ignore', 'ignore'] });
    console.log('BRIDGE_PID=' + child.pid);
  `;
  const { child: wrapper, closed } = track(
    spawn(process.execPath, ['-e', wrapperScript], { stdio: ['pipe', 'pipe', 'pipe'] }),
  );
  const output = await readUntil(wrapper.stdout, '\n', t.signal);
  const bridgePid = Number(/BRIDGE_PID=(\d+)/.exec(output)?.[1]);
  assert.ok(bridgePid > 0);
  t.after(() => {
    try {
      process.kill(bridgePid, 'SIGKILL');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  });
  const [socket] = (await connected) as [Socket];
  await readUntil(socket, '\n', t.signal);
  const disconnected = once(socket, 'close', { signal: t.signal });
  wrapper.kill('SIGKILL');
  await closed;
  await disconnected;
  const deadline = Date.now() + 5000;
  while (true) {
    try {
      process.kill(bridgePid, 0);
      // Linux can retain an exited orphan as a zombie until init reaps it.
      if (process.platform === 'linux') {
        const status = await readFile(`/proc/${bridgePid}/stat`, 'utf8');
        if (status.slice(status.lastIndexOf(')') + 2).startsWith('Z')) return;
      }
    } catch (error) {
      if (['ESRCH', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
      throw error;
    }
    assert.ok(Date.now() < deadline, 'the bridge process must not survive as an orphan');
    await setTimeout(10, undefined, { signal: t.signal });
  }
});
