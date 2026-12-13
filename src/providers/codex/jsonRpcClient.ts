import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';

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

type IncomingMessage = JsonRpcSuccess | JsonRpcFailure | JsonRpcNotification;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

/**
 * Spawns a process and speaks JSON-RPC 2.0 over NDJSON-framed stdio, per
 * learn.chatgpt.com/docs/app-server ("stdio: newline-delimited JSON (JSONL)").
 * Notifications are re-emitted by method name; the caller never needs to know
 * about request/response correlation to observe a stream.
 */
export class JsonRpcClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | undefined;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private disconnected = false;

  spawn(command: string, args: string[], env: NodeJS.ProcessEnv): void {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env });
    this.child = child;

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

    if ('id' in message && typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if ('error' in message) {
        pending.reject(
          new Error(`Codex app-server error ${message.error.code}: ${message.error.message}`),
        );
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
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.child!.stdin.write(`${JSON.stringify(payload)}\n`, (err) => {
        if (err) {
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

  private rejectAllPending(err: Error): void {
    this.disconnected = true;
    for (const pending of this.pending.values()) {
      pending.reject(err);
    }
    this.pending.clear();
  }

  dispose(): void {
    this.child?.kill();
  }
}
