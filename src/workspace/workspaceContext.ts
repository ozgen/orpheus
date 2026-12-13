import { dirname, resolve } from 'node:path';

/**
 * Pure, no `vscode` import — unit-testable directly. Walks up from
 * `startPath` looking for a `.git` entry (file or directory — git worktrees
 * use a `.git` FILE pointing at the real gitdir, so existence alone is
 * enough; no parsing needed). Stops at the filesystem root.
 */
export function findGitRoot(
  startPath: string,
  exists: (path: string) => boolean,
): string | undefined {
  let dir = resolve(startPath);
  for (;;) {
    if (exists(resolve(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export interface WorkspaceFolderLike {
  fsPath: string;
  name: string;
}

/** A short label for display in the chat header, never a raw absolute path dump. */
export function describeWorkspace(
  path: string | null | undefined,
  folders: WorkspaceFolderLike[],
): string {
  if (!path) return 'No workspace — general conversation only';
  const matchingFolder = folders.find((f) => path === f.fsPath || path.startsWith(`${f.fsPath}/`));
  return matchingFolder ? matchingFolder.name : path;
}
