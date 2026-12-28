import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  getDocument,
  InvalidPDFException,
  PasswordException,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

const pdfDirectory =
  typeof __dirname === 'string'
    ? join(__dirname, 'pdfjs-dist')
    : dirname(
        createRequire(join(process.cwd(), 'package.json')).resolve('pdfjs-dist/package.json'),
      );

// VS Code’s Electron host skips PDF.js’s Node worker setup. Run the bundled parser in process.
(globalThis as { pdfjsWorker?: { WorkerMessageHandler: unknown } }).pdfjsWorker = {
  WorkerMessageHandler,
};

// PDF.js requires a filesystem path with a trailing forward slash, including on Windows.
export const STANDARD_FONT_DATA_URL = `${pdfDirectory.replace(/\\/g, '/')}/standard_fonts/`;

export type PdfExtractionFailureReason =
  'encrypted' | 'invalid' | 'scanned' | 'tooLarge' | 'unknown';

export class PdfExtractionError extends Error {
  readonly reason: PdfExtractionFailureReason;
  constructor(reason: PdfExtractionFailureReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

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
