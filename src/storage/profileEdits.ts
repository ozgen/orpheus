import { FileStorage } from './storage.ts';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireWindowOwnership } from './windowOwnership.ts';

export type ProfileEdit = (action: () => Promise<void>) => Promise<void>;
export const directEdit: ProfileEdit = (action) => action();

export function profileEdits(profile: string): ProfileEdit {
  return async (action) =>
    withLock(join(profile, 'metadata-lock'), async () => {
      await action();
      await new FileStorage(profile).write('profile-change', randomUUID());
    });
}
export async function withLock(directory: string, action: () => Promise<void>) {
  for (let retry = 0; retry < 100; retry++) {
    const lock = await acquireWindowOwnership(directory);
    if (lock) {
      try {
        await action();

        return;
      } finally {
        lock.close();
      }
    }
    await delay(50);
  }
  throw new Error('Orpheus shared storage is busy. Retry the operation.');
}
