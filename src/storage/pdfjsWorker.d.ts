// pdfjs-dist ships this entry point without a .d.ts; the only thing pdfTextExtraction.ts
// needs from it is handed opaquely back to pdf.js itself (see globalThis.pdfjsWorker there).
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  const WorkerMessageHandler: unknown;
  export { WorkerMessageHandler };
}
