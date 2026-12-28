import { fork } from 'node:child_process';
import { join } from 'node:path';
import { familySync, GLIBC } from 'detect-libc';
import * as vscode from 'vscode';

type Runtime = 'codex' | 'copilot' | 'claude';

// Use a plain Node child. Direct HTTPS requests stalled in the F5 host's proxy layer.
export function runtimeResolver(context: vscode.ExtensionContext) {
  const root = join(context.globalStorageUri.fsPath, 'runtimes');
  const worker = vscode.Uri.joinPath(context.extensionUri, 'dist', 'runtimeWorker.js').fsPath;
  const pending = new Map<Runtime, Promise<string>>();
  const lifetime = new AbortController();
  context.subscriptions.push({ dispose: () => lifetime.abort() });

  function run(provider: Runtime, mode: 'check' | 'download', signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<string | null>((resolve, reject) => {
      const child = fork(worker, [root, provider, mode], {
        execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        windowsHide: true,
      });
      const stop = () => {
        if (child.connected) child.send('cancel', () => {});
      };
      signal.addEventListener('abort', stop, { once: true });
      let result: { path: string | null; error?: string } | undefined;
      child.once('message', (message) => {
        result = message as typeof result;
      });
      child.once('error', reject);
      child.once('close', (code) => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) reject(Error('Runtime preparation cancelled'));
        else if (code !== 0 || !result || result.error)
          reject(Error(result?.error ?? 'Runtime worker stopped unexpectedly'));
        else resolve(result.path);
      });
    });
  }

  async function prepare(provider: Runtime, interactive: boolean) {
    if (!vscode.workspace.isTrusted)
      throw Error('Trust this workspace before installing provider runtimes');
    if (process.platform === 'linux' && familySync() !== GLIBC)
      throw Error('Managed Linux runtimes require glibc');
    const cached = await run(provider, 'check', lifetime.signal);
    if (cached) return cached;
    if (!interactive) throw Error('Select Authenticate to download the ' + provider + ' runtime.');
    const answer = await vscode.window.showInformationMessage(
      'Download the official ' +
        provider +
        ' runtime from registry.npmjs.org into Orpheus storage? The provider’s license applies. Orpheus verifies the pinned archive before installation.',
      { modal: true },
      'Download',
    );
    if (answer !== 'Download') throw Error('Runtime download cancelled');
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Orpheus · Installing ' + provider,
        cancellable: true,
      },
      async (_, token) => {
        const controller = new AbortController();
        const cancel = token.onCancellationRequested(() => controller.abort());
        try {
          const path = await run(
            provider,
            'download',
            AbortSignal.any([lifetime.signal, controller.signal]),
          );
          if (!path) throw Error('Missing installed runtime');
          return path;
        } finally {
          cancel.dispose();
        }
      },
    );
  }
  return (provider: Runtime, interactive = true): Promise<string> => {
    const current = pending.get(provider);
    if (current) return current;
    if (!interactive) return prepare(provider, false);
    const work = prepare(provider, true).finally(() => pending.delete(provider));
    pending.set(provider, work);
    return work;
  };
}
