export interface FileReference {
  path: string;
  line: number;
  column: number;
}

export function parseFileReference(value: string): FileReference | undefined {
  let input = value.trim();
  if (!input || /[\u0000-\u001f]/.test(input)) return undefined;
  if (/^file:/i.test(input)) {
    try {
      const uri = new URL(input);
      if (uri.hostname && uri.hostname !== 'localhost') return undefined;
      input = decodeURIComponent(uri.pathname) + uri.hash;
    } catch {
      return undefined;
    }
  } else {
    try {
      input = decodeURIComponent(input);
    } catch {
      /* Literal percent in a filename. */
    }
  }
  if (/[\u0000-\u001f]/.test(input)) return undefined;
  const match = input.match(/^(.*?)(?:#L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?|:(\d+)(?::(\d+))?)?$/);
  if (!match) return undefined;
  const path = match[1];
  if (/^[a-z][a-z\d+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return undefined;
  if (
    !path ||
    /[?#]/.test(path) ||
    (!/(?:^|[\\/])[^\\/]+\.[a-z\d_-]+$/i.test(path) &&
      !((match[2] || match[4]) && /(?:^|[\\/])[\w.@-]+$/.test(path)))
  )
    return undefined;
  const line = Number(match[2] ?? match[4] ?? 1);
  const column = Number(match[3] ?? match[5] ?? 1);
  if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1)
    return undefined;
  return { path, line, column };
}

export function fileReferenceLabel(reference: FileReference): string {
  const name = reference.path.split(/[\\/]/).at(-1) ?? reference.path;
  return `${name}:${reference.line}${reference.column > 1 ? `:${reference.column}` : ''}`;
}

export function externalLink(value: string): string | undefined {
  try {
    const uri = new URL(value);
    return ['https:', 'http:'].includes(uri.protocol) ? uri.href : undefined;
  } catch {
    return undefined;
  }
}
