import { dirname, resolve, sep } from 'node:path';

// Git worktrees use a .git file; existence checks must accept both files and directories.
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

export function describeWorkspace(
  path: string | null | undefined,
  folders: WorkspaceFolderLike[],
): string {
  if (!path) return 'No workspace — general conversation only';
  const matchingFolder = folders.find(
    (f) => path === f.fsPath || path.startsWith(`${f.fsPath}${sep}`),
  );
  return matchingFolder ? matchingFolder.name : path;
}
