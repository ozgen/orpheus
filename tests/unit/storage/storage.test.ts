import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { FileStorage } from '../../../src/storage/storage.ts';

const entry = fileURLToPath(new URL('../../../src/storage/storage.ts', import.meta.url));

for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
  test(`Windows replacement retries transient ${code} without removing the stored document`, async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'orpheus-storage-'));
    const original = new FileStorage(dir);
    try {
      await original.write('sessions/s', { value: 'old' });
      let attempts = 0;
      const { FileStorage: WindowsStorage } = await loadHostModule<
        typeof import('../../../src/storage/storage.ts')
      >(
        entry,
        {},
        {
          'node:os': { platform: () => 'win32' },
          'node:timers/promises': { setTimeout: async () => {} },
          'node:fs/promises': {
            ...fs,
            rename: async (from: string, to: string) => {
              assert.deepEqual(await original.read('sessions/s'), { value: 'old' });
              if (++attempts < 3) throw Object.assign(new Error('File is open'), { code });
              await fs.rename(from, to);
            },
          },
        },
      );
      await new WindowsStorage(dir).write('sessions/s', { value: 'new' });
      assert.equal(attempts, 3);
      assert.deepEqual(await original.read('sessions/s'), { value: 'new' });
      assert.deepEqual(await fs.readdir(join(dir, 'sessions')), ['s.json']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
}

for (const { platform, code, attempts } of [
  { platform: 'win32', code: 'EPERM', attempts: 21 },
  { platform: 'win32', code: 'ENOSPC', attempts: 1 },
  { platform: 'linux', code: 'EPERM', attempts: 1 },
]) {
  test(`${platform} replacement reports persistent ${code} and preserves the previous document`, async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'orpheus-storage-'));
    const original = new FileStorage(dir);
    try {
      await original.write('sessions/s', { value: 'old' });
      const failure = Object.assign(new Error('Rename failed'), { code });
      let calls = 0;
      const { FileStorage: FailingStorage } = await loadHostModule<
        typeof import('../../../src/storage/storage.ts')
      >(
        entry,
        {},
        {
          'node:os': { platform: () => platform },
          'node:timers/promises': { setTimeout: async () => {} },
          'node:fs/promises': {
            ...fs,
            rename: async () => {
              calls++;
              throw failure;
            },
          },
        },
      );
      await assert.rejects(
        new FailingStorage(dir).write('sessions/s', { value: 'new' }),
        (error) => error === failure,
      );
      assert.equal(calls, attempts);
      assert.deepEqual(await original.read('sessions/s'), { value: 'old' });
      assert.deepEqual(await fs.readdir(join(dir, 'sessions')), ['s.json']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
}
