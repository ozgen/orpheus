import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { ExecutionOwnership } from '../../../src/storage/executionOwnership.ts';

test('legacy ownership records cannot block repeated single-host activation, chat or Management', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-development-reload-'));
  try {
    const legacy = ExecutionOwnership.acquire(dir, 'obsolete-fixture-boot')!;
    legacy.onCleanup(async () => {
      throw new Error('historic uncertainty');
    });
    assert.equal(await legacy.close(), false);
    const storage = new FileStorage(dir);
    await storage.write('accounts/fixture', {
      id: 'fixture',
      label: 'Fixture',
      provider: 'codex',
      credentialHandle: {},
    });
    await storage.write('agents/fixture', {
      id: 'fixture',
      alias: 'fixture',
      provider: 'codex',
      accountId: 'fixture',
    });
    const account = await readFile(join(dir, 'accounts/fixture.json'), 'utf8');
    const agent = await readFile(join(dir, 'agents/fixture.json'), 'utf8');
    const state = new Map();
    for (let cycle = 0; cycle < 3; cycle++) {
      const commands = new Map<string, (...args: unknown[]) => unknown>();
      const subscriptions: { dispose(): void }[] = [];
      const disposable = { dispose() {} };
      let chat: { resolveWebviewView(view: unknown): void } | undefined;
      const warnings: string[] = [];
      const webview = () => ({
        html: '',
        cspSource: 'fixture:',
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: () => disposable,
        postMessage: async () => true,
      });
      const api = {
        ExtensionMode: { Development: 2 },
        ViewColumn: { Active: 1 },
        Uri: {
          joinPath: (base: { fsPath: string }, ...parts: string[]) => ({
            fsPath: join(base.fsPath, ...parts),
            toString() {
              return this.fsPath;
            },
          }),
        },
        commands: {
          registerCommand: (id: string, fn: (...args: unknown[]) => unknown) => {
            commands.set(id, fn);
            return disposable;
          },
          executeCommand: async () => {},
        },
        workspace: {
          isTrusted: true,
          getConfiguration: () => ({
            get: (_key: string, fallback: unknown) => fallback,
            inspect: () => ({}),
          }),
          onDidChangeConfiguration: () => disposable,
        },
        window: {
          createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
          registerWebviewViewProvider: (_id: string, provider: typeof chat) => {
            chat = provider;
            return disposable;
          },
          createWebviewPanel: () => ({
            webview: webview(),
            reveal() {},
            onDidDispose: () => disposable,
          }),
          showWarningMessage: async (message: string) => {
            warnings.push(message);
          },
          showErrorMessage: async (message: string) => {
            throw new Error(message);
          },
        },
      };
      const extension = await loadHostModule<typeof import('../../../src/extension.ts')>(
        fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
        api,
      );
      extension.activate({
        extensionMode: 2,
        globalStorageUri: { fsPath: dir },
        extensionUri: { fsPath: dir },
        subscriptions,
        workspaceState: {
          get: (key: string, fallback: unknown) => state.get(key) ?? fallback,
          update: async (key: string, value: unknown) => {
            state.set(key, value);
          },
        },
        secrets: {
          get: async () => undefined,
          store: async () => {
            throw new Error('unexpected credential write');
          },
          delete: async () => {
            throw new Error('unexpected credential deletion');
          },
        },
      } as never);
      assert.ok(commands.has('orpheus.signIn'));
      assert.ok(chat);
      const view = {
        webview: webview(),
        onDidDispose: () => disposable,
        onDidChangeVisibility: () => disposable,
      };
      chat.resolveWebviewView(view);
      assert.match(view.webview.html, /Ask your agent|textarea/);
      await commands.get('orpheus.openChat')!();
      await commands.get('orpheus.manageAgents')!('accounts');
      assert.equal(warnings.length, 0);
      for (const item of subscriptions) item.dispose();
      await extension.deactivate();
      assert.equal(await readFile(join(dir, 'accounts/fixture.json'), 'utf8'), account);
      assert.equal(await readFile(join(dir, 'agents/fixture.json'), 'utf8'), agent);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
