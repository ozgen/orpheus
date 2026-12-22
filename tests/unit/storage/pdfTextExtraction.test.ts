import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  extractPdfText,
  PdfExtractionError,
  STANDARD_FONT_DATA_URL,
} from '../../../src/storage/pdfTextExtraction.ts';

function buildPdf(objects: string[]): Buffer {
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++)
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function buildTextPdf(text: string): Buffer {
  const content = `BT /F1 24 Tf 50 700 Td (${text}) Tj ET`;
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]);
}

function buildTextlessPdf(): Buffer {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ]);
}

function buildEncryptedPdf(): Buffer {
  const fake32 = '0'.repeat(32);
  let pdf = '%PDF-1.4\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
    `<< /Filter /Standard /V 1 /R 2 /O (${fake32}) /U (${fake32}) /P -44 >>`,
  ];
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++)
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 5 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

async function withTempFile(bytes: Buffer, run: (path: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orpheus-pdf-extract-'));
  const path = join(dir, 'probe.pdf');
  try {
    await fs.writeFile(path, bytes);
    await run(path);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('extraction never depends on GlobalWorkerOptions.workerSrc (regression: VS Code extension host)', async () => {
  // pdf.js's own isNodeJS check excludes an Electron process whose process.type isn't
  // "browser" — true of VS Code's extension host — so it skips the Node fast path that
  // would otherwise default workerSrc, and getDocument() throws 'No
  // "GlobalWorkerOptions.workerSrc" specified.' instead (reproduced live in F5 with @cla).
  // The module sets globalThis.pdfjsWorker on import, which forces pdf.js's documented
  // in-process "fake worker" path unconditionally; importing the module is enough to prove
  // this is wired up, since extractPdfText() itself is what triggered the real failure.
  await import('../../../src/storage/pdfTextExtraction.ts');
  const pdfjsWorker = (globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } })
    .pdfjsWorker;
  assert.ok(pdfjsWorker?.WorkerMessageHandler, 'globalThis.pdfjsWorker was not installed');
});

test("the standard font data URL is forward-slash-only, satisfying pdf.js's trailing-slash check on every platform (regression: Windows CI)", () => {
  // pdf.js's getFactoryUrlProp() hardcodes `val.endsWith('/')`, a literal forward slash,
  // regardless of host platform. node:path's join()/dirname() would normalize to backslashes
  // on win32 and fail that check with "must include trailing slash" (reproduced in real CI).
  assert.ok(!STANDARD_FONT_DATA_URL.includes('\\'), STANDARD_FONT_DATA_URL);
  assert.ok(STANDARD_FONT_DATA_URL.endsWith('/'), STANDARD_FONT_DATA_URL);
});

test('extracts the exact text layer from a valid PDF', async () => {
  await withTempFile(buildTextPdf('Codeword PELICAN-99'), async (path) => {
    const text = await extractPdfText(path, 2 * 1024 * 1024);
    assert.match(text, /PELICAN-99/);
  });
});

test('a PDF with no extractable text layer is reported as scanned, not empty success', async () => {
  await withTempFile(buildTextlessPdf(), async (path) => {
    await assert.rejects(extractPdfText(path, 2 * 1024 * 1024), (error: unknown) => {
      assert.ok(error instanceof PdfExtractionError);
      assert.equal(error.reason, 'scanned');
      return true;
    });
  });
});

test('a password-protected PDF is reported as encrypted, not silently skipped', async () => {
  await withTempFile(buildEncryptedPdf(), async (path) => {
    await assert.rejects(extractPdfText(path, 2 * 1024 * 1024), (error: unknown) => {
      assert.ok(error instanceof PdfExtractionError);
      assert.equal(error.reason, 'encrypted');
      return true;
    });
  });
});

test('a corrupt/non-PDF file is reported as invalid, not a generic failure', async () => {
  await withTempFile(Buffer.from('this is not a pdf at all'), async (path) => {
    await assert.rejects(extractPdfText(path, 2 * 1024 * 1024), (error: unknown) => {
      assert.ok(error instanceof PdfExtractionError);
      assert.equal(error.reason, 'invalid');
      return true;
    });
  });
});

test('extracted text over the byte limit is rejected, never silently truncated', async () => {
  await withTempFile(buildTextPdf('A'.repeat(200)), async (path) => {
    await assert.rejects(extractPdfText(path, 10), (error: unknown) => {
      assert.ok(error instanceof PdfExtractionError);
      assert.equal(error.reason, 'tooLarge');
      return true;
    });
  });
});
