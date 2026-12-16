import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';

export class JsonRpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(`Codex app-server error ${code}: ${message}`);
    this.code = code;
  }
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: unknown;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

interface JsonRpcSuccess {
  jsonrpc: '2.0';
  id: number;
  result: unknown;
}

interface JsonRpcFailure {
  jsonrpc: '2.0';
  id: number;
  error: { code: number; message: string; data?: unknown };
}

export interface ServerRequest {
  id: number | string;
  method: string;
  params?: unknown;
}

type IncomingMessage = JsonRpcSuccess | JsonRpcFailure | JsonRpcNotification | ServerRequest;

interface PendingRequest {
  steeringText?: string;
  timer?: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

// App-server stdio uses NDJSON; notifications are emitted by method name.
export class JsonRpcClient extends EventEmitter {
  requestTimeoutMs = 0;
  private child: ChildProcessWithoutNullStreams | undefined;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private disconnected = false;
  private exited: Promise<void> = Promise.resolve();

  spawn(command: string, args: string[], env: NodeJS.ProcessEnv, cwd?: string): void {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env, cwd });
    this.child = child;
    this.exited = new Promise((resolve) => {
      child.once('close', () => resolve());
    });

    // Drain diagnostic output so a full stderr pipe cannot block the server.
    child.stderr.resume();
    child.stdin.on('error', (err) => this.rejectAllPending(err));
    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => this.handleLine(line));

    child.on('exit', (code, signal) => {
      this.rejectAllPending(new Error(`Codex app-server exited (code=${code}, signal=${signal})`));
      this.emit('disconnected', { code, signal });
    });

    child.on('error', (err) => {
      this.rejectAllPending(err);
      this.emit('disconnected', { error: err });
    });
  }

  private handleLine(line: string): void {
    if (!line.trim()) return;
    let message: IncomingMessage;
    try {
      message = JSON.parse(line) as IncomingMessage;
    } catch {
      this.emit(
        'protocolError',
        new Error(`Received non-JSON line from Codex app-server: ${line}`),
      );
      return;
    }

    if ('id' in message && 'method' in message) {
      this.emit('serverRequest', message);
      return;
    }

    if ('id' in message && typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (pending.timer) clearTimeout(pending.timer);
      if (pending.steeringText !== undefined) {
        const trace =
          'error' in message
            ? {
                id: message.id,
                error: {
                  code: message.error.code,
                  message: message.error.message
                    .split(pending.steeringText)
                    .join('[redacted]')
                    .slice(0, 500),
                },
              }
            : {
                id: message.id,
                result: { turnId: (message.result as { turnId?: string } | null)?.turnId },
              };
        this.emit('steeringRpc', { direction: 'response', ...trace });
      }
      if ('error' in message) {
        pending.reject(new JsonRpcError(message.error.code, message.error.message));
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if ('method' in message) {
      this.emit(message.method, message.params);
      this.emit('notification', message);
    }
  }

  async request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.disconnected || !this.child) {
      throw new Error(`Cannot send "${method}": not connected to a Codex app-server process`);
    }
    const id = this.nextId++;
    const payload: JsonRpcRequest = { jsonrpc: '2.0', id, method, params };
    return new Promise<T>((resolve, reject) => {
      const pending: PendingRequest = { resolve: resolve as (value: unknown) => void, reject };
      if (this.requestTimeoutMs > 0)
        pending.timer = setTimeout(() => {
          this.rejectAllPending(new Error(`Codex protocol request timed out: ${method}`));
          this.child?.kill();
        }, this.requestTimeoutMs);
      if (method === 'turn/steer') {
        const input = params as {
          threadId: string;
          expectedTurnId: string;
          input: { type: string; text?: string; text_elements?: unknown[] }[];
        };
        pending.steeringText = input.input?.find((item) => item.type === 'text')?.text ?? '';
        this.emit('steeringRpc', {
          direction: 'request',
          jsonrpc: '2.0',
          id,
          method,
          params: {
            threadId: input.threadId,
            expectedTurnId: input.expectedTurnId,
            input: input.input?.map((item) => ({
              type: item.type,
              text: '[redacted]',
              text_elements: item.text_elements,
            })),
          },
        });
      }
      this.pending.set(id, pending);
      this.child!.stdin.write(`${JSON.stringify(payload)}\n`, (err) => {
        if (err) {
          if (pending.timer) clearTimeout(pending.timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.disconnected || !this.child) {
      throw new Error(
        `Cannot send notification "${method}": not connected to a Codex app-server process`,
      );
    }
    const payload: JsonRpcNotification = { jsonrpc: '2.0', method, params };
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  respond(id: number | string, result: unknown): void {
    if (this.disconnected || !this.child) throw new Error('Codex app-server disconnected');
    this.child.stdin.write(`${JSON.stringify({ id, result })}\n`);
  }

  rejectRequest(id: number | string): void {
    if (this.disconnected || !this.child) return;
    this.child.stdin.write(
      `${JSON.stringify({ id, error: { code: -32601, message: 'Unsupported server request' } })}\n`,
    );
  }

  private rejectAllPending(err: Error): void {
    this.disconnected = true;
    for (const pending of this.pending.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(err);
    }
    this.pending.clear();
  }

  dispose(): void {
    this.rejectAllPending(new Error('Codex app-server disposed'));
    this.child?.kill();
  }

  async close(): Promise<void> {
    this.dispose();
    await this.exited;
  }
}
