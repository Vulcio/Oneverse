let workerPort: Worker | null = null;

/**
 * pdf.js, loaded when needed (it's big), with its worker - both its legacy
 * build, which brings the newest JavaScript it relies on to browsers without
 * it: the standard one doesn't even load before Safari 18.4, so on an iPad
 * that stays on iPadOS 17. One worker for every PDF opened.
 */
export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  workerPort ??= new Worker(new URL("./pdf-worker.ts", import.meta.url), { type: "module" });
  pdfjs.GlobalWorkerOptions.workerPort = workerPort;
  return pdfjs;
}

/**
 * Where pdf.js finds its image decoders (vite.config.ts's pdfjsWasm), for
 * getDocument's `wasmUrl`: without them, a scanned page (JBIG2, CCITT fax,
 * JPEG 2000) draws only its text.
 */
export function pdfjsWasmUrl(pdfjs: { version: string }): string {
  return `/assets/pdfjs-${pdfjs.version}/`;
}
