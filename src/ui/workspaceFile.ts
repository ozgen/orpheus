import { realpath, stat, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep, dirname, basename, join } from 'node:path';
import { parseFileReference, type FileReference } from './fileReferences.ts';

function checkScope(root: string, path: string): void {
  const scoped = relative(root, path);
  if (isAbsolute(scoped) || scoped === '..' || scoped.startsWith(`..${sep}`))
    throw new Error('File reference is outside this conversation workspace');
}

export async function resolveWorkspacePath(
  value: string,
  workspacePath: string,
  allowMissing = false,
): Promise<string> {
  if (!value || /[\u0000-\u001f]/.test(value)) throw new Error('Invalid workspace path');
  const root = await realpath(workspacePath);
  let candidate = resolve(root, value);
  const missing: string[] = [];
  for (;;) {
    try {
      const canonical = await realpath(candidate);
      const path = join(canonical, ...missing);
      checkScope(root, path);
      return path;
    } catch (error) {
      if (!allowMissing || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      try {
        if ((await lstat(candidate)).isSymbolicLink())
          throw new Error('File reference is an unavailable symlink');
      } catch (entryError) {
        if ((entryError as NodeJS.ErrnoException).code !== 'ENOENT') throw entryError;
      }
      const parent = dirname(candidate);
      if (parent === candidate) throw error;
      missing.unshift(basename(candidate));
      candidate = parent;
    }
  }
}

export async function resolveWorkspaceFile(
  value: string,
  workspacePath: string,
): Promise<FileReference> {
  const reference = parseFileReference(value);
  if (!reference) throw new Error('Invalid file reference');
  const path = await resolveWorkspacePath(reference.path, workspacePath);
  if (!(await stat(path)).isFile()) throw new Error('File reference must point to a file');
  return { ...reference, path };
}
