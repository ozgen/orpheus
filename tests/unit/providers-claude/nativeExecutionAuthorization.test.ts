import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NativeExecutionAuthorization,
  nativeExecutionConfiguration,
} from '../../../src/providers/claude/nativeExecutionAuthorization.ts';

function fakeSecrets() {
  const data = new Map<string, string>();
  return {
    get: async (key: string) => data.get(key),
    store: async (key: string, value: string) => {
      data.set(key, value);
    },
    delete: async (key: string) => {
      data.delete(key);
    },
  };
}

test('configuration hash changes with executable, version, authMethod or configDirectory', () => {
  const base = {
    executable: '/bin/claude',
    version: '2.1.351',
    authMethod: 'claude.ai',
    configDirectory: '/home/.claude/a',
  };
  const same = nativeExecutionConfiguration({ ...base });
  assert.equal(nativeExecutionConfiguration(base), same);
  for (const override of [
    { executable: '/bin/other' },
    { version: '2.2.0' },
    { authMethod: 'api_key' },
    { configDirectory: '/home/.claude/b' },
  ])
    assert.notEqual(nativeExecutionConfiguration({ ...base, ...override }), same);
});

test('session grants are per account and session, and never persisted', async () => {
  const secrets = fakeSecrets();
  const auth = new NativeExecutionAuthorization(secrets);
  const configuration = nativeExecutionConfiguration({ executable: '/bin/claude' });
  assert.equal(await auth.isGranted('s1', 'a', undefined, configuration), false);
  auth.allowSession('s1', 'a');
  assert.equal(await auth.isGranted('s1', 'a', undefined, configuration), true);
  assert.equal(await auth.isGranted('s2', 'a', undefined, configuration), false);
  assert.equal(await auth.isGranted('s1', 'b', undefined, configuration), false);
  // A fresh instance against the same secret store has no in-memory session grants.
  const reloaded = new NativeExecutionAuthorization(secrets);
  assert.equal(await reloaded.isGranted('s1', 'a', undefined, configuration), false);
});

test('workspace grants persist across instances, are listable and revocable', async () => {
  const secrets = fakeSecrets();
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-exec-'));
  try {
    const auth = new NativeExecutionAuthorization(secrets);
    const configuration = nativeExecutionConfiguration({ executable: '/bin/claude' });
    assert.equal(await auth.isGranted('s', 'a', dir, configuration), false);
    await auth.allowWorkspace('a', dir, configuration);
    assert.equal(await auth.isGranted('s', 'a', dir, configuration), true);
    // A different account or a different session (no session grant, no matching workspace
    // grant for that account) must not benefit from someone else's workspace grant.
    assert.equal(await auth.isGranted('s', 'b', dir, configuration), false);

    const reloaded = new NativeExecutionAuthorization(secrets);
    assert.equal(await reloaded.isGranted('s2', 'a', dir, configuration), true);
    const grants = await reloaded.list();
    assert.equal(grants.length, 1);
    assert.equal(grants[0].accountId, 'a');
    assert.equal(grants[0].revokedAt, undefined);

    await reloaded.revoke(grants[0].id);
    assert.equal(await reloaded.isGranted('s2', 'a', dir, configuration), false);
    assert.ok((await reloaded.list())[0].revokedAt);
    await assert.rejects(reloaded.revoke('missing'), /no longer exists/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a changed configuration (account, runtime or auth change) auto-revokes the stale grant', async () => {
  const secrets = fakeSecrets();
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-exec-drift-'));
  try {
    const auth = new NativeExecutionAuthorization(secrets);
    const original = nativeExecutionConfiguration({
      executable: '/bin/claude',
      authMethod: 'claude.ai',
    });
    await auth.allowWorkspace('a', dir, original);
    assert.equal(await auth.isGranted('s', 'a', dir, original), true);
    const changed = nativeExecutionConfiguration({
      executable: '/bin/claude',
      authMethod: 'api_key',
    });
    assert.equal(await auth.isGranted('s', 'a', dir, changed), false);
    const grants = await auth.list();
    assert.equal(grants.length, 1);
    assert.match(grants[0].reason!, /configuration changed/);
    // The drift itself must not retroactively grant the new configuration either.
    assert.equal(await auth.isGranted('s', 'a', dir, original), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('invalidateAccount clears both in-memory session grants and persisted workspace grants for that account only', async () => {
  const secrets = fakeSecrets();
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-exec-invalidate-'));
  try {
    const auth = new NativeExecutionAuthorization(secrets);
    const configuration = nativeExecutionConfiguration({ executable: '/bin/claude' });
    auth.allowSession('s', 'a');
    await auth.allowWorkspace('a', dir, configuration);
    await auth.allowWorkspace('b', dir, configuration);
    await auth.invalidateAccount('a', 'Native Claude authentication changed');
    assert.equal(await auth.isGranted('s', 'a', undefined, configuration), false);
    assert.equal(await auth.isGranted('s', 'a', dir, configuration), false);
    // The other account's grant is untouched.
    assert.equal(await auth.isGranted('s', 'b', dir, configuration), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('corrupt or unreadable storage fails open to re-asking, never to a silent grant', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-exec-corrupt-'));
  try {
    const secrets = {
      get: async () => 'not valid json',
      store: async () => {
        throw new Error('store unavailable');
      },
      delete: async () => {},
    };
    const auth = new NativeExecutionAuthorization(secrets);
    const configuration = nativeExecutionConfiguration({ executable: '/bin/claude' });
    assert.equal(await auth.isGranted('s', 'a', dir, configuration), false);
    assert.deepEqual(await auth.list(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
