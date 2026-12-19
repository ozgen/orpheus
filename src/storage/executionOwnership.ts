import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import type { Storage } from './storage.types.ts';

export const INACTIVE_REASON =
  'Orpheus is inactive: another window owns this shared storage, or a previous owner did not verify cleanup. Close the owning window and reload this window. After an unclean shutdown, restart the OS. Ownership is never transferred by timeout or PID checks.';

export function nativeBootIdentity(): string {
  if (process.platform === 'linux')
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  if (process.platform === 'darwin')
    return execFileSync('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'], {
      encoding: 'utf8',
      timeout: 5000,
    }).trim();
  if (process.platform === 'win32')
    return execFileSync(
      join(process.env.SystemRoot ?? '', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "(Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('o')",
      ],
      { encoding: 'utf8', timeout: 10000, windowsHide: true },
    ).trim();
  throw new Error('Unsupported execution ownership platform');
}

// Append-only generations avoid deleting or releasing a successor's reservation.
export class ExecutionOwnership {
  private closing = false;
  private uncertain = false;
  private readonly operations = new Set<Promise<unknown>>();
  private readonly stoppers: Array<() => void> = [];
  private readonly cleanup: Array<() => Promise<void>> = [];
  private readonly pending = new Set<Promise<unknown>>();
  private closed?: Promise<boolean>;

  private readonly directory: string;

  private constructor(directory: string) {
    this.directory = directory;
  }

  static acquire(storage: string, boot = nativeBootIdentity()): ExecutionOwnership | undefined {
    if (!boot) throw new Error('Cannot verify native boot identity');
    const root = join(storage, 'execution-ownership');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink())
      throw new Error('Invalid execution ownership directory');
    const epoch = join(root, createHash('sha256').update(boot).digest('hex'));
    mkdirSync(epoch, { recursive: true, mode: 0o700 });
    if (lstatSync(epoch).isSymbolicLink()) throw new Error('Invalid boot ownership directory');
    for (let generation = 0; ; generation++) {
      const directory = join(epoch, String(generation));
      try {
        mkdirSync(directory, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (lstatSync(directory).isSymbolicLink()) throw new Error('Invalid ownership generation');
        try {
          if (readFileSync(join(directory, 'released'), 'utf8') === 'clean') continue;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        return undefined;
      }
      writeFileSync(
        join(directory, 'owner.json'),
        JSON.stringify({ token: randomUUID(), pid: process.pid }),
        { flag: 'wx', mode: 0o600 },
      );
      return new ExecutionOwnership(directory);
    }
  }

  assertActive(): void {
    if (this.closing) throw new Error('Orpheus execution owner is stopping');
  }

  cleanupUncertain(): void {
    this.uncertain = true;
  }

  onStop(stop: () => void): void {
    this.stoppers.push(stop);
  }
  onCleanup(cleanup: () => Promise<void>): void {
    this.cleanup.push(cleanup);
  }

  async operation<T>(action: () => Promise<T>): Promise<T> {
    this.assertActive();
    const work = Promise.resolve().then(action);
    this.operations.add(work);
    try {
      return await work;
    } finally {
      this.operations.delete(work);
    }
  }

  async mutate<T>(action: () => Promise<T>): Promise<T> {
    this.assertActive();
    const work = Promise.resolve().then(action);
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }

  guard(storage: Storage): Storage {
    return {
      read: (key) => storage.read(key),
      list: (key) => storage.list(key),
      write: (key, value) => this.mutate(() => storage.write(key, value)),
      remove: (key) => this.mutate(() => storage.remove(key)),
    };
  }

  close(): Promise<boolean> {
    if (this.closed) return this.closed;
    this.closing = true;
    this.closed = (async () => {
      for (const stop of this.stoppers) {
        try {
          stop();
        } catch {
          this.uncertain = true;
        }
      }
      await Promise.allSettled([...this.operations]);
      const results = await Promise.allSettled(
        this.cleanup.map((cleanup) => Promise.resolve().then(cleanup)),
      );
      if (results.some((result) => result.status === 'rejected')) this.uncertain = true;
      await Promise.allSettled([...this.pending]);
      if (this.uncertain) return false;
      writeFileSync(join(this.directory, 'released'), 'clean', { flag: 'wx', mode: 0o600 });
      return true;
    })();
    return this.closed;
  }
}
