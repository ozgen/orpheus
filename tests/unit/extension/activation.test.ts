import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';

test('bundled composition root registers sidebar and commands without connecting a provider', async () => {
  const commands = new Map<string, (section?: string) => unknown>();
  const views: string[] = [];
  const subscriptions: { dispose: () => void }[] = [];
  const disposable = { dispose() {} };
  const settingsDisposable = { dispose() {} };
  let settingsSubscriptions = 0;
  let panelsCreated = 0;
  let revealed = 0;
  const panelMessages: unknown[] = [];
  const panel = {
    reveal: () => {
      revealed++;
    },
    onDidDispose: () => disposable,
    webview: {
      html: '',
      cspSource: 'local:',
      asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => uri.fsPath }),
      onDidReceiveMessage: () => disposable,
      postMessage: (message: unknown) => panelMessages.push(message),
    },
  };
  const { activate, deactivate } = await loadHostModule<typeof import('../../../src/extension.ts')>(
    fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
    {
      Uri: {
        joinPath: (base: { fsPath: string }, ...paths: string[]) => ({
          fsPath: join(base.fsPath, ...paths),
        }),
      },
      commands: {
        registerCommand: (id: string, handler: (section?: string) => unknown) => {
          commands.set(id, handler);
          return disposable;
        },
      },
      workspace: {
        onDidChangeConfiguration: () => {
          settingsSubscriptions++;
          return settingsDisposable;
        },
      },
      window: {
        createWebviewPanel: () => {
          panelsCreated++;
          return panel;
        },
        registerWebviewViewProvider: (id: string) => {
          views.push(id);
          return disposable;
        },
        createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
      },
      ViewColumn: { Active: 1 },
    },
  );
  activate({
    globalStorageUri: { fsPath: '/unused-test-storage' },
    extensionUri: { fsPath: '/unused-extension' },
    secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
    workspaceState: { get: (_key: string, fallback: unknown) => fallback },
    subscriptions,
  } as never);
  assert.equal(views[0], 'orpheus.chatView');
  assert.equal(settingsSubscriptions, 1);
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
  for (const item of subscriptions) item.dispose();
  deactivate();
});
