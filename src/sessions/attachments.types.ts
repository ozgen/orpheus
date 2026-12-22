export interface AttachmentRef {
  id: string; // the only key ever used to address the file on disk or in messages
  originalName: string; // display only — never used to build a filesystem path
  kind: 'image' | 'text' | 'source' | 'log' | 'pdf';
  mimeType: string;
  sizeBytes: number; // actual decoded size, never a claimed size
  storagePath: string; // resolved/validated host-side only; never trusted from the webview
  status: 'ready' | 'unsupported' | 'tooLarge' | 'removed';
  statusDetail?: string; // shown verbatim in the UI when not 'ready'
  addedAt: string;
}

export const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const MAX_PDF_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_AGGREGATE_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PROMPT = 10;

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const SOURCE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'go',
  'rs',
  'java',
  'kt',
  'rb',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'swift',
  'php',
  'sh',
  'bash',
  'zsh',
  'sql',
  'md',
  'markdown',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'xml',
  'html',
  'css',
  'scss',
  'vue',
  'svelte',
]);

function extensionOf(name: string): string {
  const match = /\.([^./\\]+)$/.exec(name);
  return match ? match[1].toLowerCase() : '';
}

// A NUL byte in the first 8000 bytes is treated as binary (the git/diff heuristic).
export function looksBinary(bytes: Buffer): boolean {
  const scanLength = Math.min(bytes.length, 8000);
  for (let i = 0; i < scanLength; i++) if (bytes[i] === 0) return true;
  return false;
}

export interface DetectedKind {
  kind: AttachmentRef['kind'];
  mimeType: string;
}

// Returns undefined for binary content outside the image allowlist; callers reject it as 'unsupported'.
export function detectAttachmentKind(
  originalName: string,
  declaredMimeType: string | undefined,
  bytes: Buffer,
): DetectedKind | undefined {
  const extension = extensionOf(originalName);
  if (
    IMAGE_EXTENSIONS.has(extension) ||
    (declaredMimeType && IMAGE_MIME_TYPES.has(declaredMimeType))
  )
    return {
      kind: 'image',
      mimeType: declaredMimeType ?? `image/${extension === 'jpg' ? 'jpeg' : extension}`,
    };
  if (
    extension === 'pdf' ||
    declaredMimeType === 'application/pdf' ||
    bytes.subarray(0, 5).toString('latin1') === '%PDF-'
  )
    return { kind: 'pdf', mimeType: 'application/pdf' };
  if (extension === 'log') return { kind: 'log', mimeType: 'text/plain' };
  if (SOURCE_EXTENSIONS.has(extension)) return { kind: 'source', mimeType: 'text/plain' };
  if (!looksBinary(bytes)) return { kind: 'text', mimeType: 'text/plain' };
  return undefined;
}
