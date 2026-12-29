import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { overlaps } from '../permissions/repositories.ts';
import { FileStorage } from './storage.ts';
import { withLock } from './profileEdits.ts';
import { acquireWindowOwnership } from './windowOwnership.ts';

interface Writer {
  host: string;
  paths: string[];
  unrestricted: boolean;
}

export function repositoryWriters(profile: string) {
  const host = randomUUID();
  const storage = new FileStorage(profile);
  const lock = join(profile, 'writer-lock');
  const lease = (id: string) => join(profile, 'writer-leases', id);
  const forget = async (id: string) => {
    await storage.remove('writers/' + id);
    await rm(lease(id), { force: true, recursive: true });
  };
  return async (paths: string[], unrestricted: boolean) => {
    const id = randomUUID();
    const owner = await acquireWindowOwnership(lease(id));
    if (!owner) throw Error('Could not reserve repository access. Retry.');
    try {
      await withLock(lock, async () => {
        for (const key of await storage.list('writers')) {
          if (!/^[a-f0-9-]{36}$/.test(key)) throw Error('Invalid repository reservation');
          const other = await storage.read<Writer>('writers/' + key);
          if (!other || other.host === host) continue;
          const stale = await acquireWindowOwnership(lease(key));
          if (stale) {
            stale.close();
            await forget(key);
            continue;
          }
          if (
            unrestricted ||
            other.unrestricted ||
            paths.some((path) => other.paths.some((root) => overlaps(path, root)))
          )
            throw Error(
              'Repository write conflict in another VS Code window. Wait for that task or use read-only permissions.',
            );
        }
        await storage.write('writers/' + id, { host, paths, unrestricted });
      });
    } catch (e) {
      owner.close();
      await forget(id);
      throw e;
    }
    return async () => {
      try {
        await withLock(lock, () => forget(id));
      } finally {
        owner.close();
      }
    };
  };
}
