import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodexAdapterRegistry } from '../../../src/providers/codex/codexAdapterRegistry.ts';
import { CodexCredentialStore } from '../../../src/accounts/codexCredentialStore.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import type { SecretStore } from '../../../src/accounts/secretStore.types.ts';
import type { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';
import type { QuotaInfo, ContextUsage } from '../../../src/providers/provider.contract.ts';
import type { McpServerHost } from '../../../src/providers/mcp/mcpServerHost.ts';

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

function createFakeAdapter(
  connectCalls: string[],
): CodexAdapter & { fireContextUsage: (threadId: string, usage: ContextUsage) => void } {
  const contextUsageListeners = new Set<(threadId: string, usage: ContextUsage) => void>();
  return {
    capabilities: {
      cancel: true,
      resumeSession: true,
      requestCompaction: true,
      readQuota: true,
      resolvePermissionRequest: true,
    },
    async connect() {
      connectCalls.push('connect');
    },
    async submitPrompt() {
      return { threadRef: 'thread-1' };
    },
    async *streamResponse() {},
    async cancel() {},
    async resumeSession() {},
    async requestCompaction() {},
    async readQuota() {
      return undefined;
    },
    async resolvePermissionRequest() {},
    onContextUsageUpdated(listener: (threadId: string, usage: ContextUsage) => void) {
      contextUsageListeners.add(listener);
      return () => contextUsageListeners.delete(listener);
    },
    fireContextUsage(threadId: string, usage: ContextUsage) {
      for (const listener of contextUsageListeners) listener(threadId, usage);
    },
    dispose() {},
  } as unknown as CodexAdapter & {
    fireContextUsage: (threadId: string, usage: ContextUsage) => void;
  };
}

test('ensureConnected loads credentials, connects once, and caches the adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 1,
    clientId: 'c',
  });

  const connectCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter(connectCalls));

  const [a, b] = await Promise.all([
    registry.ensureConnected('acc-1'),
    registry.ensureConnected('acc-1'),
  ]);

  assert.equal(a, b);
  assert.equal(connectCalls.length, 1);
  assert.equal(registry.resolve('acc-1'), a);
});

test('ensureConnected wires onContextUsageChange with the connecting account id, independent of quota', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 1,
    clientId: 'c',
  });
  const changes: Array<[string, string, ContextUsage]> = [];
  const adapter = createFakeAdapter([]);
  const registry = new CodexAdapterRegistry(
    credentials,
    () => adapter,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (accountId, threadId, usage) => changes.push([accountId, threadId, usage]),
  );
  await registry.ensureConnected('acc-1');
  const usage: ContextUsage = { totalTokens: 42, modelContextWindow: 100, observedAt: 1 };
  adapter.fireContextUsage('thread-1', usage);
  assert.deepEqual(changes, [['acc-1', 'thread-1', usage]]);
});

test('ensureConnected throws a clear error when no credentials are stored', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter([]));
  await assert.rejects(() => registry.ensureConnected('missing'), /No stored Codex credentials/);
});

test('ensureConnected rejects a changed native identity and shuts down without loading SIWC credentials', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-identity-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    await accounts.create({
      id: 'native-acc',
      provider: 'codex',
      label: 'Native',
      credentialHandle: undefined,
      authenticationMethod: 'native',
      nativeIdentity: { userId: 'user', accountId: 'workspace' },
    });
    const home = join(dir, 'runtime', 'native', 'native-acc');
    await mkdir(home, { recursive: true });
    await writeFile(join(home, 'auth.json'), '{}');
    const connectCalls: string[] = [];
    const adapter = createFakeAdapter(connectCalls);
    adapter.readNativeIdentity = async () => ({ userId: 'other-user', accountId: 'workspace' });
    let stopped = false;
    adapter.shutdown = async () => {
      stopped = true;
    };
    const credentials = new CodexCredentialStore({
      get: async () => {
        throw new Error('Native login must not read SIWC secrets');
      },
      store: async () => {},
      delete: async () => {},
    });
    const registry = new CodexAdapterRegistry(
      credentials,
      () => adapter,
      join(dir, 'runtime'),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      accounts,
    );
    await assert.rejects(() => registry.ensureConnected('native-acc'), /identity changed/);
    assert.equal(connectCalls.length, 1);
    assert.equal(stopped, true);
    assert.equal(registry.isConnected('native-acc'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ensureConnected refuses a legacy SIWC account when SIWC authentication is disabled, without reading or refreshing credentials', async () => {
  const credentials = new CodexCredentialStore({
    get: async () => {
      throw new Error('SIWC credentials must not be read while SIWC is disabled');
    },
    store: async () => {
      throw new Error('SIWC credentials must not be refreshed while SIWC is disabled');
    },
    delete: async () => {},
  });
  const registry = new CodexAdapterRegistry(
    credentials,
    () => createFakeAdapter([]),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    () => false,
  );
  await assert.rejects(() => registry.ensureConnected('legacy-acc'), /SIWC.*disabled/i);
  assert.equal(registry.isConnected('legacy-acc'), false);
});

test('ensureConnected still connects a native account, and preserves the default SIWC-enabled behavior for existing callers that omit the flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-siwc-disabled-native-ok-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    await accounts.create({
      id: 'native-acc',
      provider: 'codex',
      label: 'Native',
      credentialHandle: undefined,
      authenticationMethod: 'native',
      nativeIdentity: { userId: 'user', accountId: 'workspace' },
    });
    const home = join(dir, 'runtime', 'native', 'native-acc');
    await mkdir(home, { recursive: true });
    await writeFile(join(home, 'auth.json'), '{}');
    const connectCalls: string[] = [];
    const adapter = createFakeAdapter(connectCalls);
    adapter.readNativeIdentity = async () => ({ userId: 'user', accountId: 'workspace' });
    const credentials = new CodexCredentialStore({
      get: async () => {
        throw new Error('Native login must not read SIWC secrets');
      },
      store: async () => {},
      delete: async () => {},
    });
    const registry = new CodexAdapterRegistry(
      credentials,
      () => adapter,
      join(dir, 'runtime'),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      accounts,
      undefined,
      () => false,
    );
    const connected = await registry.ensureConnected('native-acc');
    assert.equal(connected, adapter);
    assert.equal(connectCalls.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolve throws before a connection has been established', () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter([]));
  assert.throws(() => registry.resolve('acc-1'), /not connected/);
});

test('disconnect disposes and removes the cached adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 1,
    clientId: 'c',
  });
  const disposeCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => {
    const adapter = createFakeAdapter([]);
    adapter.dispose = () => disposeCalls.push('dispose');
    return adapter;
  });

  await registry.ensureConnected('acc-1');
  registry.disconnect('acc-1');

  assert.equal(disposeCalls.length, 1);
  assert.throws(() => registry.resolve('acc-1'));
});

test('an MCP server host failure never prevents the adapter from connecting normally (the safe fallback)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const credentials = new CodexCredentialStore(createFakeSecretStore());
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    const connectCalls: string[] = [];
    const failingHost: McpServerHost = {
      start: async () => {
        throw new Error('socket bind failed: permission denied');
      },
      stop: async () => {},
    };
    const registry = new CodexAdapterRegistry(
      credentials,
      () => createFakeAdapter(connectCalls),
      dir,
      () => failingHost,
      () => true,
      '/fake/bridge.js',
    );

    const adapter = await registry.ensureConnected('acc-1');

    assert.equal(connectCalls.length, 1);
    assert.equal(registry.resolve('acc-1'), adapter);
    assert.equal(registry.mcpReadyFor('acc-1'), false);
    assert.match(registry.mcpFailureReasonFor('acc-1') ?? '', /socket bind failed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('MCP startup attempt/success/failure/skip are each logged to the injected diagnostic sink, never with the token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const credentials = new CodexCredentialStore(createFakeSecretStore());
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    const logs: string[] = [];
    let shouldFail = true;
    const host: McpServerHost = {
      start: async () => {
        if (shouldFail) throw new Error('socket bind failed: permission denied');
        return { ipcPath: '/fake/sock', token: 'super-secret-token-value' };
      },
      stop: async () => {},
    };
    const registry = new CodexAdapterRegistry(
      credentials,
      () => createFakeAdapter([]),
      dir,
      () => host,
      () => true,
      '/fake/bridge.js',
      (message) => logs.push(message),
    );

    await registry.ensureConnected('acc-1');
    assert.ok(logs.some((m) => m.includes('attempting startup for account acc-1')));
    assert.ok(
      logs.some(
        (m) => m.includes('startup failed for account acc-1') && m.includes('permission denied'),
      ),
    );

    registry.disconnect('acc-1');
    logs.length = 0;
    shouldFail = false;
    await registry.ensureConnected('acc-1');
    assert.ok(logs.some((m) => m.includes('ready for account acc-1')));

    // Never log the secret, under any outcome above.
    assert.ok(logs.every((m) => !m.includes('super-secret-token-value')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('MCP startup is logged as skipped (not silently absent) when the setting is off for that connection attempt', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const credentials = new CodexCredentialStore(createFakeSecretStore());
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    const logs: string[] = [];
    const registry = new CodexAdapterRegistry(
      credentials,
      () => createFakeAdapter([]),
      dir,
      () => {
        throw new Error('must not be called when the setting is off');
      },
      () => false, // mcpDelegationEnabled
      '/fake/bridge.js',
      (message) => logs.push(message),
    );

    await registry.ensureConnected('acc-1');
    assert.equal(registry.mcpReadyFor('acc-1'), false);
    assert.ok(logs.some((m) => m.includes('skipped for account acc-1') && m.includes('is off')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a cleared MCP failure reason does not linger after a later success or a disconnect', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const credentials = new CodexCredentialStore(createFakeSecretStore());
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    let shouldFail = true;
    const host: McpServerHost = {
      start: async () => {
        if (shouldFail) throw new Error('first attempt fails');
        return { ipcPath: '/fake/sock', token: 'tok' };
      },
      stop: async () => {},
    };
    const registry = new CodexAdapterRegistry(
      credentials,
      () => createFakeAdapter([]),
      dir,
      () => host,
      () => true,
      '/fake/bridge.js',
    );

    await registry.ensureConnected('acc-1');
    assert.ok(registry.mcpFailureReasonFor('acc-1'));

    registry.disconnect('acc-1');
    assert.equal(registry.mcpFailureReasonFor('acc-1'), undefined);

    shouldFail = false;
    await registry.ensureConnected('acc-1');
    assert.equal(registry.mcpReadyFor('acc-1'), true);
    assert.equal(registry.mcpFailureReasonFor('acc-1'), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('disposeAll disposes every cached adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'a1',
    refreshToken: 'r',
    expiresAt: 1,
    clientId: 'c',
  });
  await credentials.save('acc-2', {
    accessToken: 'a2',
    refreshToken: 'r',
    expiresAt: 1,
    clientId: 'c',
  });
  const disposeCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => {
    const adapter = createFakeAdapter([]);
    adapter.dispose = () => disposeCalls.push('dispose');
    return adapter;
  });

  await registry.ensureConnected('acc-1');
  await registry.ensureConnected('acc-2');
  registry.disposeAll();

  assert.equal(disposeCalls.length, 2);
});

/**
 * Simulates an Extension Development Host / VS Code restart: a brand-new
 * `CodexCredentialStore` + `CodexAdapterRegistry` (all in-memory state —
 * `live`/`expiries`/`generations`/`connecting` — gone), but pointed at the
 * SAME underlying `SecretStore` map, exactly mirroring how `context.secrets`
 * actually persists across a real restart while every in-memory registry
 * field does not.
 */
function simulateRestart(secretStore: SecretStore, dir: string, log?: (message: string) => void) {
  const credentials = new CodexCredentialStore(secretStore);
  const connectCalls: string[] = [];
  const registry = new CodexAdapterRegistry(
    credentials,
    () => createFakeAdapter(connectCalls),
    dir,
    undefined,
    () => false,
    undefined,
    log,
  );
  return { credentials, registry, connectCalls };
}

test('a valid, unexpired, fully-migrated stored token reconnects after a simulated restart with no sign-in required', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const secretStore = createFakeSecretStore();
    const before = simulateRestart(secretStore, dir);
    await before.credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    await before.registry.ensureConnected('acc-1');
    assert.equal(before.connectCalls.length, 1);

    // "Restart": fresh registry/credential-store instances, same secrets.
    const after = simulateRestart(secretStore, dir);
    const adapter = await after.registry.ensureConnected('acc-1');
    assert.equal(after.connectCalls.length, 1);
    assert.ok(adapter);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an expired access token refreshes and persists using only the stored refresh token after a simulated restart — no interactive sign-in', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  const originalFetch = globalThis.fetch;
  try {
    const secretStore = createFakeSecretStore();
    const before = simulateRestart(secretStore, dir);
    await before.credentials.save('acc-1', {
      accessToken: 'at-old',
      refreshToken: 'rt-old',
      expiresAt: Date.now() - 1000, // already expired
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });

    const logs: string[] = [];
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          access_token: 'at-new',
          refresh_token: 'rt-new',
          expires_in: 3600,
          scope: 'chatgpt.tokens.use.direct',
        }),
        { status: 200 },
      )) as typeof fetch;

    const after = simulateRestart(secretStore, dir, (message) => logs.push(message));
    const adapter = await after.registry.ensureConnected('acc-1');
    assert.ok(adapter);
    assert.equal(after.connectCalls.length, 1);

    const persisted = await after.credentials.load('acc-1');
    assert.equal(persisted?.accessToken, 'at-new');
    assert.equal(persisted?.refreshToken, 'rt-new');
    // subject must survive the refresh merge even though refreshTokens()
    // itself never returns one — it's a spread-preserve, not a re-fetch.
    assert.equal(persisted?.subject, 'user-1');
    assert.ok(logs.some((m) => m.includes('[auth]') && m.includes('attempting refresh')));
    assert.ok(logs.some((m) => m.includes('[auth]') && m.includes('refreshed and persisted')));
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('a legacy stored token (missing subject) is never silently reused — reauthentication is requested with a specific, logged reason, not a generic failure', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const secretStore = createFakeSecretStore();
    const credentials = new CodexCredentialStore(secretStore);
    // Written directly, bypassing signIn() — simulates a token saved before
    // subject/scopes identity validation existed.
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
    });

    const logs: string[] = [];
    const registry = new CodexAdapterRegistry(
      credentials,
      () => createFakeAdapter([]),
      dir,
      undefined,
      () => false,
      undefined,
      (message) => logs.push(message),
    );

    await assert.rejects(() => registry.ensureConnected('acc-1'), /Sign in with ChatGPT again/);
    assert.ok(
      logs.some(
        (m) => m.includes('[auth]') && m.includes('legacy stored token') && m.includes('subject'),
      ),
    );
    // The credential itself is never deleted just for being legacy/invalid —
    // only an explicit disconnect or a brand-new sign-in's own rollback may
    // ever remove it.
    assert.ok(await credentials.load('acc-1'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ordinary disposal (disposeAll) never deletes stored credentials — only an explicit disconnect does', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-registry-test-'));
  try {
    const secretStore = createFakeSecretStore();
    const credentials = new CodexCredentialStore(secretStore);
    await credentials.save('acc-1', {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: Date.now() + 1_000_000,
      clientId: 'c',
      subject: 'user-1',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter([]), dir);
    await registry.ensureConnected('acc-1');
    registry.disposeAll();
    assert.ok(await credentials.load('acc-1'), 'disposeAll must never delete stored credentials');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('account quota reads coalesce across callers and remain isolated between accounts', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const readers = new Map<
    string,
    {
      calls: number;
      resolve: (value: QuotaInfo) => void;
    }
  >();
  for (const id of ['one', 'two'])
    await credentials.save(id, {
      accessToken: id,
      refreshToken: id,
      clientId: id,
      expiresAt: Date.now() + 60000,
    });
  const registry = new CodexAdapterRegistry(credentials, (id) => {
    const adapter = createFakeAdapter([]);
    Object.defineProperty(adapter, 'isConnected', { value: true });
    const entry = {
      calls: 0,
      resolve: (_value: QuotaInfo) => {},
    };
    adapter.readQuota = () => {
      entry.calls++;
      return new Promise((resolve) => {
        entry.resolve = resolve;
      });
    };
    readers.set(id, entry);
    return adapter;
  });
  try {
    const first = await registry.ensureConnected('one');
    assert.equal(await registry.ensureConnected('one'), first);
    await registry.ensureConnected('two');
    const pending = Array.from({ length: 10 }, () => registry.refreshQuota('one'));
    assert.equal(readers.get('one')!.calls, 1);
    assert.equal(readers.get('two')!.calls, 1);
    readers.get('one')!.resolve({
      buckets: [{ primary: { usedPercent: 20, remainingPercent: 80 } }],
      observedAt: Date.now(),
      raw: {},
    });
    readers.get('two')!.resolve({
      buckets: [{ primary: { usedPercent: 100, remainingPercent: 0 } }],
      observedAt: Date.now(),
      raw: {},
    });
    await Promise.all([...pending, registry.refreshQuota('two')]);
    assert.equal(registry.quotaFor('one').status, 'available');
    assert.equal(registry.quotaFor('two').status, 'exhausted');
    assert.equal(registry.quotaFor('one').info?.buckets[0].primary?.remainingPercent, 80);
    assert.equal(readers.get('one')!.calls, 1);
  } finally {
    registry.disposeAll();
  }
});

test('failed refresh, reset boundaries and connection loss retain stale observations without assuming recovery', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('one', {
    accessToken: 'one',
    refreshToken: 'one',
    clientId: 'one',
    expiresAt: Date.now() + 60000,
  });
  let listener: ((info: QuotaInfo | undefined) => void) | undefined;
  let fail = false;
  const info: QuotaInfo = {
    buckets: [
      {
        id: 'codex',
        primary: {
          usedPercent: 25,
          remainingPercent: 75,
          resetsAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    ],
    observedAt: Date.now(),
    raw: {},
  };
  const adapter = createFakeAdapter([]);
  Object.defineProperty(adapter, 'isConnected', { value: true });
  adapter.readQuota = async () => {
    if (fail) throw new Error('network unavailable');
    return info;
  };
  adapter.onQuotaUpdated = (callback) => {
    listener = callback;
    return () => {
      listener = undefined;
    };
  };
  const registry = new CodexAdapterRegistry(credentials, () => adapter);
  try {
    await registry.ensureConnected('one');
    await registry.refreshQuota('one');
    fail = true;
    await registry.refreshQuota('one');
    assert.equal(registry.quotaFor('one').status, 'stale');
    assert.equal(registry.quotaFor('one').info?.buckets[0].primary?.usedPercent, 25);
    listener!({ ...info, observedAt: Date.now(), ordinaryUsageAllowed: false });
    assert.equal(registry.quotaFor('one').status, 'exhausted');
    listener!({
      ...info,
      buckets: [
        {
          primary: {
            usedPercent: 100,
            remainingPercent: 0,
            resetsAt: Math.floor(Date.now() / 1000) - 1,
          },
        },
      ],
    });
    assert.equal(registry.quotaFor('one').status, 'stale');
    assert.equal(registry.quotaFor('one').info?.buckets[0].primary?.remainingPercent, 0);
    registry.disconnect('one');
    assert.equal(listener, undefined);
    assert.equal(registry.quotaFor('one').status, 'stale');
  } finally {
    registry.disposeAll();
  }
});

test('a quota response from a disconnected generation cannot overwrite a reconnected account', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('one', {
    accessToken: 'one',
    refreshToken: 'one',
    clientId: 'one',
    expiresAt: Date.now() + 60000,
  });
  let oldResolve!: (value: QuotaInfo) => void;
  let generation = 0;
  const fresh = {
    buckets: [{ primary: { usedPercent: 10, remainingPercent: 90 } }],
    observedAt: Date.now(),
    raw: {},
  };
  const registry = new CodexAdapterRegistry(credentials, () => {
    const adapter = createFakeAdapter([]);
    Object.defineProperty(adapter, 'isConnected', { value: true });
    adapter.readQuota =
      ++generation === 1
        ? () =>
            new Promise((resolve) => {
              oldResolve = resolve;
            })
        : async () => fresh;
    return adapter;
  });
  try {
    await registry.ensureConnected('one');
    const old = registry.refreshQuota('one');
    registry.disconnect('one');
    await registry.ensureConnected('one');
    await registry.refreshQuota('one');
    oldResolve({ ...fresh, buckets: [{ primary: { usedPercent: 100, remainingPercent: 0 } }] });
    await old;
    assert.equal(registry.quotaFor('one').info?.buckets[0].primary?.remainingPercent, 90);
    assert.equal(registry.quotaFor('one').status, 'available');
  } finally {
    registry.disposeAll();
  }
});
