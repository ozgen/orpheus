import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { createClaudeAccount } from '../../../src/providers/claude/signInFlow.ts';
import {
  ClaudeAdapterRegistry,
  CLAUDE_UNAVAILABLE_REASON,
} from '../../../src/providers/claude/claudeAdapterRegistry.ts';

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
  const options = {
    development: true,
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
  const registry = new ClaudeAdapterRegistry(options);
  return {
    accounts,
    agents,
    registry,
    options,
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

test('real account management persists records, isolates native authentication, survives reload and never admits inference', async () => {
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
    assert.equal(t.registry.statusFor(first.id).inferenceReady, false);
    assert.equal(t.registry.statusFor(first.id).delegation, 'blocked');
    await assert.rejects(t.registry.ensureConnected(first.id), /pending authorization/);
    assert.throws(() => t.registry.resolve(first.id), /pending authorization/);
    const reloaded = new ClaudeAdapterRegistry(t.options);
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

test('inference still refuses before account, login, executable or MCP access', async () => {
  let touched = 0;
  const forbidden = async () => {
    touched++;
    throw new Error('Must not run');
  };
  const registry = new ClaudeAdapterRegistry({
    development: true,
    runtimeRoot: '/must-not-create',
    accounts: { get: forbidden } as never,
    selectExecutable: forbidden,
    interactiveLogin: forbidden,
  });
  await assert.rejects(registry.ensureConnected('account'), /pending authorization/);
  assert.throws(() => registry.resolve('account'), /pending authorization/);
  assert.equal(touched, 0);
});
