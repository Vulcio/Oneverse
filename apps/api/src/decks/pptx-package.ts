import JSZip from "jszip";
import { PptUnreadable } from "./ppt-container.js";

/**
 * The most a PowerPoint may unpack to (issue #778): well over a real deck
 * full of pictures and videos (its file is 200 MB at most, and they barely
 * pack), and what the Worker can hold. Its XML, read whole and searched, much
 * less.
 */
export const PPTX_UNPACKED_LIMITS = { bytes: 400 * 1024 * 1024, xml: 150 * 1024 * 1024, parts: 20_000 } as const;

/** Why a PowerPoint isn't opened, as a sentence for whoever imports it. */
export class PptxTooBig extends Error {}

/**
 * A PowerPoint's package, unpacked once for every step that reads it. What it
 * unpacks to is counted as it goes, never taken from what the file says: one
 * that's over the limits (a zip bomb) stops there. Parts named with
 * backslashes (some tools write them so) are renamed with slashes. An
 * OpenDocument presentation is a package too: `called` is what to say it is.
 */
export async function openPptx(bytes: ArrayBuffer | Uint8Array, limits: { bytes: number; xml: number; parts: number } = PPTX_UNPACKED_LIMITS, called = "PowerPoint"): Promise<JSZip> {
  // A file cut short or written wrong (a fuzzer's, issue #935) says so in words, not in the zip reader's.
  const damaged = () => new PptUnreadable(`This ${called} is damaged`);
  const packed = await JSZip.loadAsync(bytes).catch(() => {
    throw damaged();
  });
  const entries = Object.values(packed.files).filter((entry) => !entry.dir);
  if (entries.length > limits.parts) throw new PptxTooBig(`This ${called} has too many parts to be read`);
  const opened = new JSZip();
  const left = { bytes: limits.bytes, xml: limits.xml };
  for (const entry of entries) {
    const name = entry.name.replace(/\\/g, "/");
    const xml = /\.(xml|rels|vml)$/i.test(name);
    const data = await unpack(entry, xml ? Math.min(left.bytes, left.xml) : left.bytes, called).catch((error: unknown) => {
      throw error instanceof PptxTooBig ? error : damaged();
    });
    left.bytes -= data.length;
    if (xml) left.xml -= data.length;
    opened.file(name, data);
  }
  return opened;
}

/** One part, stopped as soon as it's over what's left. */
function unpack(entry: JSZip.JSZipObject, most: number, called: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const stream = entry.nodeStream();
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > most) {
        stream.pause();
        stream.removeAllListeners("data");
        chunks.length = 0;
        reject(new PptxTooBig(`This ${called} is too big once unpacked: make its pictures and videos smaller, or import it in parts`));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks, size)));
  });
}
