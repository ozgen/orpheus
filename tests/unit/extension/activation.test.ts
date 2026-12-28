import { ownershipHost } from '../../fixtures/vscode/windowOwnership.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { nodeExecutableModules } from '../../fixtures/nodeExecutable.ts';
import { build } from 'esbuild';
import { mkdtemp, mkdir, writeFile, chmod, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { AMBIENT_CREDENTIAL_ENV_VARS } from '../../../src/providers/claude/claudeRuntime.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';

test('prepared runtime code is guarded and does not bundle Claude Code or the SDK', async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('../../../src/extension.ts', import.meta.url))],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    write: false,
    metafile: true,
  });
  const inputs = Object.keys(result.metafile!.inputs);
  assert.ok(inputs.some((name) => name.endsWith('/claude/claudeAdapterRegistry.ts')));
  assert.ok(inputs.some((name) => name.endsWith('/claude/claudeAccess.ts')));
  assert.ok(!inputs.some((name) => name.includes('@anthropic-ai')));
  assert.ok(inputs.some((name) => name.includes('@agentclientprotocol/sdk')));
  assert.ok(!inputs.some((name) => name.endsWith('/storage/executionOwnership.ts')));
  assert.ok(!inputs.some((name) => name.endsWith('/providers/processCleanup.ts')));
});

test('installed extension registers the sidebar and supports native Claude account setup without inference', async () => {
  const commands = new Map<string, (section?: string) => unknown>();
  const views: string[] = [];
  const subscriptions: { dispose: () => void }[] = [];
  const disposable = { dispose() {} };
  const settingsDisposable = { dispose() {} };
  let settingsSubscriptions = 0;
  let panelsCreated = 0;
  let revealed = 0;
  const panelMessages: unknown[] = [];
  const signInErrors: string[] = [];
  let nativeTerminals = 0;
  let terminalDisposed = false;
  let receiveManagement!: (message: unknown) => void;
  const runtimeDirectory = await mkdtemp(join(tmpdir(), 'orpheus-runtime-command-'));
  const executable = join(
    runtimeDirectory,
    process.platform === 'win32' ? 'claude-test.exe' : 'claude-test',
  );
  const marker = join(runtimeDirectory, 'args.json');
  await writeFile(
    executable,
    `#!${process.execPath}\nconst args=process.argv.slice(2); require('node:fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify(args)); if(args.join(' ')==='--version') console.log('2.1.351 (Claude Code)'); else if(args.join(' ')==='auth status') console.log(JSON.stringify({authMethod:'claude.ai', configDirectory:process.env.CLAUDE_CONFIG_DIR})); else process.exitCode=2;\n`,
  );
  await chmod(executable, 0o700);
  const diagnostics: string[] = [];
  const runtimeMessages: string[] = [];
  const panel = {
    reveal: () => {
      revealed++;
    },
    onDidDispose: () => disposable,
    webview: {
      html: '',
      cspSource: 'local:',
      asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
      onDidReceiveMessage: (handler: typeof receiveManagement) => {
        receiveManagement = handler;
        return disposable;
      },
      postMessage: (message: unknown) => panelMessages.push(message),
    },
  };
  const host = ownershipHost();
  const { activate, deactivate } = await loadHostModule<typeof import('../../../src/extension.ts')>(
    fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
    {
      ExtensionMode: { Production: 1, Development: 2, Test: 3 },
      Uri: {
        joinPath: (base: { fsPath: string }, ...paths: string[]) => ({
          fsPath: join(base.fsPath, ...paths),
        }),
        file: (path: string) => ({ fsPath: path }),
      },
      commands: {
        registerCommand: (id: string, handler: (section?: string) => unknown) => {
          commands.set(id, handler);
          return disposable;
        },
      },
      workspace: {
        isTrusted: true,
        getConfiguration: () => ({
          get: (_key: string, fallback: unknown) => fallback,
          inspect: () => ({ globalValue: executable, workspaceValue: '/must-not-execute' }),
        }),
        onDidChangeConfiguration: () => {
          settingsSubscriptions++;
          return settingsDisposable;
        },
      },
      window: {
        showInformationMessage: async (message: string) => {
          runtimeMessages.push(message);
          if (message.startsWith('Complete native Claude Code authentication'))
            return 'Check native sign-in';
        },
        showWarningMessage: async (_message: string, _options: unknown, action: string) => action,
        showQuickPick: async (items: { provider: string; label: string }[]) => {
          const claude = items.find((item) => item.provider === 'claude');
          assert.ok(claude);
          assert.match(claude.label, /native CLI/);
          assert.equal(
            items.find((item) => item.provider === 'antigravity')?.label,
            'Gemini (Antigravity)',
          );
          return claude;
        },
        showErrorMessage: async (message: string) => {
          signInErrors.push(message);
        },
        createTerminal: (options: {
          strictEnv: boolean;
          shellPath: string;
          shellArgs: string[];
          cwd: string;
          env: Record<string, string | null>;
        }) => {
          nativeTerminals++;
          assert.equal(options.shellPath, executable);
          assert.deepEqual(Array.from(options.shellArgs), ['auth', 'login']);
          assert.equal(options.cwd, options.env.CLAUDE_CONFIG_DIR);
          assert.equal(options.strictEnv, true);
          for (const key of AMBIENT_CREDENTIAL_ENV_VARS) assert.equal(options.env[key], undefined);
          const terminal = {
            show: () => {},
            dispose: () => {
              terminalDisposed = true;
            },
          };
          return terminal;
        },
        createWebviewPanel: () => {
          panelsCreated++;
          return panel;
        },
        registerWebviewViewProvider: (id: string) => {
          views.push(id);
          return disposable;
        },
        createOutputChannel: () => ({
          appendLine: (message: string) => diagnostics.push(message),
          dispose: () => {},
        }),
      },
      ViewColumn: { Active: 1 },
    },
    { ...nodeExecutableModules(executable), ...host.modules },
  );
  await activate({
    extensionMode: 1,
    globalStorageUri: { fsPath: join(runtimeDirectory, 'storage') },
    extensionUri: { fsPath: '/unused-extension' },
    secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
    workspaceState: { get: (_key: string, fallback: unknown) => fallback },
    subscriptions,
  } as never);
  assert.equal(views[0], 'orpheus.chatView');
  assert.equal(settingsSubscriptions, 1);
  await commands.get('orpheus.signIn')!();
  assert.deepEqual(signInErrors, []);
  const { AccountStore } = await import('../../../src/accounts/accounts.ts');
  const { FileStorage } = await import('../../../src/storage/storage.ts');
  const created = await new AccountStore(new FileStorage(join(runtimeDirectory, 'storage'))).list();
  assert.equal(created.length, 1);
  assert.equal(created[0].provider, 'claude');
  assert.ok(
    (created[0].credentialHandle as { configDirectory: string }).configDirectory.endsWith(
      created[0].id,
    ),
  );
  assert.ok(runtimeMessages.some((message) => message.startsWith('Created Claude account.')));
  assert.equal(nativeTerminals, 0);
  await commands.get('orpheus.checkClaudeRuntime')!();
  assert.deepEqual(JSON.parse(await readFile(marker, 'utf8')), ['--version']);
  assert.ok(
    diagnostics.some(
      (message) => message.includes('extension host home=') && message.includes('PATH='),
    ),
  );
  assert.ok(runtimeMessages.some((message) => message.includes('2.1.351 (Claude Code) detected')));
  assert.equal(nativeTerminals, 0);
  assert.ok(subscriptions.includes(settingsDisposable));
  for (const id of [
    'orpheus.signIn',
    'orpheus.disconnectAccount',
    'orpheus.configureAgent',
    'orpheus.delegateTask',
    'orpheus.newChat',
    'orpheus.history',
    'orpheus.settings',
  ])
    assert.equal(commands.has(id), true);
  commands.get('orpheus.manageAgents')!('settings');
  assert.ok(panel.webview.html.includes('data-initial-section="settings"'));
  commands.get('orpheus.manageAgents')!();
  commands.get('orpheus.manageAgents')!('settings');
  assert.equal(panelsCreated, 1);
  assert.equal(revealed, 2);
  assert.equal(panelMessages.length, 1);
  assert.equal((panelMessages[0] as { type: string }).type, 'showSection');
  assert.equal((panelMessages[0] as { section: string }).section, 'settings');
  const waitFor = async (check: () => boolean) => {
    for (let i = 0; i < 200 && !check(); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(check(), JSON.stringify(panelMessages.at(-1)));
  };
  const lastState = () =>
    (
      panelMessages
        .slice()
        .reverse()
        .find((message) => (message as { type: string }).type === 'state') as
        | {
            state: import('../../../src/ui/management/managementProtocol.ts').ManagementRenderState;
          }
        | undefined
    )?.state;
  receiveManagement({
    type: 'createAgent',
    agent: { alias: 'claude', accountId: created[0].id, provider: 'claude' },
  });
  await waitFor(() => lastState()?.agents.length === 1);
  assert.equal(lastState()!.agents[0].status, 'executionBlocked');
  assert.equal(lastState()!.claudeAccountManagementAvailable, true);
  assert.equal(lastState()!.claudeAvailable, true);
  receiveManagement({ type: 'reauthenticateAccount', id: created[0].id });
  await waitFor(() => lastState()?.accounts[0]?.claude?.authentication === 'authenticated');
  assert.equal(nativeTerminals, 1);
  assert.equal(terminalDisposed, true);
  assert.deepEqual(JSON.parse(await readFile(marker, 'utf8')), ['auth', 'status']);
  // Authenticated + runtime available + installed host: inference is now ready and the
  // agent becomes selectable, even though no turn has run yet to establish a live connection.
  assert.equal(lastState()!.accounts[0].connected, false);
  assert.equal(lastState()!.accounts[0].claude!.inferenceReady, true);
  assert.equal(lastState()!.accounts[0].claude!.delegation, 'requiresAuthorization');
  assert.equal(lastState()!.agents[0].status, 'accountDisconnected');
  receiveManagement({ type: 'disconnectAccount', id: created[0].id });
  await waitFor(() => lastState()?.accounts.length === 0);
  assert.equal(lastState()!.agents[0].status, 'accountRemoved');
  assert.deepEqual(signInErrors, []);
  for (const item of subscriptions) item.dispose();
  await deactivate();
  await host.exit();

  await rm(runtimeDirectory, { recursive: true, force: true });
});

test('an existing Claude account is checked at activation, before any agent uses it or any manual action', async () => {
  const commands = new Map<string, (section?: string) => unknown>();
  const subscriptions: { dispose: () => void }[] = [];
  const disposable = { dispose() {} };
  let chatProvider!: { view: unknown; refresh: () => Promise<void> };
  const runtimeDirectory = await mkdtemp(join(tmpdir(), 'orpheus-runtime-boot-check-'));
  const storageDirectory = join(runtimeDirectory, 'storage');
  const executable = join(
    runtimeDirectory,
    process.platform === 'win32' ? 'claude-test.exe' : 'claude-test',
  );
  await writeFile(
    executable,
    `#!${process.execPath}\nconst args=process.argv.slice(2); if(args.join(' ')==='--version') console.log('2.1.351 (Claude Code)'); else if(args.join(' ')==='auth status') console.log(JSON.stringify({authMethod:'claude.ai', configDirectory:process.env.CLAUDE_CONFIG_DIR})); else process.exitCode=2;\n`,
  );
  await chmod(executable, 0o700);
  const configDirectory = join(storageDirectory, 'claude', 'preexisting');
  await mkdir(configDirectory, { recursive: true });
  const storage = new FileStorage(storageDirectory);
  const accounts = new AccountStore(storage);
  await accounts.create({
    id: 'preexisting',
    label: 'Claude account',
    provider: 'claude',
    credentialHandle: { configDirectory, executable },
  });
  await new AgentStore(storage, accounts).create({
    id: 'claude-agent',
    alias: 'claude',
    provider: 'claude',
    accountId: 'preexisting',
  });
  const host = ownershipHost();
  const { activate, deactivate } = await loadHostModule<typeof import('../../../src/extension.ts')>(
    fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
    {
      ExtensionMode: { Production: 1, Development: 2, Test: 3 },
      Uri: {
        joinPath: (base: { fsPath: string }, ...paths: string[]) => ({
          fsPath: join(base.fsPath, ...paths),
        }),
        file: (path: string) => ({ fsPath: path }),
      },
      commands: {
        registerCommand: (id: string, handler: (section?: string) => unknown) => {
          commands.set(id, handler);
          return disposable;
        },
      },
      workspace: {
        isTrusted: true,
        getConfiguration: () => ({
          get: (_key: string, fallback: unknown) => fallback,
          inspect: () => ({ globalValue: executable, workspaceValue: '/must-not-execute' }),
        }),
        onDidChangeConfiguration: () => disposable,
      },
      window: {
        showInformationMessage: async () => undefined,
        showWarningMessage: async () => undefined,
        showErrorMessage: async () => undefined,
        createWebviewPanel: () => ({
          reveal: () => {},
          onDidDispose: () => disposable,
          webview: {
            html: '',
            cspSource: 'local:',
            asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
            onDidReceiveMessage: () => disposable,
            postMessage: () => {},
          },
        }),
        registerWebviewViewProvider: (id: string, provider: unknown) => {
          if (id === 'orpheus.chatView') chatProvider = provider as typeof chatProvider;
          return disposable;
        },
        createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
      },
      ViewColumn: { Active: 1 },
    },
    { ...nodeExecutableModules(executable), ...host.modules },
  );
  await activate({
    extensionMode: 2,
    globalStorageUri: { fsPath: storageDirectory },
    extensionUri: { fsPath: '/unused-extension' },
    secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
    workspaceState: { get: (_key: string, fallback: unknown) => fallback },
    subscriptions,
  } as never);
  const states: unknown[] = [];
  chatProvider.view = {
    webview: {
      postMessage: (message: { type: string; state?: unknown }) => {
        if (message.type === 'state') states.push(message.state);
      },
      asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
    },
  };
  // The boot-time check runs as soon as activate() returns, asynchronously, and posts its own
  // refreshed state once done; poll for that rather than asserting on the very first render,
  // without this test ever manually checking authentication or submitting a prompt itself.
  await chatProvider.refresh();
  const settled = () => (states.at(-1) as { warning: string } | undefined)?.warning === '';
  for (let i = 0; i < 300 && !settled(); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  const state = states.at(-1) as {
    claudeAvailable: boolean;
    warning: string;
    agents: { status: string }[];
  };
  assert.equal(state.agents.length, 1);
  assert.equal(state.claudeAvailable, true);
  assert.equal(state.warning, '');
  for (const item of subscriptions) item.dispose();
  await deactivate();
  await host.exit();
  await rm(runtimeDirectory, { recursive: true, force: true });
});
