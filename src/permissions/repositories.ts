import { lstatSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, parse, relative, sep } from 'node:path';
import type { Agent } from '../agents/agents.types.ts';

export interface Repository {
  path: string;
  access: { agentId: string; accountId: string; mode: 'readOnly' | 'workspaceWrite' }[];
}
export interface RepositoryScope {
  path: string;
  mode: 'readOnly' | 'workspaceWrite';
}

export function containsRoot(root: string, path: string) {
  const key = (value: string) => (process.platform === 'darwin' ? value.toLowerCase() : value);
  const delta = relative(key(root), key(path));
  return !isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + sep);
}
export function overlaps(a: string, b: string) {
  return containsRoot(a, b) || containsRoot(b, a);
}

export function isDrivePath(path: string) {
  return /^[a-zA-Z]:[\\/]/.test(path) && !path.slice(2).includes(':');
}

export function repositoryRoot(path: string) {
  if (process.platform === 'win32' && !isDrivePath(path))
    throw new Error('Choose a local Git repository with a drive letter.');
  const root = process.platform === 'win32' ? realpathSync.native(path) : realpathSync(path);
  if (
    (process.platform === 'win32' && !isDrivePath(root)) ||
    !statSync(root).isDirectory() ||
    root === parse(root).root ||
    containsRoot(root, realpathSync(homedir()))
  )
    throw new Error('Choose a local Git repository below the filesystem or home root.');
  let git;
  try {
    git = lstatSync(join(root, '.git'));
  } catch {
    throw new Error('Choose a Git repository root: ' + root);
  }
  if (!git.isDirectory() && !git.isFile()) throw new Error('Invalid Git metadata: ' + root);
  return root;
}

export function validateRepositories(repos: Repository[], primary?: string | null) {
  if (!primary || repos.length < 2 || repos[0].path !== repositoryRoot(primary))
    throw new Error('Select a primary repository and at least one additional repository.');
  const seen: string[] = [];
  for (const repo of repos) {
    if (repositoryRoot(repo.path) !== repo.path)
      throw new Error('Repository path changed. Review repositories.');
    if (seen.some((path) => overlaps(path, repo.path)))
      throw new Error('Duplicate or nested repositories are not allowed.');
    seen.push(repo.path);
  }
}

export function repositoryScope(
  repos: Repository[],
  agent: Agent,
  mode: string,
): RepositoryScope[] {
  if (agent.provider !== 'codex') throw new Error('Multiple repositories require Codex.');
  const scope: RepositoryScope[] = [];
  for (const repo of repos) {
    const grant = repo.access.find(
      (a) => a.agentId === agent.id && a.accountId === agent.accountId,
    );
    if (grant && (grant.mode === 'readOnly' || grant.mode === 'workspaceWrite'))
      scope.push({ path: repo.path, mode: mode === 'readOnly' ? 'readOnly' : grant.mode });
  }
  if (!scope.length)
    throw new Error('Assign repository access to @' + agent.alias + ' in Repositories.');
  return scope;
}
