import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { nodeExecutableModules } from '../../fixtures/nodeExecutable.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { createClaudeAccount } from '../../../src/providers/claude/signInFlow.ts';
import {
  ClaudeAdapterRegistry,
  CLAUDE_UNAVAILABLE_REASON,
} from '../../../src/providers/claude/claudeAdapterRegistry.ts';

async function fixtureRegistry(executable: string) {
  return loadHostModule<typeof import('../../../src/providers/claude/claudeAdapterRegistry.ts')>(
    fileURLToPath(
      new URL('../../../src/providers/claude/claudeAdapterRegistry.ts', import.meta.url),
    ),
    undefined,
    nodeExecutableModules(executable),
  );
}

test('production Claude registry always refuses execution without authentication or runtime I/O', async () => {
  const registry = new ClaudeAdapterRegistry();
  assert.equal(registry.isConnected('account'), false);
  await assert.rejects(registry.ensureConnected('account'), { message: CLAUDE_UNAVAILABLE_REASON });
  assert.throws(() => registry.resolve('account'), { message: CLAUDE_UNAVAILABLE_REASON });
  assert.deepEqual(registry.quotaFor('account'), {
    status: 'unavailable',
    refreshing: false,
    error: 'Claude quota discovery is unsupported',
  });
  await registry.refreshQuota('account');
  registry.disconnect('account');
  await registry.shutdown('account');
  registry.disposeAll();
  assert.equal(registry.isConnected('account'), false);
});

async function setupAccounts() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-accounts-'));
  const executable = join(dir, 'claude-fixture.cjs');
  const calls = join(dir, 'calls.jsonl');
  await writeFile(
    executable,
    `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), home = process.env.CLAUDE_CONFIG_DIR;
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, home }) + '\\n');
if (args.length === 1 && args[0] === '--version') console.log('2.1.351 (Claude Code)');
else if (args.join(' ') === 'auth status') {
  if (fs.existsSync(path.join(home, 'fixture-login'))) console.log(JSON.stringify({authMethod:'claude.ai', configDirectory:home}));
  else process.exitCode = 1;
} else { console.error('Unexpected command'); process.exitCode = 2; }
`,
  );
  await chmod(executable, 0o700);
  const accounts = new AccountStore(new FileStorage(join(dir, 'data')));
  const agents = new AgentStore(new FileStorage(join(dir, 'data')), accounts);
  let failure: string | undefined;
  let login = async (handle: { configDirectory: string }, _signal: AbortSignal) => {
    await writeFile(join(handle.configDirectory, 'fixture-login'), 'test identity');
  };
  const connected: string[] = [];
  const options = {
    onConnected: (file: string) => connected.push(file),
    hostEnabled: true,
    accounts,
    runtimeRoot: join(dir, 'native'),
    selectExecutable: async () => {
      if (failure) throw new Error(failure);
      return executable;
    },
    interactiveLogin: (handle: { configDirectory: string }, signal: AbortSignal) =>
      login(handle, signal),
    createMcp: async () => {
      throw new Error('Must never start MCP for account management');
    },
  };
  const { ClaudeAdapterRegistry: Registry } = await fixtureRegistry(executable);
  const registry = new Registry(options);
  return {
    accounts,
    agents,
    registry,
    connected,
    options,
    Registry,
    create: () => createClaudeAccount({ accounts, claudeAdapters: registry }, 'Claude account'),
    failRuntime: (message?: string) => {
      failure = message;
    },
    setLogin: (fn: typeof login) => {
      login = fn;
    },
    calls: async () =>
      (await readFile(calls, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { args: string[]; home?: string }),
    cleanup: async () => {
      registry.disposeAll();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('real account management persists records, isolates native authentication, survives reload and admits inference only once authenticated', async () => {
  const t = await setupAccounts();
  try {
    const first = await t.create(),
      second = await t.create();
    assert.equal((await t.accounts.list()).length, 2);
    const home = (first.credentialHandle as { configDirectory: string }).configDirectory;
    assert.notEqual(home, (second.credentialHandle as { configDirectory: string }).configDirectory);
    assert.ok((await stat(home)).isDirectory());
    assert.deepEqual(
      (await t.calls()).map((call) => call.args),
      [['--version'], ['--version']],
    );
    assert.equal(t.registry.statusFor(first.id).authentication, 'unchecked');
    assert.equal(t.registry.statusFor(first.id).version, '2.1.351 (Claude Code)');
    await t.accounts.rename(first.id, 'Personal Claude');
    await t.agents.create({
      id: 'a',
      alias: 'claude',
      accountId: first.id,
      provider: 'claude',
      instructions: 'Review changes',
    });
    await t.registry.signIn(first.id);
    assert.equal(t.registry.statusFor(first.id).authentication, 'authenticated');
    assert.equal((await t.registry.refreshAccount(second.id)).authentication, 'required');
    assert.equal(t.registry.statusFor(first.id).inferenceReady, true);
    assert.equal(t.registry.statusFor(first.id).delegation, 'requiresAuthorization');
    assert.equal(t.registry.isConnected(first.id), false);
    await assert.rejects(t.registry.ensureConnected(second.id), /authentication/i);
    assert.deepEqual(t.connected, []);
    const adapter = await t.registry.ensureConnected(first.id);
    assert.deepEqual(t.connected, [t.registry.statusFor(first.id).executable]);
    assert.equal(t.registry.resolve(first.id), adapter);
    assert.equal(t.registry.isConnected(first.id), true);
    const reloadedDirect = new t.Registry(t.options);
    assert.equal(reloadedDirect.statusFor(first.id).authentication, 'unchecked');
    // A restart must not block a genuinely authenticated account just because its in-memory
    // cache is empty: ensureConnected has nothing recorded to "drift" from yet, so it must
    // connect directly rather than requiring a prior "Check authentication" in this session.
    const reconnected = await reloadedDirect.ensureConnected(first.id);
    assert.ok(reconnected);
    assert.equal(reloadedDirect.statusFor(first.id).authentication, 'authenticated');
    await reloadedDirect.shutdown(first.id);

    const reloaded = new t.Registry(t.options);
    assert.equal(reloaded.statusFor(first.id).authentication, 'unchecked');
    assert.equal((await reloaded.refreshAccount(first.id)).authentication, 'authenticated');
    await reloaded.signIn(first.id);
    assert.equal((await t.accounts.get(first.id))!.label, 'Personal Claude');
    await reloaded.removeAccount(first.id);
    await t.accounts.remove(first.id);
    assert.equal(await t.accounts.get(first.id), undefined);
    assert.ok((await stat(join(home, 'fixture-login'))).isFile());
    assert.equal((await t.agents.get('a'))!.accountId, first.id);
    assert.ok(
      (await t.calls()).every(
        (call) => call.args.join(' ') === '--version' || call.args.join(' ') === 'auth status',
      ),
    );
  } finally {
    await t.cleanup();
  }
});

test('missing runtime and native authentication failures retain editable account records with specific status', async () => {
  const t = await setupAccounts();
  try {
    t.failRuntime('Claude Code was not found; configure the executable path');
    const account = await t.create();
    assert.equal(t.registry.statusFor(account.id).runtime, 'unavailable');
    assert.match(t.registry.statusFor(account.id).runtimeReason!, /not found/);
    assert.equal((await t.accounts.list()).length, 1);
    await assert.rejects(t.registry.signIn(account.id), /not found/);
    t.failRuntime();
    assert.equal((await t.registry.refreshAccount(account.id)).authentication, 'required');
    t.setLogin(async () => {
      throw new Error('Native login cancelled by user');
    });
    await assert.rejects(t.registry.signIn(account.id), /cancelled/);
    assert.equal(t.registry.statusFor(account.id).authentication, 'error');
    assert.match(t.registry.statusFor(account.id).authenticationReason!, /cancelled/);
    assert.ok(await t.accounts.get(account.id));
    await t.accounts.rename(account.id, 'Still editable');
    assert.equal((await t.accounts.get(account.id))!.label, 'Still editable');
  } finally {
    await t.cleanup();
  }
});

test('removing an account cancels its pending native authentication without launching inference', async () => {
  const t = await setupAccounts();
  try {
    const account = await t.create();
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    t.setLogin(
      async (_handle, signal) =>
        new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Native login cancelled')), {
            once: true,
          });
          entered();
        }),
    );
    const outcome = assert.rejects(t.registry.signIn(account.id), /cancelled/);
    await ready;
    assert.equal(t.registry.statusFor(account.id).authentication, 'inProgress');
    await assert.rejects(t.registry.signIn(account.id), /already in progress/);
    await t.registry.removeAccount(account.id);
    await outcome;
    await t.accounts.remove(account.id);
    assert.equal(await t.accounts.get(account.id), undefined);
    assert.equal(t.registry.isConnected(account.id), false);
    assert.ok((await t.calls()).every((call) => call.args.join(' ') === '--version'));
  } finally {
    await t.cleanup();
  }
});

test('a disabled host refuses inference before account, login, executable or MCP access', async () => {
  let touched = 0;
  const forbidden = async () => {
    touched++;
    throw new Error('Must not run');
  };
  const registry = new ClaudeAdapterRegistry({
    hostEnabled: false,
    runtimeRoot: '/must-not-create',
    accounts: { get: forbidden } as never,
    selectExecutable: forbidden,
    interactiveLogin: forbidden,
  });
  await assert.rejects(
    registry.ensureConnected('account'),
    /trusted installed or development host/,
  );
  assert.throws(() => registry.resolve('account'), /trusted installed or development host/);
  assert.equal(touched, 0);
});

async function setupDynamicAccount(
  confirmNativeExecution?: (
    accountId: string,
    context: { sessionId?: string; cwd?: string },
  ) => Promise<boolean>,
) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-dynamic-'));
  const executable = join(dir, 'claude-fixture.cjs');
  await writeFile(
    executable,
    `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), home = process.env.CLAUDE_CONFIG_DIR;
if (args.length === 1 && args[0] === '--version') console.log('2.1.351 (Claude Code)');
else if (args.join(' ') === 'auth status') {
  if (!fs.existsSync(path.join(home, 'fixture-login'))) { process.exitCode = 1; }
  else {
    const method = process.env.ORPHEUS_TEST_AUTH_METHOD || 'claude.ai';
    const expires = process.env.ORPHEUS_TEST_LOGIN_EXPIRES_AT;
    const body = { authMethod: method, configDirectory: home };
    if (expires) body.loginExpiresAt = expires;
    console.log(JSON.stringify(body));
  }
} else if (args.includes('-p')) {
  const idx = args.includes('--resume') ? args.indexOf('--resume') : args.indexOf('--session-id');
  const id = args[idx + 1];
  process.stdin.resume();
  process.stdin.on('end', () => {
    console.log(JSON.stringify({ session_id: id, type: 'result', subtype: 'success', is_error: false, result: 'ok' }));
  });
} else { process.exitCode = 2; }
`,
  );
  await chmod(executable, 0o700);
  const accounts = new AccountStore(new FileStorage(join(dir, 'data')));
  const options = {
    hostEnabled: true,
    accounts,
    runtimeRoot: join(dir, 'native'),
    selectExecutable: async () => executable,
    interactiveLogin: async (handle: { configDirectory: string }) => {
      await writeFile(join(handle.configDirectory, 'fixture-login'), 'test identity');
    },
    confirmNativeExecution,
  };
  const { ClaudeAdapterRegistry: Registry } = await fixtureRegistry(executable);
  const registry = new Registry(options);
  const account = await createClaudeAccount(
    { accounts, claudeAdapters: registry },
    'Claude account',
  );
  await registry.signIn(account.id);
  return {
    dir,
    options,
    registry,
    accountId: account.id,
    cleanup: async () => {
      registry.disposeAll();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('a genuine mid-session authentication-method change still refuses, preserving the billing safeguard', async () => {
  const t = await setupDynamicAccount();
  try {
    await t.registry.shutdown(t.accountId);
    const previous = process.env.ORPHEUS_TEST_AUTH_METHOD;
    process.env.ORPHEUS_TEST_AUTH_METHOD = 'api_key';
    try {
      await assert.rejects(
        t.registry.ensureConnected(t.accountId),
        /authentication method changed/,
      );
    } finally {
      if (previous === undefined) delete process.env.ORPHEUS_TEST_AUTH_METHOD;
      else process.env.ORPHEUS_TEST_AUTH_METHOD = previous;
    }
  } finally {
    await t.cleanup();
  }
});

test('an expired stored login is surfaced distinctly but does not block a working connection', async () => {
  const t = await setupDynamicAccount();
  try {
    const previous = process.env.ORPHEUS_TEST_LOGIN_EXPIRES_AT;
    process.env.ORPHEUS_TEST_LOGIN_EXPIRES_AT = '2000-01-01T00:00:00.000Z';
    try {
      await t.registry.shutdown(t.accountId);
      const adapter = await t.registry.ensureConnected(t.accountId);
      assert.ok(adapter);
      const status = t.registry.statusFor(t.accountId);
      assert.equal(status.authentication, 'expired');
      assert.match(status.authenticationReason!, /expected to end/);
      assert.equal(status.inferenceReady, true);
      assert.equal(status.delegation, 'requiresAuthorization');
    } finally {
      if (previous === undefined) delete process.env.ORPHEUS_TEST_LOGIN_EXPIRES_AT;
      else process.env.ORPHEUS_TEST_LOGIN_EXPIRES_AT = previous;
    }
  } finally {
    await t.cleanup();
  }
});

test('a real submitted turn passes the exact accountId, sessionId and cwd to confirmNativeExecution', async () => {
  const received: { accountId: string; context: { sessionId?: string; cwd?: string } }[] = [];
  const t = await setupDynamicAccount(async (accountId, context) => {
    received.push({ accountId, context });
    return true;
  });
  try {
    const adapter = await t.registry.ensureConnected(t.accountId);
    const { threadRef } = await adapter.submitPrompt(undefined, 'hello', {
      sessionId: 'session-42',
      cwd: t.dir,
      permissionMode: 'dangerFullAccess',
      approvalPolicy: 'never',
      networkAccess: true,
    });
    const events = [];
    for await (const event of adapter.streamResponse(threadRef)) events.push(event);
    assert.equal(events.at(-1)?.type, 'done');
    assert.equal(received.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(received[0])), {
      accountId: t.accountId,
      context: { sessionId: 'session-42', cwd: t.dir },
    });
  } finally {
    await t.cleanup();
  }
});

test('Claude checks a saved account without offering a download until the user signs in', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'claude missing '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const accounts = new AccountStore(new FileStorage(join(dir, 'data')));
  const calls: boolean[] = [];
  const registry = new ClaudeAdapterRegistry({
    hostEnabled: true,
    accounts,
    runtimeRoot: join(dir, 'native'),
    selectExecutable: async (interactive = true) => {
      calls.push(interactive);
      throw Error('missing runtime');
    },
    interactiveLogin: async () => assert.fail('login requires a verified executable'),
  });
  const account = await createClaudeAccount({ accounts, claudeAdapters: registry }, 'Claude');
  const status = await registry.refreshAccount(account.id);
  assert.equal(status.runtime, 'unavailable');
  await assert.rejects(registry.signIn(account.id), /missing runtime/);
  assert.deepEqual(calls, [true, false, true]);
  assert.equal((await accounts.get(account.id))?.label, 'Claude');
});
