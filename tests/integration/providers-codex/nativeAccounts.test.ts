import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { CodexCredentialStore } from '../../../src/accounts/codexCredentialStore.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';
import { CodexAdapterRegistry } from '../../../src/providers/codex/codexAdapterRegistry.ts';
import { performSignIn, performReauthentication } from '../../../src/providers/codex/signInFlow.ts';

const fixture = fileURLToPath(new URL('../../fixtures/codex/fakeAppServer.ts', import.meta.url));

test(
  'native accounts remain isolated across registry restarts, refresh, reauthentication and logout',
  // Native authentication is temporarily disabled (NATIVE_AUTH_DISABLED_REASON):
  // performSignIn('native') now throws before this test's setup can run. Re-enable
  // this test alongside removing that guard.
  { skip: 'native authentication is temporarily disabled' },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'orpheus-native-accounts-'));
    const accounts = new AccountStore(new FileStorage(join(root, 'metadata')));
    const credentials = new CodexCredentialStore({
      get: async () => {
        throw new Error('Native authentication must not load SIWC secrets');
      },
      store: async () => {
        throw new Error('Native authentication must not store SIWC secrets');
      },
      delete: async () => {
        throw new Error('Native authentication must not delete SIWC secrets');
      },
    });
    let user = 'alice';
    const makeRegistry = () =>
      new CodexAdapterRegistry(
        credentials,
        () =>
          new CodexAdapter(() => ({
            command: process.execPath,
            args: [
              '--experimental-strip-types',
              fixture,
              `--native-user=${user}`,
              '--native-quota-updates',
            ],
          })),
        join(root, 'runtime'),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        accounts,
      );
    let registry = makeRegistry();
    const deps = () => ({ accounts, credentials, codexAdapters: registry, openExternal: () => {} });
    const authA = join(root, 'runtime', 'native', 'a', 'auth.json');
    const authB = join(root, 'runtime', 'native', 'b', 'auth.json');
    try {
      await accounts.create({
        id: 'legacy',
        provider: 'codex',
        label: 'Legacy',
        credentialHandle: undefined,
      });
      await performSignIn({ ...deps(), randomId: () => 'a' }, 'A', 'native');
      user = 'bob';
      await performSignIn({ ...deps(), randomId: () => 'b' }, 'B', 'native');
      assert.equal(registry.isConnected('a'), true);
      assert.equal(registry.isConnected('b'), true);
      await Promise.all([registry.refreshQuota('a'), registry.refreshQuota('b')]);
      assert.equal(registry.quotaFor('a').info?.buckets[0].primary?.usedPercent, 44);
      assert.equal(registry.quotaFor('b').info?.buckets[0].primary?.usedPercent, 66);
      const bQuota = registry.quotaFor('b').info;
      await registry.refreshQuota('a');
      assert.equal(registry.quotaFor('b').info, bQuota);
      assert.equal((await accounts.get('legacy'))?.authenticationMethod, undefined);
      assert.equal((await accounts.get('a'))?.nativeIdentity?.userId, 'alice');
      assert.equal((await accounts.get('b'))?.nativeIdentity?.userId, 'bob');
      const bStored = await readFile(authB, 'utf8');
      const aStored = await readFile(authA, 'utf8');
      assert.equal((await stat(authA)).mode & 0o777, 0o600);
      assert.equal((await stat(join(root, 'runtime', 'native'))).mode & 0o777, 0o700);
      await assert.rejects(() => performReauthentication(deps(), 'a'), /does not match/);
      assert.equal(await readFile(authA, 'utf8'), aStored);
      assert.equal(registry.isConnected('a'), true);
      assert.equal(
        (await readdir(join(root, 'runtime', 'native'))).some((name) =>
          name.startsWith('.signin-'),
        ),
        false,
      );
      user = 'alice';
      await performReauthentication(deps(), 'a');
      assert.equal(await readFile(authB, 'utf8'), bStored);
      await registry.ensureConnected('a');
      await registry.shutdown('a');
      await registry.shutdown('b');
      registry = makeRegistry();
      const [a, b] = await Promise.all([
        registry.ensureConnected('a'),
        registry.ensureConnected('b'),
      ]);
      assert.notEqual(a, b);
      await a.readNativeIdentity(true);
      assert.equal(await readFile(authB, 'utf8'), bStored);
      assert.equal(JSON.parse(await readFile(authA, 'utf8')).revision, 2);
      await registry.logoutNative('a');
      assert.ok(await accounts.get('a'));
      await assert.rejects(() => readFile(authA), { code: 'ENOENT' });
      assert.equal(registry.isConnected('b'), true);
      assert.deepEqual(await b.readNativeIdentity(), (await accounts.get('b'))?.nativeIdentity);
      await assert.rejects(() => registry.ensureConnected('a'), /sign-in is required/);
      assert.equal(await readFile(authB, 'utf8'), bStored);
      await registry.shutdown('b');
      await writeFile(join(root, 'unrelated.json'), 'untouched');
      await symlink(join(root, 'unrelated.json'), authA);
      await assert.rejects(() => registry.ensureConnected('a'), /symbolic links/);
      assert.equal(await readFile(join(root, 'unrelated.json'), 'utf8'), 'untouched');
    } finally {
      await registry.shutdown('a');
      await registry.shutdown('b');
      await rm(root, { recursive: true, force: true });
    }
  },
);
