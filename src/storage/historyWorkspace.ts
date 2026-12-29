import { randomUUID } from 'node:crypto';
import { watchFile, unwatchFile } from 'node:fs';
import { rename, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FileStorage } from './storage.ts';
import { workspaceScope, type WorkspaceScope } from './workspaceStorage.ts';

export interface HistoryWorkspace {
  folder?: string;
  file?: string;
}

export async function rememberWorkspace(scope: WorkspaceScope, location: HistoryWorkspace) {
  if (scope.id === 'empty' || (!location.folder && !location.file)) return;
  await new FileStorage(scope.root).write('history-workspace', location);
}

// A chat can run from a Git root or fallback directory outside the VS Code workspace.
export async function resolveHistoryWorkspace(
  profile: string,
  owner: string,
  workingFolder?: string | null,
) {
  if (owner === 'legacy' && workingFolder && isAbsolute(workingFolder)) {
    owner = (await workspaceScope(profile, workingFolder)).id;
  }
  if (!/^[a-f0-9]{64}$/.test(owner)) return;
  const saved = await new FileStorage(join(profile, 'workspaces', owner)).read<HistoryWorkspace>(
    'history-workspace',
  );
  const file = saved?.file;
  const folder = saved?.folder ?? workingFolder ?? undefined;
  if (file && !file.startsWith('file:')) return;
  const path = file ? fileURLToPath(file) : folder;
  if (!path || !isAbsolute(path)) return;
  const info = await stat(path).catch(() => undefined);
  if (file ? !info?.isFile() || !path.endsWith('.code-workspace') : !info?.isDirectory()) return;
  const target = await workspaceScope(profile, folder, file);
  if (target.id !== owner) return;
  return { target, uri: file || pathToFileURL(path).toString() };
}

const requestKey = 'history-selection';
export async function requestHistorySelection(
  scope: WorkspaceScope,
  id: string,
  open: () => PromiseLike<unknown>,
) {
  const storage = new FileStorage(scope.root);
  const nonce = randomUUID();
  await storage.write(requestKey, { id, nonce, owner: scope.id, created: Date.now() });
  try {
    await open();
  } catch (error) {
    if ((await storage.read<{ nonce: string }>(requestKey))?.nonce === nonce)
      await storage.remove(requestKey);
    throw error;
  }
}

// Only the workspace owner consumes selections. No prompt or execution authority crosses windows.
export async function takeHistorySelection(scope: WorkspaceScope) {
  const key = requestKey + '-' + randomUUID();
  const storage = new FileStorage(scope.root);
  try {
    await rename(join(scope.root, requestKey + '.json'), join(scope.root, key + '.json'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  try {
    const req = await storage.read<{ id: string; owner: string; created: number }>(key);
    if (
      !req ||
      req.owner !== scope.id ||
      typeof req.id !== 'string' ||
      !req.id ||
      /[\\/]/.test(req.id) ||
      req.id === '.' ||
      req.id === '..'
    )
      return;
    // Ignore abandoned requests after a cancelled window launch.
    if (!Number.isFinite(req.created) || Date.now() - req.created > 120000) return;
    const session = await storage.read<{ id: string }>('sessions/' + req.id);
    if (session?.id === req.id) return req.id;
  } finally {
    await storage.remove(key);
  }
}

export function observeHistorySelection(
  scope: WorkspaceScope,
  select: (id: string) => Promise<void>,
  failed: (error: unknown) => void,
) {
  const path = join(scope.root, requestKey + '.json');
  let disposed = false;
  let pending = Promise.resolve();
  const refresh = () => {
    pending = pending
      .then(async () => {
        if (disposed) return;
        const id = await takeHistorySelection(scope);
        if (id && !disposed) await select(id);
      })
      .catch(failed);
  };
  watchFile(path, { persistent: false, interval: 750 }, refresh);
  refresh();
  return {
    dispose() {
      disposed = true;
      unwatchFile(path, refresh);
    },
  };
}
