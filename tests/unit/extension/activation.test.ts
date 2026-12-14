import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';

test('bundled composition root registers sidebar and commands without connecting a provider', async () => {
  const commands = new Map<string, () => unknown>();
  const views: string[] = [];
  const subscriptions: { dispose: () => void }[] = [];
  const disposable = { dispose() {} };
  const { activate, deactivate } = await loadHostModule<typeof import('../../../src/extension.ts')>(
    fileURLToPath(new URL('../../../src/extension.ts', import.meta.url)),
    {
      Uri: {
        joinPath: (base: { fsPath: string }, ...paths: string[]) => ({
          fsPath: join(base.fsPath, ...paths),
        }),
      },
      commands: {
        registerCommand: (id: string, handler: () => unknown) => {
          commands.set(id, handler);
          return disposable;
        },
      },
      window: {
        registerWebviewViewProvider: (id: string) => {
          views.push(id);
          return disposable;
        },
        createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
      },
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
  for (const item of subscriptions) item.dispose();
  deactivate();
});
