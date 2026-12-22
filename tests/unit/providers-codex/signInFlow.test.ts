import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performSignIn, performReauthentication } from '../../../src/providers/codex/signInFlow.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { CodexCredentialStore } from '../../../src/accounts/codexCredentialStore.ts';
import type { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';
import type { CodexAdapterRegistry } from '../../../src/providers/codex/codexAdapterRegistry.ts';
import type { Storage } from '../../../src/storage/storage.types.ts';
import type { SecretStore } from '../../../src/accounts/secretStore.types.ts';
import type { CodexTokens } from '../../../src/providers/codex/codexAuth.ts';

function createInMemoryStorage(): Storage {
  const map = new Map<string, unknown>();
  return {
    async read<T>(key: string) {
      return map.get(key) as T | undefined;
    },
    async write<T>(key: string, value: T) {
      map.set(key, value);
    },
    async list(prefix: string) {
      return [...map.keys()]
        .filter((k) => k.startsWith(`${prefix}/`))
        .map((k) => k.slice(prefix.length + 1));
    },
    async remove(key: string) {
      map.delete(key);
    },
  };
}

function createFakeSecretStore(): SecretStore {
  const map = new Map<string, string>();
  return {
    async get(key) {
      return map.get(key);
    },
    async store(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

const fakeTokens: CodexTokens = {
  accessToken: 'at',
  refreshToken: 'rt',
  expiresAt: 1,
  clientId: 'c',
};

for (const provider of ['claude', 'copilot'] as const)
  test(`Codex reauthentication refuses ${provider} before touching credentials`, async () => {
    const accounts = new AccountStore(createInMemoryStorage());
    await accounts.create({ id: 'foreign', provider, label: 'Other', credentialHandle: {} });
    const credentials = new Proxy(
      {},
      {
        get: () => {
          throw new Error('Credential access is forbidden');
        },
      },
    );
    await assert.rejects(
      performReauthentication({ accounts, credentials } as never, 'foreign'),
      /requires a Codex account/,
    );
  });

test('performSignIn creates an account, saves tokens, and connects', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const connectedAccountIds: string[] = [];
  const codexAdapters = {
    async ensureConnected(accountId: string) {
      connectedAccountIds.push(accountId);
      return {} as never;
    },
  } as unknown as CodexAdapterRegistry;

  const account = await performSignIn(
    {
      openExternal: () => {},
      accounts,
      credentials,
      codexAdapters,
      signIn: async () => fakeTokens,
      randomId: () => 'acc-fixed',
    },
    'ChatGPT Account',
  );

  assert.equal(account.id, 'acc-fixed');
  assert.deepEqual(await credentials.load('acc-fixed'), fakeTokens);
  assert.deepEqual(await accounts.get('acc-fixed'), account);
  assert.deepEqual(connectedAccountIds, ['acc-fixed']);
});

test('performSignIn rolls back saved tokens and the account if connecting fails', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const codexAdapters = {
    async ensureConnected() {
      throw new Error('connect failed');
    },
  } as unknown as CodexAdapterRegistry;

  await assert.rejects(
    () =>
      performSignIn(
        {
          openExternal: () => {},
          accounts,
          credentials,
          codexAdapters,
          signIn: async () => fakeTokens,
          randomId: () => 'acc-fixed',
        },
        'ChatGPT Account',
      ),
    /connect failed/,
  );

  assert.equal(await credentials.load('acc-fixed'), undefined);
  assert.equal(await accounts.get('acc-fixed'), undefined);
});

test('performSignIn propagates sign-in failures without creating an account', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const codexAdapters = {} as unknown as CodexAdapterRegistry;

  await assert.rejects(
    () =>
      performSignIn(
        {
          openExternal: () => {},
          accounts,
          credentials,
          codexAdapters,
          signIn: async () => {
            throw new Error('oauth failed');
          },
        },
        'ChatGPT Account',
      ),
    /oauth failed/,
  );

  assert.deepEqual(await accounts.list(), []);
});

function createFakeProbeAdapter(connectCalls: unknown[]): () => CodexAdapter {
  return () =>
    ({
      async connect(handle: unknown) {
        connectCalls.push(handle);
      },
      dispose() {},
    }) as unknown as CodexAdapter;
}

test('performReauthentication swaps credentials and reconnects when identities match', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', { ...fakeTokens, subject: 'sub-1' });

  const disconnected: string[] = [];
  const reconnected: string[] = [];
  const codexAdapters = {
    disconnect(accountId: string) {
      disconnected.push(accountId);
    },
    async ensureConnected(accountId: string) {
      reconnected.push(accountId);
      return {} as never;
    },
  } as unknown as CodexAdapterRegistry;

  const newTokens: CodexTokens = { ...fakeTokens, accessToken: 'new-at', subject: 'sub-1' };
  await performReauthentication(
    {
      openExternal: () => {},
      accounts,
      credentials,
      codexAdapters,
      signIn: async () => newTokens,
      makeProbeAdapter: createFakeProbeAdapter([]),
    },
    'acc-1',
  );

  assert.deepEqual(await credentials.load('acc-1'), newTokens);
  assert.deepEqual(disconnected, ['acc-1']);
  assert.deepEqual(reconnected, ['acc-1']);
});

test('performReauthentication rejects a mismatched identity and leaves old credentials untouched', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const oldTokens = { ...fakeTokens, subject: 'sub-1' };
  await credentials.save('acc-1', oldTokens);

  const codexAdapters = {
    disconnect() {
      throw new Error('should not be called');
    },
    async ensureConnected() {
      throw new Error('should not be called');
    },
  } as unknown as CodexAdapterRegistry;

  await assert.rejects(
    () =>
      performReauthentication(
        {
          openExternal: () => {},
          accounts,
          credentials,
          codexAdapters,
          signIn: async () => ({ ...fakeTokens, accessToken: 'new-at', subject: 'sub-2' }),
          makeProbeAdapter: createFakeProbeAdapter([]),
        },
        'acc-1',
      ),
    /does not match/,
  );

  assert.deepEqual(await credentials.load('acc-1'), oldTokens);
});

test('performReauthentication leaves credentials untouched when the probe connection fails', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const oldTokens = { ...fakeTokens, subject: 'sub-1' };
  await credentials.save('acc-1', oldTokens);

  const codexAdapters = {
    disconnect() {
      throw new Error('should not be called');
    },
    async ensureConnected() {
      throw new Error('should not be called');
    },
  } as unknown as CodexAdapterRegistry;

  const failingProbe = (): CodexAdapter =>
    ({
      async connect() {
        throw new Error('probe connect failed');
      },
      dispose() {},
    }) as unknown as CodexAdapter;

  await assert.rejects(
    () =>
      performReauthentication(
        {
          openExternal: () => {},
          accounts,
          credentials,
          codexAdapters,
          signIn: async () => ({ ...fakeTokens, accessToken: 'new-at', subject: 'sub-1' }),
          makeProbeAdapter: failingProbe,
        },
        'acc-1',
      ),
    /probe connect failed/,
  );

  assert.deepEqual(await credentials.load('acc-1'), oldTokens);
});

test('performReauthentication throws for an unknown account id', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const codexAdapters = {} as unknown as CodexAdapterRegistry;

  await assert.rejects(
    () =>
      performReauthentication(
        { openExternal: () => {}, accounts, credentials, codexAdapters },
        'missing',
      ),
    /Unknown account/,
  );
});

test('native enrollment and reauthentication use independent login without SIWC credentials', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const calls: unknown[] = [];
  const identity = { userId: 'native-user', accountId: 'workspace' };
  const credentials = new CodexCredentialStore({
    get: async () => {
      throw new Error('SIWC credentials must not be read');
    },
    store: async () => {
      throw new Error('SIWC credentials must not be stored');
    },
    delete: async () => {
      throw new Error('SIWC credentials must not be deleted');
    },
  });
  const codexAdapters = {
    ensureConnected: async (id: string) => {
      calls.push(['connect', id]);
    },
  } as unknown as CodexAdapterRegistry;
  const deps = {
    accounts,
    credentials,
    codexAdapters,
    openExternal: () => {},
    randomId: () => 'native-acc',
    signIn: async () => {
      throw new Error('SIWC login must not be used');
    },
    nativeSignIn: async (id: string, expected?: typeof identity) => {
      calls.push(['login', id, expected]);
      return identity;
    },
  };
  const account = await performSignIn(deps, 'Native', 'native');
  assert.equal(account.authenticationMethod, 'native');
  assert.deepEqual(account.nativeIdentity, identity);
  assert.equal(account.credentialHandle, undefined);
  await performReauthentication(deps, account.id);
  assert.deepEqual(calls, [
    ['login', 'native-acc', undefined],
    ['connect', 'native-acc'],
    ['login', 'native-acc', identity],
    ['connect', 'native-acc'],
  ]);
});

test('failed native enrollment removes staged credentials and account metadata', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const loggedOut: string[] = [];
  await assert.rejects(
    () =>
      performSignIn(
        {
          accounts,
          credentials: new CodexCredentialStore(createFakeSecretStore()),
          codexAdapters: {
            ensureConnected: async () => {
              throw new Error('connection failed');
            },
            logoutNative: async (id: string) => {
              loggedOut.push(id);
            },
          } as unknown as CodexAdapterRegistry,
          openExternal: () => {},
          randomId: () => 'native-acc',
          nativeSignIn: async () => ({ userId: 'user', accountId: 'workspace' }),
        },
        'Native',
        'native',
      ),
    /connection failed/,
  );
  assert.deepEqual(loggedOut, ['native-acc']);
  assert.deepEqual(await accounts.list(), []);
});

test('cancelled native login does not create an account or start a provider', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await assert.rejects(
    () =>
      performSignIn(
        {
          accounts,
          credentials: new CodexCredentialStore(createFakeSecretStore()),
          codexAdapters: {} as CodexAdapterRegistry,
          openExternal: () => {},
          nativeSignIn: async () => {
            throw new Error('cancelled');
          },
        },
        'Native',
        'native',
      ),
    /cancelled/,
  );
  assert.deepEqual(await accounts.list(), []);
});

test('native reauthentication rejects missing identity before starting login', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({
    id: 'native',
    provider: 'codex',
    label: 'Native',
    authenticationMethod: 'native',
    credentialHandle: undefined,
  });
  await assert.rejects(
    () =>
      performReauthentication(
        {
          accounts,
          credentials: new CodexCredentialStore(createFakeSecretStore()),
          codexAdapters: {} as CodexAdapterRegistry,
          openExternal: () => {},
        },
        'native',
      ),
    /identity is missing/,
  );
});

test('performSignIn refuses SIWC when SIWC authentication is disabled, before any OAuth round-trip', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await assert.rejects(
    () =>
      performSignIn(
        {
          accounts,
          credentials,
          codexAdapters: {} as CodexAdapterRegistry,
          openExternal: () => {},
          siwcAuthenticationEnabled: () => false,
          signIn: async () => {
            throw new Error('SIWC login must not be attempted while disabled');
          },
        },
        'ChatGPT Account',
        'siwc',
      ),
    /disabled/i,
  );
  assert.deepEqual(await accounts.list(), []);
});

test('performReauthentication migrates a legacy SIWC account to native in place: same id, label and agent bindings; old credential untouched', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({
    id: 'acc-1',
    provider: 'codex',
    label: 'Old ChatGPT Account',
    credentialHandle: {},
  });
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const oldTokens = { ...fakeTokens, subject: 'sub-1' };
  await credentials.save('acc-1', oldTokens);

  const disconnected: string[] = [];
  const reconnected: string[] = [];
  const codexAdapters = {
    disconnect(accountId: string) {
      disconnected.push(accountId);
    },
    async ensureConnected(accountId: string) {
      reconnected.push(accountId);
      return {} as never;
    },
  } as unknown as CodexAdapterRegistry;

  const identity = { userId: 'native-user', accountId: 'workspace' };
  const result = await performReauthentication(
    {
      accounts,
      credentials,
      codexAdapters,
      openExternal: () => {},
      siwcAuthenticationEnabled: () => false,
      signIn: async () => {
        throw new Error('SIWC login must not be used for migration');
      },
      nativeSignIn: async (accountId, expectedIdentity) => {
        assert.equal(accountId, 'acc-1');
        assert.equal(expectedIdentity, undefined);
        return identity;
      },
    },
    'acc-1',
  );

  assert.deepEqual(result, { migratedToNative: true });
  const migrated = await accounts.get('acc-1');
  assert.equal(migrated?.id, 'acc-1');
  assert.equal(migrated?.label, 'Old ChatGPT Account');
  assert.equal(migrated?.authenticationMethod, 'native');
  assert.deepEqual(migrated?.nativeIdentity, identity);
  // The old SIWC credential is never read, modified or deleted by migration.
  assert.deepEqual(await credentials.load('acc-1'), oldTokens);
  assert.deepEqual(disconnected, ['acc-1']);
  assert.deepEqual(reconnected, ['acc-1']);
});

test('performReauthentication leaves a legacy account as SIWC if native sign-in fails during migration', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  await accounts.create({
    id: 'acc-1',
    provider: 'codex',
    label: 'Old ChatGPT Account',
    credentialHandle: {},
  });
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', { ...fakeTokens, subject: 'sub-1' });
  const codexAdapters = {
    disconnect() {
      throw new Error('should not be called');
    },
    async ensureConnected() {
      throw new Error('should not be called');
    },
  } as unknown as CodexAdapterRegistry;

  await assert.rejects(
    () =>
      performReauthentication(
        {
          accounts,
          credentials,
          codexAdapters,
          openExternal: () => {},
          siwcAuthenticationEnabled: () => false,
          nativeSignIn: async () => {
            throw new Error('cancelled by user');
          },
        },
        'acc-1',
      ),
    /cancelled by user/,
  );

  const unchanged = await accounts.get('acc-1');
  assert.equal(unchanged?.authenticationMethod, undefined);
  assert.equal(unchanged?.nativeIdentity, undefined);
});

test('performReauthentication keeps reauthenticating an already-native account unchanged, even while SIWC is disabled', async () => {
  const accounts = new AccountStore(createInMemoryStorage());
  const identity = { userId: 'native-user', accountId: 'workspace' };
  await accounts.create({
    id: 'native-acc',
    provider: 'codex',
    label: 'Native',
    authenticationMethod: 'native',
    nativeIdentity: identity,
    credentialHandle: undefined,
  });
  const calls: string[] = [];
  const codexAdapters = {
    async ensureConnected(accountId: string) {
      calls.push(accountId);
    },
  } as unknown as CodexAdapterRegistry;
  const result = await performReauthentication(
    {
      accounts,
      credentials: new CodexCredentialStore({
        get: async () => {
          throw new Error('Native reauth must not read SIWC credentials');
        },
        store: async () => {},
        delete: async () => {},
      }),
      codexAdapters,
      openExternal: () => {},
      siwcAuthenticationEnabled: () => false,
      nativeSignIn: async (accountId, expectedIdentity) => {
        assert.equal(accountId, 'native-acc');
        assert.deepEqual(expectedIdentity, identity);
        return identity;
      },
    },
    'native-acc',
  );
  assert.deepEqual(result, { migratedToNative: false });
  assert.deepEqual(calls, ['native-acc']);
});
