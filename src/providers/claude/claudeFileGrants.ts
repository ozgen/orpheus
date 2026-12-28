import { randomUUID } from 'node:crypto';
import { realpath, lstat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { SecretStore } from '../../accounts/secretStore.types.ts';
import { resolveWorkspacePath } from '../../ui/workspaceFile.ts';

export const fileTools = ['Read', 'Edit', 'Write'] as const;
type FileTool = (typeof fileTools)[number];
export interface FileScope {
  accountId: string;
  agentId: string;
  workspace: string;
  configuration: string;
  tool: FileTool;
}
export interface FileGrant extends FileScope {
  id: string;
  sessionId?: string;
}
const key = 'orpheus.claude-file-grants.v1';

// The CLI may change its working directory. Never infer the target of a relative path.
export async function eligibleFileTool(
  tool: string,
  input: Record<string, unknown>,
  cwd: string,
): Promise<FileTool | undefined> {
  const name = fileTools.find((t) => t === tool);
  const path = input.file_path;
  if (!name || typeof path !== 'string' || !isAbsolute(path) || path.split(/[\\/]/).includes('..'))
    return;
  try {
    const root = await realpath(cwd);
    const target = await resolveWorkspacePath(path, cwd, name === 'Write');
    const local = relative(cwd, path);
    if (
      !local ||
      isAbsolute(local) ||
      local.split(sep).some((part) => part.startsWith('.') || part.includes(':')) ||
      resolve(root, local) !== target
    )
      return;
    try {
      const info = await lstat(target);
      if (!info.isFile() || info.nlink !== 1) return;
    } catch (error) {
      if (name !== 'Write' || (error as NodeJS.ErrnoException).code !== 'ENOENT') return;
    }
    return name;
  } catch {
    return;
  }
}

function matches(grant: FileGrant, scope: FileScope) {
  return (
    grant.accountId === scope.accountId &&
    grant.agentId === scope.agentId &&
    grant.configuration === scope.configuration &&
    grant.workspace === scope.workspace &&
    grant.tool === scope.tool
  );
}

export class ClaudeFileGrants {
  private temporary: FileGrant[] = [];
  private tail: Promise<unknown> = Promise.resolve();
  private readonly secrets: SecretStore;
  constructor(secrets: SecretStore) {
    this.secrets = secrets;
  }
  private run<T>(fn: () => Promise<T>) {
    const result = this.tail.then(fn, fn);
    this.tail = result;
    return result;
  }
  private async read(): Promise<FileGrant[]> {
    const raw = await this.secrets.get(key);
    if (raw === undefined) return [];
    const items: unknown = JSON.parse(raw);
    if (
      !Array.isArray(items) ||
      !items.every(
        (g) =>
          g &&
          g.sessionId === undefined &&
          fileTools.includes(g.tool) &&
          ['id', 'accountId', 'agentId', 'configuration', 'workspace'].every(
            (field) => typeof g[field] === 'string' && g[field],
          ),
      )
    )
      throw new Error('Invalid Claude file permissions');
    return items;
  }
  list() {
    return this.run(async () => [...this.temporary, ...(await this.read())]);
  }
  async find(scope: FileScope, sessionId: string) {
    return (await this.list()).find(
      (g) => matches(g, scope) && (g.sessionId === undefined || g.sessionId === sessionId),
    );
  }
  remember(scope: FileScope, sessionId: string, mode: 'conversation' | 'workspace') {
    return this.run(async () => {
      const saved = await this.read();
      if (saved.some((g) => matches(g, scope))) return;
      const grant: FileGrant = { ...scope, id: randomUUID() };
      if (mode === 'conversation') {
        if (!this.temporary.some((g) => matches(g, scope) && g.sessionId === sessionId))
          this.temporary.push({ ...grant, sessionId });
      } else {
        await this.secrets.store(key, JSON.stringify([...saved, grant]));
        this.temporary = this.temporary.filter((g) => !matches(g, scope));
      }
    });
  }
  revoke(id: string) {
    return this.remove((g) => g.id === id);
  }
  invalidateAgent(agentId: string) {
    return this.remove((g) => g.agentId === agentId);
  }
  invalidate(accountId: string) {
    return this.remove((g) => g.accountId === accountId);
  }
  forgetSession(sessionId: string) {
    return this.run(async () => {
      this.temporary = this.temporary.filter((g) => g.sessionId !== sessionId);
    });
  }
  private remove(predicate: (g: FileGrant) => boolean) {
    return this.run(async () => {
      this.temporary = this.temporary.filter((g) => !predicate(g));
      const saved = await this.read();
      const keep = saved.filter((g) => !predicate(g));
      if (keep.length !== saved.length) await this.secrets.store(key, JSON.stringify(keep));
    });
  }
}
