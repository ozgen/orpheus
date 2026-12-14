import type { Socket } from 'node:net';

export interface MinimalTransport {
  start(): Promise<void>;
  send(message: unknown): Promise<void>;
  close(): Promise<void>;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: unknown) => void;
}

// Only authenticated sockets may carry this newline-delimited JSON protocol.
export class SocketTransport implements MinimalTransport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: unknown) => void;

  private buffer = '';
  private readonly socket: Socket;
  private readonly initialData?: string;

  // initialData retains traffic received with the auth preamble.
  // Replay after the SDK assigns onmessage, so early messages are not lost.
  constructor(socket: Socket, initialData?: string) {
    this.socket = socket;
    this.initialData = initialData;
  }

  async start(): Promise<void> {
    this.socket.setEncoding('utf8');
    this.socket.on('data', (chunk: string) => this.handleData(chunk));
    this.socket.on('close', () => this.onclose?.());
    this.socket.on('error', (error: Error) => this.onerror?.(error));
    if (this.initialData) this.handleData(this.initialData);
  }

  async send(message: unknown): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.socket.write(JSON.stringify(message) + '\n', (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  async close(): Promise<void> {
    this.socket.end();
  }

  private handleData(chunk: string): void {
    this.buffer += chunk;
    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line.trim()) continue;
      try {
        this.onmessage?.(JSON.parse(line));
      } catch (error) {
        // Malformed JSON is fatal here; onerror alone would leave the connection open.
        this.onerror?.(error as Error);
        this.socket.destroy();
        return;
      }
    }
  }
}
