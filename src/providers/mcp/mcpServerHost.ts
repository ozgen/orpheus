import { createServer, type Server as NetServer, type Socket } from 'node:net';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Server as McpSdkServer } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { SocketTransport } from './socketTransport.ts';
import {
  ORPHEUS_MCP_TOOLS,
  handleOrpheusMcpToolCall,
  type McpToolDeps,
} from './orpheusMcpTools.ts';

export interface McpServerHost {
  isConnected?(): boolean;
  // Restart rotates the authentication token.
  start(): Promise<{ ipcPath: string; token: string }>;
  // Closing live connections also terminates their bridge processes.
  stop(): Promise<void>;
}

// macOS/BSD allow 103 path bytes plus a null terminator; Linux allows 107.
// Use the smaller bound for portability.
const MAX_UNIX_SOCKET_PATH_BYTES = 103;

// A fresh private directory isolates each account connection while keeping paths short.
async function createPrivateSocketDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-mcp-'));
  await chmod(dir, 0o700);
  return dir;
}

export function resolveWindowsPipePath(accountId: string): string {
  return `\\\\.\\pipe\\orpheus-mcp-${accountId}-${randomBytes(4).toString('hex')}`;
}

export function assertUnixSocketPathFits(ipcPath: string): void {
  const bytes = Buffer.byteLength(ipcPath, 'utf8');
  if (bytes > MAX_UNIX_SOCKET_PATH_BYTES) {
    throw new Error(
      `Unix domain socket path is ${bytes} bytes, exceeding the ${MAX_UNIX_SOCKET_PATH_BYTES}-byte limit: ${ipcPath}`,
    );
  }
}

const MAX_PREAMBLE_BYTES = 4096;

export function createMcpServerHost(
  accountId: string,
  _codexHome: string,
  toolDeps: McpToolDeps,
  log: (message: string) => void = () => {},
  boundThreadId?: string,
  onConnectionChange: () => void = () => {},
): McpServerHost {
  let listener: NetServer | undefined;
  let currentToken = '';
  let socketDir: string | undefined;
  const sockets = new Set<Socket>();
  const authenticated = new Set<Socket>();

  function handleConnection(socket: Socket): void {
    sockets.add(socket);
    socket.once('close', () => {
      sockets.delete(socket);
      if (authenticated.delete(socket)) onConnectionChange();
    });
    socket.once('error', () => {
      // Authenticated socket errors are reported by SocketTransport.
    });

    let preamble = '';
    const onPreambleData = (chunk: Buffer): void => {
      preamble += chunk.toString('utf8');
      const newlineIndex = preamble.indexOf('\n');
      if (newlineIndex < 0) {
        if (preamble.length > MAX_PREAMBLE_BYTES) socket.destroy();
        return;
      }
      socket.removeListener('data', onPreambleData);
      const token = preamble.slice(0, newlineIndex);
      const rest = preamble.slice(newlineIndex + 1);
      if (!constantTimeEqual(token, currentToken)) {
        log(`Orpheus MCP: rejected an unauthenticated connection for account ${accountId}`);
        socket.destroy();
        return;
      }
      authenticated.add(socket);
      onConnectionChange();
      void connectMcpServer(socket, rest);
    };
    socket.on('data', onPreambleData);
  }

  async function connectMcpServer(socket: Socket, initialData: string): Promise<void> {
    const transport = new SocketTransport(socket, initialData || undefined);
    const server = new McpSdkServer(
      { name: 'orpheus', version: '0.0.1' },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: ORPHEUS_MCP_TOOLS }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const meta = request.params._meta as { threadId?: unknown } | undefined;
      const threadId =
        boundThreadId ?? (typeof meta?.threadId === 'string' ? meta.threadId : undefined);
      // Exclude tool arguments from logs; they may contain private task text.
      log(`Orpheus MCP: received tools/call "${request.params.name}" for account ${accountId}`);
      const result = await handleOrpheusMcpToolCall(
        toolDeps,
        accountId,
        threadId,
        request.params.name,
        request.params.arguments,
      );
      const resultText =
        result.content[0] && 'text' in result.content[0] ? result.content[0].text : '';
      log(
        `Orpheus MCP: tools/call "${request.params.name}" for account ${accountId} ${result.isError ? `failed: ${resultText}` : 'succeeded'}`,
      );
      return result;
    });
    try {
      await server.connect(transport as unknown as Transport);
    } catch (error) {
      log(`Orpheus MCP: connection error for account ${accountId}: ${(error as Error).message}`);
      socket.destroy();
    }
  }

  async function stop(): Promise<void> {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
    authenticated.clear();
    const current = listener;
    listener = undefined;
    if (current) await new Promise<void>((resolve) => current.close(() => resolve()));
    const dir = socketDir;
    socketDir = undefined;
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }

  return {
    isConnected: () => authenticated.size > 0,
    async start() {
      await stop();
      currentToken = randomBytes(32).toString('hex');

      if (process.platform === 'win32') {
        const ipcPath = resolveWindowsPipePath(accountId);
        await bindListener(ipcPath);
        return { ipcPath, token: currentToken };
      }

      const dir = await createPrivateSocketDir();
      socketDir = dir;
      // The random directory provides uniqueness; keep the filename within the path limit.
      const ipcPath = join(dir, 'm.sock');
      assertUnixSocketPathFits(ipcPath);
      try {
        await bindListener(ipcPath);
      } catch (error) {
        socketDir = undefined;
        await rm(dir, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      await chmod(ipcPath, 0o600);
      return { ipcPath, token: currentToken };
    },
    stop,
  };

  function bindListener(ipcPath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const server = createServer((socket) => handleConnection(socket));
      server.once('error', reject);
      server.listen(ipcPath, () => {
        server.removeListener('error', reject);
        listener = server;
        resolve();
      });
    });
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
