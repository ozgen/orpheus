import { createHash } from 'node:crypto';
import { cp, lstat, realpath, readdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Session } from '../sessions/sessions.types.ts';
import type { SecretStore } from '../accounts/secretStore.types.ts';
import { acquireWindowOwnership } from './windowOwnership.ts';
import { AttachmentStorage } from './attachmentStorage.ts';
import { FileStorage } from './storage.ts';

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

async function canonical(path: string) {
  const absolute = await realpath(path).catch(() => resolve(path));
  return process.platform === 'darwin' || process.platform === 'win32'
    ? absolute.toLowerCase()
    : absolute;
}

export async function workspaceScope(profile: string, folder?: string, file?: string) {
  const primary = file || !folder ? undefined : await canonical(folder);
  const id = file ? digest('workspace:' + file) : primary ? digest('folder:' + primary) : 'empty';
  const root = join(profile, 'workspaces', id);
  return { profile, root, id, primary };
}
export type WorkspaceScope = Awaited<ReturnType<typeof workspaceScope>>;

export function workspaceSecrets(secrets: SecretStore, id: string): SecretStore {
  const prefix = 'orpheus.workspace.' + id + '.';
  return {
    get: (key) => secrets.get(prefix + key),
    store: (key, value) => secrets.store(prefix + key, value),
    delete: (key) => secrets.delete(prefix + key),
  };
}

// Only the workspace owner runs import. Mark completion last so interrupted copies retry.
export async function importLegacyChats(scope: WorkspaceScope) {
  const target = new FileStorage(scope.root);
  if (await target.read('legacyImported')) return;
  const legacy = new FileStorage(scope.profile);
  if (scope.primary || scope.id === 'empty') {
    for (const id of await legacy.list('sessions')) {
      const key = 'sessions/' + id;
      const session = await legacy.read<Session>(key);
      if (!session || session.id !== id) continue;
      const primary = session.workspacePath ? await canonical(session.workspacePath) : undefined;
      if (primary !== scope.primary || (await target.read(key))) continue;
      const old = join(scope.profile, 'attachments', digest(id));
      const current = join(scope.root, 'attachments', digest(id));
      const info = await lstat(old).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e;
      });
      if (info?.isDirectory()) {
        await cp(old, current, {
          recursive: true,
          filter: async (path) => !(await lstat(path)).isSymbolicLink(),
        });
      }
      const migrated = JSON.parse(JSON.stringify(session), (field, value) =>
        field === 'storagePath' && typeof value === 'string' && value.startsWith(old + sep)
          ? current + value.slice(old.length)
          : value,
      );
      await target.write(key, migrated);
    }
  }
  await target.write('legacyImported', true);
}

export interface HistoryTarget {
  read(): Promise<Session | undefined>;
  edit(change: { title: string } | { delete: true }, allowed: () => boolean): Promise<void>;
}

// Read snapshots directly. Opening a foreign SessionStore could recover or mutate another window's tasks.
export async function* otherConversations(
  scope: WorkspaceScope,
  claim: (root: string) => Promise<{ close(): void } | undefined> = acquireWindowOwnership,
) {
  const parent = join(scope.profile, 'workspaces');
  const directories = await readdir(parent, { withFileTypes: true }).catch(() => []);
  const owners = directories
    .filter((d) => d.isDirectory() && /^(empty|[a-f0-9]{64})$/.test(d.name) && d.name !== scope.id)
    .map((d) => d.name);
  for (const owner of [...owners, 'legacy']) {
    const root = owner === 'legacy' ? scope.profile : join(parent, owner);
    const dir = join(root, 'sessions');
    if (!(await lstat(dir).catch(() => undefined))?.isDirectory()) continue;
    const store = new FileStorage(root);
    for (const id of await store.list('sessions').catch(() => [])) {
      if (!id || /[\\/]/.test(id)) continue;
      const read = async () => {
        if (
          !(await lstat(root).catch(() => undefined))?.isDirectory() ||
          !(await lstat(dir).catch(() => undefined))?.isDirectory()
        )
          return;
        if (!(await lstat(join(dir, id + '.json')).catch(() => undefined))?.isFile()) return;
        const session = await store.read<Session>('sessions/' + id).catch(() => undefined);
        if (
          !session ||
          session.id !== id ||
          !Array.isArray(session.history) ||
          !Array.isArray(session.participatingAgentIds)
        )
          return;
        if (owner === 'legacy') {
          const target = await workspaceScope(scope.profile, session.workspacePath || undefined);
          if (await new FileStorage(target.root).read('legacyImported').catch(() => true)) return;
        }
        return session;
      };
      const session = await read();
      if (!session) continue;
      const legacyPath = session.workspacePath || undefined;
      const revision = digest(JSON.stringify(session));
      const edit: HistoryTarget['edit'] = async (change, allowed) => {
        // Legacy imports run under the destination workspace's ownership lock.
        const destination =
          owner === 'legacy' ? (await workspaceScope(scope.profile, legacyPath)).root : root;
        const lock = await claim(destination);
        if (!lock)
          throw new Error(
            'This workspace is open in another VS Code window. Use that window to change this conversation or close it and retry.',
          );
        try {
          const current = await read();
          if (!allowed() || !current || digest(JSON.stringify(current)) !== revision)
            throw new Error('This conversation changed. Reopen History and try again.');
          if ('title' in change) {
            await store.write('sessions/' + id, { ...current, title: change.title });
          } else {
            await store.remove('sessions/' + id);
            const attachments = join(root, 'attachments');
            if ((await lstat(attachments).catch(() => undefined))?.isDirectory())
              await new AttachmentStorage(attachments).removeSession(id);
          }
        } finally {
          lock.close();
        }
      };
      yield { owner, session, read, edit };
    }
  }
}
