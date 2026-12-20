import { mkdir, readFile, writeFile, readdir, rm, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, isAbsolute } from 'node:path';
import { platform } from 'node:os';
import { setTimeout } from 'node:timers/promises';
import type { Storage } from './storage.types.ts';

export class FileStorage implements Storage {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  private pathFor(key: string): string {
    if (
      isAbsolute(key) ||
      key.split(/[\\/]/).some((part) => !part || part === '.' || part === '..')
    )
      throw new Error('Storage key cannot leave its entity namespace');
    return join(this.baseDir, `${key}.json`);
  }

  async read<T>(key: string): Promise<T | undefined> {
    try {
      const raw = await readFile(this.pathFor(key), 'utf8');
      return JSON.parse(raw) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  async write<T>(key: string, value: T): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
      // Windows can temporarily deny replacement while a reader holds the destination open.
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(temporary, path);
          break;
        } catch (error) {
          if (
            platform() !== 'win32' ||
            !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '') ||
            attempt >= 20
          )
            throw error;
          await setTimeout(50);
        }
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async list(prefix: string): Promise<string[]> {
    try {
      const entries = await readdir(join(this.baseDir, prefix));
      return entries.filter((e) => e.endsWith('.json')).map((e) => e.slice(0, -'.json'.length));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}
