import { realpath, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { parseFileReference, type FileReference } from './fileReferences.ts';

export async function resolveWorkspaceFile(
  value: string,
  workspacePath: string,
): Promise<FileReference> {
  const reference = parseFileReference(value);
  if (!reference) throw new Error('Invalid file reference');
  const root = await realpath(workspacePath);
  const path = await realpath(resolve(root, reference.path));
  const scoped = relative(root, path);
  if (isAbsolute(scoped) || scoped === '..' || scoped.startsWith(`..${sep}`))
    throw new Error('File reference is outside this conversation workspace');
  if (!(await stat(path)).isFile()) throw new Error('File reference must point to a file');
  return { ...reference, path };
}
