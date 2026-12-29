import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { ownershipHost } from '../../fixtures/vscode/windowOwnership.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { nodeExecutableModules } from '../../fixtures/nodeExecutable.ts';
import type { ManagementRenderState } from '../../../src/ui/management/managementProtocol.ts';
import type { ChatRenderState } from '../../../src/ui/chatProtocol.ts';

test(
  'Antigravity validates an existing native binding at startup without a prompt or global banner',
  lifecycle(true),
);
test(
  'Antigravity configuration revalidates once and sign-in and quota refresh update both views',
  lifecycle(false),
);

function lifecycle(restart: boolean) {
  return async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-agy-extension-'));
    const oldHome = process.env.HOME,
      oldProfile = process.env.USERPROFILE;
    process.env.HOME = dir;
    process.env.USERPROFILE = dir;
    const host = ownershipHost();
    const subscriptions: { dispose(): void }[] = [],
      commands = new Map<string, (...args: unknown[]) => unknown>();
    const executable = join(dir, process.platform === 'win32' ? 'agy-fixture.exe' : 'agy-fixture'),
      calls = join(dir, 'calls.jsonl'),
      login = join(dir, 'fixture-login'),
      exhausted = join(dir, 'fixture-exhausted');
    await writeFile(
      executable,
      `#!${process.execPath}
const fs=require('node:fs'),args=process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(args)+'\\n');
if(args[0]!=='--settings'||JSON.parse(args[1]).useG1Credits!==false)process.exit(3);
const command=args.slice(2).join(' ');
if(command==='--version')setTimeout(()=>console.log('1.5.32'),40);
else if(command==='login --status') {
 if(fs.existsSync(${JSON.stringify(login)})) console.log('Signed in as fixture@example.invalid (Google OAuth).');
 else { console.log('Not signed in.');process.exitCode=1; }
} else if(command==='models') console.log('gemini-4-hydrogen-high\\tGemini 4 High');
else if(command==='usage --json') console.log(JSON.stringify({status:'SUCCESS',command:{name:'usage',data:{groups:[{name:'Gemini Models',buckets:[{id:'weekly',remaining_fraction:fs.existsSync(${JSON.stringify(exhausted)})?0:0.75,reset_time:new Date(Date.now()+604800000).toISOString()}]}]}}}));
else process.exit(4);
`,
    );
    await chmod(executable, 0o700);
    let configured = join(dir, 'missing-agy'),
      nativeLogins = 0,
      terminalDisposed = false;
    let configurationChanged!: (event: { affectsConfiguration(key: string): boolean }) => void;
    let managementInput!: (message: unknown) => void;
    let chatProvider!: { resolveWebviewView(view: unknown): void };
    const managementMessages: { type: string; state?: ManagementRenderState }[] = [],
      chatMessages: { type: string; state?: ChatRenderState }[] = [],
      errors: string[] = [],
      logs: string[] = [];
    const disposable = { dispose() {} };
    const panel = {
      reveal() {},
      onDidDispose: () => disposable,
      webview: {
        html: '',
        cspSource: 'local:',
        asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
        onDidReceiveMessage: (handler: typeof managementInput) => {
          managementInput = handler;
          return disposable;
        },
        postMessage: (message: (typeof managementMessages)[number]) =>
          managementMessages.push(structuredClone(message)),
      },
    };
    const secrets = new Map<string, string>();
    let deactivate: (() => void) | undefined;
    const management = () =>
      managementMessages
        .slice()
        .reverse()
        .find((message) => message.type === 'state')?.state;
    const chat = () =>
      chatMessages
        .slice()
        .reverse()
        .find((message) => message.type === 'state')?.state;
    const waitFor = async (condition: () => boolean) => {
      const deadline = Date.now() + 5000;
      while (!condition() && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(
        condition(),
        JSON.stringify({ management: management(), chat: chat(), errors, logs }),
      );
    };
    try {
      const extension = await loadHostModule<typeof import('../../../src/extension.ts')>(
        fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
        {
          ExtensionMode: { Development: 2 },
          ConfigurationTarget: { Global: 1 },
          ViewColumn: { Active: 1 },
          Uri: {
            joinPath: (base: { fsPath: string }, ...parts: string[]) => ({
              fsPath: join(base.fsPath, ...parts),
            }),
            file: (path: string) => ({ fsPath: path }),
          },
          commands: {
            registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
              commands.set(id, handler);
              return disposable;
            },
          },
          workspace: {
            isTrusted: true,
            workspaceFolders: [],
            getConfiguration: () => ({
              get: (_key: string, fallback: unknown) => fallback,
              inspect: (key: string) => ({
                globalValue: key === 'antigravityExecutablePath' ? configured : undefined,
              }),
              update: async (key: string, value: string) => {
                assert.equal(key, 'antigravityExecutablePath');
                configured = value;
                configurationChanged({
                  affectsConfiguration: (name) => name === 'orpheus.antigravityExecutablePath',
                });
              },
            }),
            onDidChangeConfiguration: (handler: typeof configurationChanged) => {
              configurationChanged = handler;
              return disposable;
            },
          },
          window: {
            registerWebviewViewProvider: (_id: string, provider: typeof chatProvider) => {
              chatProvider = provider;
              return disposable;
            },
            createWebviewPanel: () => panel,
            createOutputChannel: () => ({
              appendLine: (message: string) => logs.push(message),
              dispose() {},
            }),
            showQuickPick: async (items: { provider: string }[]) =>
              items.find((item) => item.provider === 'antigravity'),
            showInputBox: async () => executable,
            showWarningMessage: async (_message: string, _options: unknown, action: string) =>
              action,
            showErrorMessage: async (message: string) => errors.push(message),
            showInformationMessage: async (message: string) => {
              if (message.startsWith('Complete Google sign-in')) {
                await writeFile(login, 'fixture native success');
                return 'Check native sign-in';
              }
            },
            createTerminal: (options: {
              shellPath: string;
              shellArgs: string[];
              strictEnv: boolean;
              env: NodeJS.ProcessEnv;
            }) => {
              nativeLogins++;
              assert.equal(options.shellPath, executable);
              assert.equal(options.strictEnv, true);
              assert.equal(options.env.HOME, dir);
              assert.equal(JSON.parse(options.shellArgs[1]).useG1Credits, false);
              assert.equal(options.shellArgs[2], 'login');
              const terminal = {
                show() {},
                dispose() {
                  terminalDisposed = true;
                },
              };
              return terminal;
            },
          },
        },
        { ...nodeExecutableModules(executable), ...host.modules },
      );
      deactivate = extension.deactivate;
      if (restart) {
        configured = executable;
        await writeFile(login, 'signed in');
        const storage = new FileStorage(join(dir, 'storage'));
        const accounts = new AccountStore(storage);
        await accounts.create({
          id: 'google',
          label: 'Google',
          provider: 'antigravity',
          credentialHandle: { kind: 'native', identity: 'fixture@example.invalid', executable },
        });
        await new AgentStore(storage, accounts).create({
          id: 'gem',
          alias: 'gem',
          provider: 'antigravity',
          accountId: 'google',
        });
      }
      await extension.activate({
        extensionMode: 2,
        globalStorageUri: { fsPath: join(dir, 'storage') },
        extensionUri: { fsPath: dir },
        workspaceState: {
          get: (_key: string, fallback: unknown) => fallback,
          update: async () => {},
        },
        secrets: {
          get: async (key: string) => secrets.get(key),
          store: async (key: string, value: string) => {
            secrets.set(key, value);
          },
          delete: async (key: string) => {
            secrets.delete(key);
          },
        },
        subscriptions,
      } as never);
      chatProvider.resolveWebviewView({
        onDidDispose: () => disposable,
        webview: {
          options: {},
          html: '',
          cspSource: 'local:',
          asWebviewUri: panel.webview.asWebviewUri,
          onDidReceiveMessage: () => disposable,
          postMessage: (message: (typeof chatMessages)[number]) =>
            chatMessages.push(structuredClone(message)),
        },
      });
      commands.get('orpheus.manageAgents')!('accounts');
      if (restart) {
        await waitFor(() => chat()?.antigravityAvailable === true);
        assert.equal(chat()!.agents[0].executionBlockedReason, undefined);
        for (const message of chatMessages) assert.ok(!message.state?.warning);
        assert.equal(nativeLogins, 0);
        const checks = await readFile(calls, 'utf8');
        assert.match(checks, /"login","--status"/);
        assert.doesNotMatch(checks, /"acp"/);
        configured = join(dir, 'missing-agy');
        configurationChanged({
          affectsConfiguration: (key) => key === 'orpheus.antigravityExecutablePath',
        });
        await waitFor(
          () =>
            chat()?.agents[0]?.executionBlockedReason?.includes(
              'Configured Antigravity executable',
            ) === true,
        );
        assert.ok(!chat()!.warning);
        managementInput({ type: 'configureAntigravityExecutable' });
        await waitFor(() => chat()?.antigravityAvailable === true);
        assert.equal(chat()!.agents[0].executionBlockedReason, undefined);
        assert.equal(nativeLogins, 0);
        return;
      }
      await commands.get('orpheus.signIn')!();
      await waitFor(() => management()?.accounts.length === 1);
      const id = management()!.accounts[0].id;
      managementInput({ type: 'configureAntigravityExecutable' });
      await waitFor(() => management()?.accounts[0].antigravity?.authentication === 'required');
      const configuredCalls = (await readFile(calls, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as string[]);
      assert.equal(
        configuredCalls.filter((args) => args[2] === '--version').length,
        1,
        'setting update must have one revalidation owner',
      );
      assert.ok(!logs.some((message) => message.includes('reset by a concurrent change')));
      managementInput({
        type: 'createAgent',
        agent: { alias: 'gem', provider: 'antigravity', accountId: id },
      });
      await waitFor(() => chat()?.agents.some((agent) => agent.alias === 'gem') === true);
      assert.equal(chat()!.antigravityAvailable, false);
      managementInput({ type: 'reauthenticateAccount', id });
      await waitFor(
        () =>
          management()?.accounts[0].antigravity?.inferenceReady === true &&
          chat()?.antigravityAvailable === true,
      );
      assert.equal(nativeLogins, 1);
      assert.equal(terminalDisposed, true);
      assert.equal(management()!.accounts[0].antigravity?.authentication, 'authenticated');
      assert.equal(management()!.modelsByAccount[id].length, 1);
      assert.equal(chat()!.agents[0].executionBlockedReason, undefined);
      await writeFile(exhausted, 'fixture quota exhausted');
      managementInput({ type: 'refreshQuota', accountId: id });
      await waitFor(
        () =>
          management()?.accounts[0].quota?.status === 'exhausted' &&
          chat()?.antigravityAvailable === false,
      );
      assert.match(chat()!.agents[0].executionBlockedReason!, /quota/);
      assert.ok(!chat()!.warning, 'Gemini failures should travel with that agent only');
      await rm(exhausted);
      managementInput({ type: 'refreshQuota', accountId: id });
      await waitFor(() => chat()?.antigravityAvailable === true);
      assert.equal(nativeLogins, 1, 'metadata refresh must not launch authentication');
      assert.deepEqual(errors, []);
      assert.ok(
        !(await readFile(calls, 'utf8')).includes('"acp"'),
        'eligibility tests must not start inference',
      );
      await deactivate?.();
    } finally {
      for (const subscription of subscriptions) subscription.dispose();
      await deactivate?.();
      await host.exit();
      if (oldHome === undefined) delete process.env.HOME;
      else process.env.HOME = oldHome;
      if (oldProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = oldProfile;
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  };
}
