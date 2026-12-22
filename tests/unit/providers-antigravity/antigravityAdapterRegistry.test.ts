import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AntigravityAdapterRegistry } from '../../../src/providers/antigravity/antigravityAdapterRegistry.ts';
import type { AntigravityCommand } from '../../../src/providers/antigravity/antigravityRuntime.ts';

test('native management persists a single account and multiple agents; changed identity requires review', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-registry-'));
  const old = process.env.HOME,
    oldProfile = process.env.USERPROFILE;
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  const accounts = new AccountStore(new FileStorage(join(dir, 'records')));
  const agents = new AgentStore(new FileStorage(join(dir, 'records')), accounts);
  let identity = 'fixture@example.invalid',
    signedIn = true,
    remaining = 0.8,
    reset = new Date(Date.now() + 604800000).toISOString(),
    version = '1.5.32',
    usage = true,
    login = 0,
    review = false,
    changes = 0;
  const calls: string[][] = [];
  accounts.beforeSecurityChange = async () => {
    changes++;
    return () => {};
  };
  const run: AntigravityCommand = async (_exe, args) => {
    calls.push(args);
    if (args[0] === '--version') return { code: 0, stdout: version, stderr: '' };
    if (args[0] === 'login')
      return {
        code: signedIn ? 0 : 1,
        stdout: signedIn ? `Signed in as ${identity} (Google OAuth).` : 'Not signed in.',
        stderr: '',
      };
    if (args[0] === 'models')
      return { code: 0, stdout: 'gemini-4-hydrogen-high\tGemini 4 High\n', stderr: '' };
    if (args[0] === 'usage')
      return {
        code: 0,
        stdout: usage
          ? JSON.stringify({
              status: 'SUCCESS',
              command: {
                name: 'usage',
                data: {
                  groups: [
                    {
                      name: 'Gemini Models',
                      buckets: [
                        {
                          id: 'weekly',
                          remaining_fraction: remaining,
                          reset_time: reset,
                        },
                      ],
                    },
                  ],
                },
              },
            })
          : '{}',
        stderr: '',
      };
    throw new Error('Unsupported runtime command');
  };
  const options = {
    accounts,
    runtimeRoot: join(dir, 'runtime'),
    run,
    selectExecutable: async () => process.execPath,
    interactiveLogin: async () => {
      login++;
      signedIn = true;
    },
    confirmBindingChange: async () => review,
  };
  const registry = new AntigravityAdapterRegistry(options);
  try {
    const account = await registry.createAccount('Google');
    assert.equal(registry.statusFor(account.id).inferenceReady, true);
    assert.equal(login, 0, 'connecting must never start login automatically');
    assert.deepEqual(registry.modelsFor(account.id), [
      { id: 'gemini-4-hydrogen-high', displayName: 'Gemini 4 High' },
    ]);
    assert.equal(registry.quotaFor(account.id).info?.buckets[0].primary?.remainingPercent, 80);
    await assert.rejects(registry.createAccount('Second'), /one native Google account/);
    for (const alias of ['first', 'second'])
      await agents.create({ id: alias, alias, provider: 'antigravity', accountId: account.id });
    assert.equal((await agents.list()).length, 2);
    const reloaded = new AntigravityAdapterRegistry(options);
    assert.equal((await reloaded.refreshAccount(account.id)).inferenceReady, true);
    assert.equal(changes, 1, 'reload preserves the native binding without writing authentication');
    identity = 'changed@example.invalid';
    assert.equal((await registry.refreshAccount(account.id)).authentication, 'mismatch');
    assert.equal((await registry.refreshAccount(account.id, true)).authentication, 'mismatch');
    assert.equal((await accounts.get(account.id))?.credentialHandle && changes, 1);
    review = true;
    assert.equal((await registry.refreshAccount(account.id, true)).inferenceReady, true);
    assert.equal(changes, 2);
    remaining = 0;
    assert.equal((await registry.refreshAccount(account.id)).inferenceReady, false);
    await assert.rejects(registry.ensureConnected(account.id), /exhausted/);
    usage = false;
    assert.equal((await registry.refreshAccount(account.id)).inferenceReady, false);
    remaining = 1;
    usage = true;
    version = '1.5.33';
    assert.equal((await registry.refreshAccount(account.id)).inferenceReady, false);
    version = '1.6.2';
    assert.equal(
      (await registry.refreshAccount(account.id)).inferenceReady,
      true,
      'CLI 1.6.2 is verified for conversation-only execution alongside 1.5.32',
    );
    version = '1.5.32';
    reset = new Date(Date.now() - 1000).toISOString();
    assert.equal((await registry.refreshAccount(account.id)).inferenceReady, false);
    assert.equal(registry.quotaFor(account.id).status, 'stale');
    reset = new Date(Date.now() + 604800000).toISOString();
    signedIn = false;
    assert.equal((await registry.refreshAccount(account.id)).authentication, 'required');
    assert.equal(login, 0);
    await registry.signIn(account.id);
    assert.equal(login, 1);
    assert.equal(registry.statusFor(account.id).inferenceReady, true);
    assert.ok(calls.every((args) => ['--version', 'login', 'models', 'usage'].includes(args[0])));
    assert.ok(
      calls
        .filter((args) => args[0] === 'usage')
        .every((args) => args.join(' ') === 'usage --json'),
    );
    assert.ok(calls.filter((args) => args[0] === 'models').every((args) => args.length === 1));
    await registry.shutdown(account.id);
    await accounts.remove(account.id);
    assert.equal((await registry.createAccount('Replacement')).provider, 'antigravity');
  } finally {
    registry.disposeAll();
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    if (oldProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = oldProfile;
    await rm(dir, { recursive: true, force: true });
  }
});

test('simultaneous account creation enforces the single native account limitation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-concurrent-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    const results = await Promise.allSettled(
      ['a', 'b'].map((id) =>
        accounts.create({
          id,
          provider: 'antigravity',
          label: id,
          credentialHandle: { kind: 'native' },
        }),
      ),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal((await accounts.list()).length, 1);
    await accounts.create({
      id: 'codex',
      provider: 'codex',
      label: 'Existing provider',
      credentialHandle: {},
    });
    assert.equal((await accounts.list()).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('API authentication and missing runtime remain manageable but cannot execute', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-blocked-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    const registry = new AntigravityAdapterRegistry({
      accounts,
      runtimeRoot: dir,
      selectExecutable: async () => process.execPath,
      interactiveLogin: async () => {
        throw new Error('Must not log in');
      },
      run: async (_exe, args) => ({
        code: 0,
        stdout: args[0] === '--version' ? '1.5.32' : 'Signed in with API key.',
        stderr: '',
      }),
    });
    const account = await registry.createAccount('API not supported');
    assert.equal(registry.statusFor(account.id).authentication, 'error');
    await assert.rejects(registry.ensureConnected(account.id), /API-key/);
    const absent = new AntigravityAdapterRegistry({
      accounts,
      runtimeRoot: dir,
      selectExecutable: async () => {
        throw new Error('Missing runtime');
      },
      interactiveLogin: async () => {},
    });
    assert.equal((await absent.refreshAccount(account.id)).runtime, 'unavailable');
    assert.equal((await accounts.list()).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('stopping an account invalidates an in-flight metadata connection', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-stopping-'));
  try {
    const accounts = new AccountStore(new FileStorage(dir));
    await accounts.create({
      id: 'g',
      provider: 'antigravity',
      label: 'Google',
      credentialHandle: { kind: 'native' },
    });
    let release!: () => void, started!: () => void;
    const reached = new Promise<void>((resolve) => {
      started = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const registry = new AntigravityAdapterRegistry({
      accounts,
      runtimeRoot: dir,
      selectExecutable: async () => process.execPath,
      interactiveLogin: async () => {},
      run: async (_exe, args) => {
        if (args[0] === '--version') {
          started();
          await wait;
          return { code: 0, stdout: '1.5.32', stderr: '' };
        }
        return { code: 1, stdout: 'Not signed in.', stderr: '' };
      },
    });
    const pending = registry.ensureConnected('g');
    await reached;
    await registry.shutdown('g');
    release();
    await assert.rejects(pending, /reset by a concurrent change/);
    assert.equal(registry.isConnected('g'), false);
    assert.equal(registry.statusFor('g').authentication, 'unchecked');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function bindingFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-binding-'));
  const oldHome = process.env.HOME,
    oldProfile = process.env.USERPROFILE;
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  const accounts = new AccountStore(new FileStorage(join(dir, 'records')));
  await accounts.create({
    id: 'g',
    provider: 'antigravity',
    label: 'Google',
    credentialHandle: { kind: 'native' },
  });
  let executable = join(dir, 'first-agy'),
    identity = 'fixture@example.invalid',
    reviews = 0;
  const entered = barrier(),
    resume = barrier(),
    reviewed = barrier();
  let hold = true;
  const calls: string[][] = [];
  const options: ConstructorParameters<typeof AntigravityAdapterRegistry>[0] = {
    accounts,
    runtimeRoot: join(dir, 'runtime'),
    selectExecutable: async () => executable,
    interactiveLogin: async () => {},
    confirmBindingChange: async () => {
      reviews++;
      return false;
    },
    run: async (_exe, args) => {
      calls.push(args);
      if (args[0] === '--version') return { code: 0, stdout: '1.5.32', stderr: '' };
      if (args[0] === 'login') {
        const stdout = `Signed in as ${identity} (Google OAuth).`;
        if (hold) {
          hold = false;
          entered.release();
          await resume.promise;
        }
        return { code: 0, stdout, stderr: '' };
      }
      if (args[0] === 'models')
        return { code: 0, stdout: 'gemini-4-hydrogen-high\tGemini 4 High', stderr: '' };
      if (args[0] === 'usage')
        return {
          code: 0,
          stdout: JSON.stringify({
            status: 'SUCCESS',
            command: {
              name: 'usage',
              data: {
                groups: [
                  {
                    name: 'Gemini Models',
                    buckets: [
                      {
                        id: 'weekly',
                        remaining_fraction: 0.75,
                        reset_time: new Date(Date.now() + 604800000).toISOString(),
                      },
                    ],
                  },
                ],
              },
            },
          }),
          stderr: '',
        };
      throw new Error('Unsupported runtime command');
    },
  };
  const registry = new AntigravityAdapterRegistry(options);
  const refresh = registry.refreshAccount.bind(registry);
  registry.refreshAccount = (id, review = false) => {
    if (review) reviewed.release();
    return refresh(id, review);
  };
  return {
    dir,
    accounts,
    registry,
    options,
    entered,
    resume,
    reviewed,
    calls,
    changeExecutable: () => {
      executable = join(dir, 'second-agy');
      return executable;
    },
    changeIdentity: () => {
      identity = 'changed@example.invalid';
    },
    reviews: () => reviews,
    cleanup: async () => {
      resume.release();
      registry.disposeAll();
      if (oldHome === undefined) delete process.env.HOME;
      else process.env.HOME = oldHome;
      if (oldProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = oldProfile;
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('native sign-in completion performs a fresh binding review after a pending passive check', async () => {
  const f = await bindingFixture();
  try {
    const passive = f.registry.refreshAccount('g');
    await f.entered.promise;
    const signingIn = assert.doesNotReject(f.registry.signIn('g'));
    await f.reviewed.promise;
    f.resume.release();
    await signingIn;
    await passive;
    assert.equal(f.registry.statusFor('g').authentication, 'authenticated');
    assert.equal(f.registry.statusFor('g').inferenceReady, true);
    assert.equal(f.registry.modelsFor('g').length, 1);
    assert.equal(f.registry.quotaFor('g').status, 'available');
    assert.deepEqual((await f.accounts.get('g'))?.credentialHandle, {
      kind: 'native',
      identity: 'fixture@example.invalid',
      executable: join(f.dir, 'first-agy'),
    });
    assert.equal(
      f.reviews(),
      0,
      'initial linking must not be confused with switching an existing identity',
    );
    assert.equal(
      f.calls.filter((args) => args[0] === 'login').length,
      2,
      'review must read fresh native metadata',
    );
    const reloaded = new AntigravityAdapterRegistry(f.options);
    assert.equal((await reloaded.refreshAccount('g')).inferenceReady, true);
    reloaded.disposeAll();
    f.options.interactiveLogin = async () => {
      throw new Error('Fixture login cancelled');
    };
    await assert.rejects(f.registry.signIn('g'), /Fixture login cancelled/);
    assert.equal(f.registry.statusFor('g').authentication, 'unchecked');
    assert.equal(f.registry.statusFor('g').inferenceReady, false);
    assert.doesNotMatch(f.registry.statusFor('g').inferenceReason, /in progress/);
  } finally {
    await f.cleanup();
  }
});

test('executable change revalidation waits for an invalidated metadata check and reviews the current runtime', async () => {
  const f = await bindingFixture();
  try {
    const passive = assert.rejects(f.registry.refreshAccount('g'), /reset by a concurrent change/);
    await f.entered.promise;
    const executable = f.changeExecutable();
    await f.registry.shutdown('g');
    const rechecking = f.registry.refreshAccount('g', true);
    const completed = assert.doesNotReject(rechecking);
    f.resume.release();
    await passive;
    await completed;
    assert.equal(f.registry.statusFor('g').executable, executable);
    assert.equal(f.registry.statusFor('g').authentication, 'authenticated');
    assert.equal(f.registry.statusFor('g').inferenceReady, true);
    assert.equal(
      ((await f.accounts.get('g'))?.credentialHandle as { executable: string }).executable,
      executable,
    );
  } finally {
    await f.cleanup();
  }
});

test('a queued post-login review still requires consent for an existing identity change', async () => {
  const f = await bindingFixture();
  try {
    const original = {
      kind: 'native',
      identity: 'fixture@example.invalid',
      executable: join(f.dir, 'first-agy'),
    };
    await f.accounts.updateCredentialHandle('g', original);
    const passive = f.registry.refreshAccount('g');
    await f.entered.promise;
    f.changeIdentity();
    const signingIn = assert.rejects(f.registry.signIn('g'), /changed or has not been linked/);
    await f.reviewed.promise;
    await assert.rejects(f.registry.ensureConnected('g'), /authentication is in progress/);
    f.resume.release();
    await passive;
    await signingIn;
    assert.equal(f.reviews(), 1);
    assert.deepEqual((await f.accounts.get('g'))?.credentialHandle, original);
    assert.equal(f.registry.statusFor('g').authentication, 'mismatch');
    assert.equal(f.registry.statusFor('g').inferenceReady, false);
  } finally {
    await f.cleanup();
  }
});

test('stop cancels queued binding reviews without linking an unbound account', async () => {
  const f = await bindingFixture();
  try {
    const passive = assert.rejects(f.registry.refreshAccount('g'), /reset by a concurrent change/);
    await f.entered.promise;
    const reviewed = assert.rejects(
      f.registry.refreshAccount('g', true),
      /reset by a concurrent change/,
    );
    await f.registry.shutdown('g');
    f.resume.release();
    await passive;
    await reviewed;
    assert.deepEqual((await f.accounts.get('g'))?.credentialHandle, { kind: 'native' });
    assert.equal(f.registry.statusFor('g').authentication, 'unchecked');
    assert.equal(f.registry.quotaFor('g').info, undefined);
    assert.equal(f.calls.filter((args) => args[0] === 'login').length, 1);
  } finally {
    await f.cleanup();
  }
});
