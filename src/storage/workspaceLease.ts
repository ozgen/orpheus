import { randomUUID } from 'node:crypto';
import { watchFile, unwatchFile } from 'node:fs';
import type { Server } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { FileStorage } from './storage.ts';
import { acquireWindowOwnership } from './windowOwnership.ts';

const marker = 'history-handoff';
const unavailable =
  'Another VS Code window is using this workspace. Wait for its work to finish and try again.';

// The marker only asks an idle host to yield. Even after a request, a successful
// exclusive bind is the only way to become the writer.
export async function claimWorkspace(root: string) {
  const lock = await acquireWindowOwnership(root);
  if (lock) return lock;
  await new FileStorage(root).write(marker, randomUUID());
  for (let i = 0; i < 16; i++) {
    await delay(50);
    const next = await acquireWindowOwnership(root);
    if (next) return next;
  }
  throw new Error(unavailable);
}

export class WorkspaceLease {
  readonly storage: FileStorage;
  private readonly root: string;
  private lock?: Server;
  private pending?: Promise<void>;
  private users = 0;
  private stopped = false;
  private idle = () => false;
  private resume = async (): Promise<void> => {};

  constructor(root: string, lock: Server) {
    this.root = root;
    const guarded = this.whileOwned.bind(this);
    this.storage = new (class extends FileStorage {
      override write<T>(key: string, value: T) {
        return guarded(() => super.write(key, value));
      }
      override remove(key: string) {
        return guarded(() => super.remove(key));
      }
    })(root);
    this.lock = lock;
  }

  private requested = false;
  private retry?: NodeJS.Timeout;
  private readonly yieldIfIdle = (current: import('node:fs').Stats) => {
    if (current.nlink) this.releaseWhenIdle();
  };

  releaseWhenIdle() {
    if (!this.lock || this.stopped || this.retry) return;
    if (this.users) {
      this.requested = true;
      return;
    }
    if (this.pending || !this.idle()) {
      this.retry = setTimeout(() => {
        this.retry = undefined;
        this.releaseWhenIdle();
      }, 100);
      this.retry.unref();
      return;
    }
    this.lock.close();
    this.lock = undefined;
    this.unwatch();
  }

  private watch() {
    watchFile(
      join(this.root, marker + '.json'),
      { persistent: false, interval: 100 },
      this.yieldIfIdle,
    );
  }

  private unwatch() {
    unwatchFile(join(this.root, marker + '.json'), this.yieldIfIdle);
  }

  listen(idle: () => boolean, resume: () => Promise<void>) {
    if (this.stopped) return;
    this.idle = idle;
    this.resume = resume;
    this.watch();
  }

  dispose() {
    // Deactivation can still have outstanding callbacks. Leave release to host exit.
    this.stopped = true;
    clearTimeout(this.retry);
    this.unwatch();
  }

  private async reclaim() {
    const next = await claimWorkspace(this.root);
    if (this.stopped) {
      next.close();
      throw new Error(unavailable);
    }
    this.lock = next;
    try {
      await this.resume();
      this.watch();
    } catch (error) {
      this.lock = undefined;
      next.close();
      throw error;
    }
  }

  // Background callbacks must never reclaim a workspace on their own.
  hold() {
    // Already-started recovery can still write after disposal. The port stays
    // bound until host exit. Only run() may admit a new foreground operation.
    if (!this.lock) throw new Error(unavailable);
    this.users++;
    return {
      close: () => {
        if (--this.users === 0 && this.requested) {
          this.requested = false;
          this.releaseWhenIdle();
        }
      },
    };
  }

  async whileOwned<T>(action: () => Promise<T>): Promise<T> {
    const hold = this.hold();
    try {
      return await action();
    } finally {
      hold.close();
    }
  }

  async run<T>(action: () => Promise<T>): Promise<T> {
    if (this.stopped) throw new Error(unavailable);
    if (!this.lock || this.pending) {
      this.pending ??= this.reclaim().finally(() => {
        this.pending = undefined;
      });
      await this.pending;
      if (this.stopped) throw new Error(unavailable);
    }
    return this.whileOwned(action);
  }

  get owned() {
    return !!this.lock && !this.stopped;
  }
}
