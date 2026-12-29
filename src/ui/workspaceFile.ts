import { realpath, stat, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep, dirname, basename, join } from 'node:path';
import { parseFileReference } from './fileReferences.ts';

function isWithinRoot(root: string, path: string): boolean {
  const scoped = relative(root, path);
  return !isAbsolute(scoped) && scoped !== '..' && !scoped.startsWith(`..${sep}`);
}

function checkScope(root: string, path: string): void {
  if (!isWithinRoot(root, path))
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

function checkLocalPath(path: string): void {
  if (
    /^[\\/]{2}/.test(path) ||
    (process.platform === 'win32' && /:/.test(path.replace(/^[a-z]:[\\/]/i, '')))
  )
    throw new Error('Only local file paths can be previewed');
}

function sensitivePath(path: string): boolean {
  return (
    path
      .split(sep)
      .some((part) =>
        /^\.|^(?:id_(?:rsa|dsa|ecdsa|ed25519)|credentials?|secrets?|tokens?|passwords?)(?:[._-]|$)|\.(?:pem|key|p12|pfx|kdbx)$/i.test(
          part,
        ),
      ) || /^\/(?:private\/)?(?:etc|proc|sys|dev|root)\//.test(path)
  );
}

export async function resolvePreviewFile(value: string, roots: string[]) {
  const reference = parseFileReference(value);
  if (!reference) throw new Error('Invalid file reference');
  let path = reference.path;
  if (process.platform === 'win32' && /^file:/i.test(value.trim()))
    path = path.replace(/^\/(?=[a-z]:\/)/i, '');
  checkLocalPath(path);
  const absolute = isAbsolute(path);
  if (!absolute && !roots.length)
    throw new Error('Use an absolute file path or select a workspace.');
  const candidates = absolute ? [path] : roots.map((root) => resolve(root, path));
  const matches = new Set<string>();
  for (const candidate of candidates) {
    try {
      const target = await realpath(candidate);
      checkLocalPath(target);
      if ((await stat(target)).isFile()) matches.add(target);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
  if (!matches.size) throw new Error('File not found or not a regular file.');
  if (matches.size > 1) throw new Error('Multiple repositories match. Use an absolute file path.');
  const [target] = matches;
  const scoped = await Promise.all(
    roots.map(async (root) => {
      const canonical = await realpath(root).catch(() => undefined);
      return canonical && isWithinRoot(canonical, target);
    }),
  );
  return {
    ...reference,
    path: target,
    confirm: !scoped.some(Boolean) && (!absolute || sensitivePath(target) || sensitivePath(path)),
  };
}
