import { fork } from 'node:child_process';
import { join } from 'node:path';
import { familySync, GLIBC } from 'detect-libc';
import * as vscode from 'vscode';
import manifest from './manifest.json' with { type: 'json' };

type Runtime = 'codex' | 'copilot' | 'claude';

// Use a plain Node child. Direct HTTPS requests stalled in the F5 host's proxy layer.
export function runtimeResolver(context: vscode.ExtensionContext) {
  const root = join(context.globalStorageUri.fsPath, 'runtimes');
  const worker = vscode.Uri.joinPath(context.extensionUri, 'dist', 'runtimeWorker.js').fsPath;
  const pins = manifest[(process.platform + '-' + process.arch) as keyof typeof manifest];
  const verified = new Map<Runtime, string>();
  const cleaning = new Set<Runtime>();
  const pending = new Map<Runtime, Promise<string>>();
  const lifetime = new AbortController();
  context.subscriptions.push({ dispose: () => lifetime.abort() });

  function run(provider: Runtime, mode: 'check' | 'download' | 'cleanup', signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<{ path: string | null; busy?: boolean }>((resolve, reject) => {
      const child = fork(worker, [root, provider, mode, String(process.pid)], {
        execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        windowsHide: true,
      });
      const stop = () => {
        if (child.connected) child.send('cancel', () => {});
      };
      signal.addEventListener('abort', stop, { once: true });
      let result: { path: string | null; error?: string; busy?: boolean } | undefined;
      child.once('message', (message) => {
        result = message as typeof result;
      });
      child.once('error', reject);
      child.once('close', (code) => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) reject(Error('Runtime preparation cancelled'));
        else if (code !== 0 || !result || result.error)
          reject(Error(result?.error ?? 'Runtime worker stopped unexpectedly'));
        else resolve(result);
      });
    });
  }

  async function prepare(provider: Runtime, interactive: boolean) {
    if (!vscode.workspace.isTrusted)
      throw Error('Trust this workspace before installing provider runtimes');
    if (process.platform === 'linux' && familySync() !== GLIBC)
      throw Error('Managed Linux runtimes require glibc');
    const { path: cached } = await run(provider, 'check', lifetime.signal);
    if (cached) return cached;
    if (!interactive)
      throw Error(
        'Select Authenticate to download ' +
          provider +
          ' ' +
          pins[provider].version +
          '. Your existing account is preserved.',
      );
    const answer = await vscode.window.showInformationMessage(
      `Download the official ${provider} ${pins[provider].version} runtime from registry.npmjs.org? Orpheus verifies the archive and keeps your account settings and chats. Older managed versions are removed only after a successful connection and when unused. The provider’s license applies.`,
      { modal: true },
      'Download',
    );
    if (answer !== 'Download') throw Error('Runtime download cancelled');
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Orpheus · Installing ' + provider + ' ' + pins[provider].version,
        cancellable: true,
      },
      async (_, token) => {
        const controller = new AbortController();
        const cancel = token.onCancellationRequested(() => controller.abort());
        try {
          const { path } = await run(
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
  const resolve = (provider: Runtime, interactive = true): Promise<string> => {
    const current = pending.get(provider);
    if (current) return current;
    const preparePath = async () => {
      const path = await prepare(provider, interactive);
      verified.set(provider, path);
      return path;
    };
    if (!interactive) return preparePath();
    const work = preparePath().finally(() => pending.delete(provider));
    pending.set(provider, work);
    return work;
  };

  // The download, version probe and sign-in helpers never activate an upgrade.
  function connected(provider: Runtime, executable: string) {
    if (
      !executable ||
      verified.get(provider) !== executable ||
      cleaning.has(provider) ||
      lifetime.signal.aborted
    )
      return;
    cleaning.add(provider);
    const attempt = async () => {
      try {
        const { busy } = await run(provider, 'cleanup', lifetime.signal);
        if (busy && !lifetime.signal.aborted) {
          const timer = setTimeout(() => {
            lifetime.signal.removeEventListener('abort', stop);
            void attempt();
          }, 60_000);
          const stop = () => clearTimeout(timer);
          lifetime.signal.addEventListener('abort', stop, { once: true });
          timer.unref();
          return;
        }
      } catch (error) {
        if (!lifetime.signal.aborted) console.warn('Orpheus deferred runtime cleanup', error);
      }
      cleaning.delete(provider);
    };
    void attempt();
  }
  return Object.assign(resolve, { connected });
}
