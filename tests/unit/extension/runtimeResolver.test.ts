import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import type { ExtensionContext } from 'vscode';
import { loadHostModule } from '../../fixtures/vscode/loadModule.ts';

test('runtime setup respects trust, silent checks, refusal and simultaneous first use', async () => {
  const workspace = { isTrusted: false };
  const calls: string[] = [];
  let approved = false;
  const { runtimeResolver } = await loadHostModule<
    typeof import('../../../src/runtime/runtime.ts')
  >(
    fileURLToPath(new URL('../../../src/runtime/runtime.ts', import.meta.url)),
    {
      workspace,
      Uri: { joinPath: () => ({ fsPath: 'worker' }) },
      ProgressLocation: { Notification: 1 },
      window: {
        showInformationMessage: async () => {
          calls.push('prompt');
          return approved ? 'Download' : undefined;
        },
        withProgress: (_opts: unknown, run: (p: unknown, t: unknown) => unknown) =>
          run({}, { onCancellationRequested: () => ({ dispose() {} }) }),
      },
    },
    {
      'node:child_process': {
        fork: (file: string, [, provider, mode]: string[]) => {
          assert.equal(file, 'worker');
          calls.push(provider + ' ' + mode);
          const child = new EventEmitter();
          setImmediate(() => {
            child.emit('message', { path: mode === 'check' ? null : '/verified/' + provider });
            child.emit('close', 0);
          });
          return child;
        },
      },
    },
  );
  const resolve = runtimeResolver({
    globalStorageUri: { fsPath: 'storage' },
    subscriptions: [],
  } as unknown as ExtensionContext);
  await assert.rejects(resolve('claude'), /Trust/);
  assert.deepEqual(calls, []);
  workspace.isTrusted = true;
  await assert.rejects(resolve('claude', false), /Authenticate/);
  await assert.rejects(resolve('codex'), /cancelled/);
  assert.deepEqual(calls, ['claude check', 'codex check', 'prompt']);
  approved = true;
  calls.length = 0;
  const both = await Promise.all([resolve('codex'), resolve('codex')]);
  assert.deepEqual(both, ['/verified/codex', '/verified/codex']);
  assert.deepEqual(calls, ['codex check', 'prompt', 'codex download']);
  resolve.connected('codex', '/custom/codex');
  resolve.connected('claude', '/verified/codex');
  assert.equal(calls.length, 3);
  resolve.connected('codex', both[0]);
  resolve.connected('codex', both[0]);
  assert.deepEqual(calls.slice(3), ['codex cleanup']);
});
