import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  getDocument,
  InvalidPDFException,
  PasswordException,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

// require is unavailable in native ESM (tests); import.meta.url is unavailable in the
// esbuild CJS bundle — mirrors binaryResolver.ts's own moduleRequire() convention.
function moduleRequire(): NodeRequire {
  if (typeof require === 'function') return require;
  return createRequire(join(process.cwd(), 'package.json'));
}

// pdf.js's own isNodeJS check explicitly excludes an Electron process whose `process.type`
// isn't "browser" — true of VS Code's extension host — so its usual Node fast path (which
// defaults GlobalWorkerOptions.workerSrc and skips worker creation) never applies there,
// and getDocument() throws 'No "GlobalWorkerOptions.workerSrc" specified.' instead. Setting
// this global is pdf.js's own documented override for running the parser in-process on the
// main thread (no worker_threads, no separate worker script to locate/bundle/ship), and it
// takes effect regardless of the isNodeJS/Electron detection quirk above.
(globalThis as { pdfjsWorker?: { WorkerMessageHandler: unknown } }).pdfjsWorker = {
  WorkerMessageHandler,
};

// Ships inside pdfjs-dist itself; required for text positioning even though we never render.
// A plain filesystem path, not a file:// URL: Node's own fetchData() hands this straight to
// fs.readFile(), which treats a string argument as a literal path and accepts forward slashes
// on every platform, including Windows. pdf.js's own getFactoryUrlProp() hardcodes a trailing
// "/" check regardless of platform, so this must stay forward-slash-only even though
// node:path's join()/dirname() would otherwise produce backslashes on Windows.
export const STANDARD_FONT_DATA_URL = `${dirname(moduleRequire().resolve('pdfjs-dist/package.json')).replace(/\\/g, '/')}/standard_fonts/`;

export type PdfExtractionFailureReason =
  'encrypted' | 'invalid' | 'scanned' | 'tooLarge' | 'unknown';

export class PdfExtractionError extends Error {
  readonly reason: PdfExtractionFailureReason;
  constructor(reason: PdfExtractionFailureReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

// Text-layer extraction only — no OCR, no rendering, no canvas. A PDF with no text layer
// (e.g. a scanned document) is reported as such, never silently treated as empty content.
export async function extractPdfText(path: string, maxBytes: number): Promise<string> {
  const data = new Uint8Array(await readFile(path));
  const task = getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (error) {
    if (error instanceof PasswordException)
      throw new PdfExtractionError(
        'encrypted',
        'This PDF is password-protected and cannot be read without native PDF support.',
      );
    if (error instanceof InvalidPDFException)
      throw new PdfExtractionError(
        'invalid',
        'This PDF is corrupt or malformed and cannot be read.',
      );
    throw new PdfExtractionError(
      'unknown',
      `PDF text extraction failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    let text = '';
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const pageText = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
        text += `${pageText}\n`;
        if (Buffer.byteLength(text, 'utf8') > maxBytes)
          throw new PdfExtractionError(
            'tooLarge',
            `This PDF's extracted text exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB text limit and cannot be sent without native PDF support.`,
          );
      } finally {
        page.cleanup();
      }
    }
    if (!text.trim())
      throw new PdfExtractionError(
        'scanned',
        'This PDF has no extractable text layer (it may be a scanned document) and cannot be read without native PDF support.',
      );
    return text;
  } finally {
    await task.destroy();
  }
}
