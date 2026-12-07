import { createCanvas } from "@napi-rs/canvas";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

/** A page's longer side is drawn this long (a 1080p screen's width): sharp on a big screen, a few hundred KB as JPEG. */
const PAGE_SIDE = 1920;

export interface RenderedPage {
  page: number;
  pages: number;
  /** The page as a JPEG. */
  jpeg: Buffer;
  width: number;
  height: number;
  /** The words it holds, line by line: what's searched, and what a screen reader or a stage display reads. */
  words: string;
}

/**
 * A PDF's pages drawn as pictures (Oneverse Slides, issue #646), one at a
 * time - pdf.js on @napi-rs/canvas, as chart reading does (read-chart.ts),
 * the fonts the PDF carries and none of the server's - with the words each
 * holds. At most `maxPages`; `onPage` is awaited before the next is drawn.
 */
export async function renderPdfPages(bytes: Uint8Array, maxPages: number, onPage: (page: RenderedPage) => Promise<void>): Promise<{ pages: number }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { default: sharp } = await import("sharp");
  const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const task = pdfjs.getDocument({ data: bytes, wasmUrl: `${path.join(root, "wasm")}${path.sep}`, standardFontDataUrl: `${path.join(root, "standard_fonts")}${path.sep}`, cMapUrl: `${path.join(root, "cmaps")}${path.sep}`, cMapPacked: true, useSystemFonts: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const pages = Math.min(pdf.numPages, maxPages);
    for (let number = 1; number <= pages; number++) {
      const page = await pdf.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PAGE_SIDE / Math.max(natural.width, natural.height) });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport, background: "#ffffff" }).promise;
      const jpeg = await sharp(canvas.toBuffer("image/png")).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      const content = await page.getTextContent();
      let words = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        words += item.str + (item.hasEOL ? "\n" : "");
      }
      page.cleanup();
      await onPage({ page: number, pages, jpeg, width: canvas.width, height: canvas.height, words: words.replace(/[ \t]+/g, " ").trim().slice(0, 5000) });
    }
    return { pages };
  } finally {
    await task.destroy();
  }
}
