import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRIDGE_PATH = join(import.meta.dirname, '../../../src/providers/mcp/mcpBridge.ts');

async function startRawSocketServer(socketPath: string): Promise<{
  server: Server;
  received: () => string;
  stop: () => Promise<void>;
}> {
  let received = '';
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('data', (chunk) => {
      received += chunk.toString('utf8');
    });
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  return {
    server,
    received: () => received,
    // Server.close waits for accepted connections; destroy them before awaiting it.
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function spawnBridge(socketPath: string, token: string): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, ['--experimental-strip-types', BRIDGE_PATH, socketPath], {
    env: { ...process.env, ORPHEUS_MCP_TOKEN: token },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-bridge-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('sends the token first, then relays stdin bytes to the socket verbatim', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    const { received, stop } = await startRawSocketServer(socketPath);
    const bridge = spawnBridge(socketPath, 'secret-token');
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      bridge.stdin.write('hello-from-stdin\n');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(received(), 'secret-token\nhello-from-stdin\n');
    } finally {
      bridge.kill('SIGKILL');
      await stop();
    }
  });
});

test('relays socket bytes back to its own stdout verbatim', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    let serverSocket: import('node:net').Socket | undefined;
    const server = createServer((socket) => {
      serverSocket = socket;
    });
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
    const bridge = spawnBridge(socketPath, 'secret-token');
    let stdoutData = '';
    bridge.stdout.on('data', (chunk) => {
      stdoutData += chunk.toString('utf8');
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      serverSocket?.write('reply-from-server\n');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(stdoutData, 'reply-from-server\n');
    } finally {
      bridge.kill('SIGKILL');
      // Server.close waits for accepted connections; destroy them before awaiting it.
      serverSocket?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test('exits when its own stdin reaches EOF', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    const { stop } = await startRawSocketServer(socketPath);
    const bridge = spawnBridge(socketPath, 'secret-token');
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const exited = new Promise<number | null>((resolve) =>
        bridge.once('exit', (code) => resolve(code)),
      );
      bridge.stdin.end();
      const code = await exited;
      assert.equal(code, 0);
    } finally {
      await stop();
    }
  });
});

test('exits when the socket closes from the server side', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    let serverSocket: import('node:net').Socket | undefined;
    const server = createServer((socket) => {
      serverSocket = socket;
    });
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
    const bridge = spawnBridge(socketPath, 'secret-token');
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const exited = new Promise<number | null>((resolve) =>
        bridge.once('exit', (code) => resolve(code)),
      );
      serverSocket?.destroy();
      const code = await exited;
      assert.equal(code, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test('exits on SIGTERM', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    const { stop } = await startRawSocketServer(socketPath);
    const bridge = spawnBridge(socketPath, 'secret-token');
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const exited = new Promise<number | null>((resolve) =>
        bridge.once('exit', (code) => resolve(code)),
      );
      bridge.kill('SIGTERM');
      const code = await exited;
      assert.equal(code, 0);
    } finally {
      await stop();
    }
  });
});

// Kill an intermediate parent to verify that stdin EOF terminates the bridge.
test('does not orphan when its own parent is hard-killed (SIGKILL), unlike the spike finding', async () => {
  await withTempDir(async (dir) => {
    const socketPath = join(dir, 'mcp.sock');
    const { stop } = await startRawSocketServer(socketPath);
    const wrapperScript = `
      const { spawn } = require('node:child_process');
      const child = spawn(process.execPath, ${JSON.stringify([
        '--experimental-strip-types',
        BRIDGE_PATH,
        socketPath,
      ])}, { env: { ...process.env, ORPHEUS_MCP_TOKEN: 'secret-token' }, stdio: ['pipe', 'ignore', 'ignore'] });
      console.log('BRIDGE_PID=' + child.pid);
    `;
    const wrapper = spawn(process.execPath, ['-e', wrapperScript], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let bridgePid: number | undefined;
    await new Promise<void>((resolve) => {
      wrapper.stdout.on('data', (chunk) => {
        const match = chunk.toString('utf8').match(/BRIDGE_PID=(\d+)/);
        if (match) {
          bridgePid = Number(match[1]);
          resolve();
        }
      });
    });
    assert.ok(bridgePid);
    try {
      wrapper.kill('SIGKILL');
      // Allow stdin EOF to reach the bridge after its parent exits.
      await new Promise((resolve) => setTimeout(resolve, 500));
      let stillAlive = true;
      try {
        process.kill(bridgePid!, 0);
      } catch {
        stillAlive = false;
      }
      assert.equal(stillAlive, false, 'the bridge process must not survive as an orphan');
    } finally {
      try {
        process.kill(bridgePid!, 'SIGKILL');
      } catch {
        /* Already exited. */
      }
      await stop();
    }
  });
});
