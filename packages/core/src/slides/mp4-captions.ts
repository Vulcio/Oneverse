import { type CaptionCue } from "./captions.js";
import { trackLanguageCode } from "./video-tracks.js";

/**
 * The subtitles inside an MP4 or a MOV (issue #996): its "timed text"
 * tracks, which browsers don't show and the library reading its sounds
 * doesn't read. Only plain files are: not one made in fragments, nor
 * subtitles kept as pictures.
 */
export interface EmbeddedCaptions {
  /** As the file says; null when it doesn't. */
  language: string | null;
  cues: CaptionCue[];
}

/** Reads part of the file, from a byte up to another. */
type Read = (from: number, to: number) => Promise<Uint8Array>;

/** Longer than any film's index; and more than any subtitles hold. */
const INDEX_MAX = 128 * 1024 * 1024;
const SAMPLES_MAX = 20_000;

interface Box {
  type: string;
  view: DataView;
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const typeAt = (view: DataView, at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

function boxesIn(view: DataView, from = 0): Box[] {
  const boxes: Box[] = [];
  for (let at = from; at + 8 <= view.byteLength; ) {
    const short = view.getUint32(at);
    const head = short === 1 ? 16 : 8;
    if (at + head > view.byteLength) break;
    const size = short === 1 ? Number(view.getBigUint64(at + 8)) : short === 0 ? view.byteLength - at : short;
    if (size < head || at + size > view.byteLength) break;
    boxes.push({ type: typeAt(view, at + 4), view: new DataView(view.buffer, view.byteOffset + at + head, size - head) });
    at += size;
  }
  return boxes;
}

/** The box at the end of `path`, the first of each name. */
function boxAt(view: DataView, ...path: string[]): DataView | null {
  let here: DataView | null = view;
  for (const type of path) here = (here && boxesIn(here).find((box) => box.type === type)?.view) ?? null;
  return here;
}

/** The file's index (`moov`), wherever it is in it. */
async function indexOf(size: number, read: Read): Promise<DataView | null> {
  for (let at = 0; at + 8 <= size; ) {
    const head = viewOf(await read(at, Math.min(size, at + 16)));
    const short = head.getUint32(0);
    if (short === 1 && head.byteLength < 16) return null;
    const length = short === 1 ? Number(head.getBigUint64(8)) : short === 0 ? size - at : short;
    if (length < 8) return null;
    if (typeAt(head, 4) === "moov") return length > INDEX_MAX ? null : viewOf(await read(at + (short === 1 ? 16 : 8), Math.min(size, at + length)));
    at += length;
  }
  return null;
}

/** A track's samples: where each is, and when it's shown, in the track's own time. */
function samplesOf(table: DataView): { at: number; size: number; from: number; to: number }[] {
  const [sizes, chunks, times] = [boxAt(table, "stsz"), boxAt(table, "stsc"), boxAt(table, "stts")];
  const wide = boxAt(table, "co64");
  const places = wide ?? boxAt(table, "stco");
  if (!sizes || !chunks || !times || !places) return [];
  const count = Math.min(sizes.getUint32(8), SAMPLES_MAX);
  const same = sizes.getUint32(4);
  const durations: number[] = [];
  for (let run = 0; run < times.getUint32(4) && durations.length < count; run++) for (let i = times.getUint32(8 + run * 8); i > 0 && durations.length < count; i--) durations.push(times.getUint32(12 + run * 8));
  const samples: ReturnType<typeof samplesOf> = [];
  let run = 0;
  let from = 0;
  for (let chunk = 0; chunk < places.getUint32(4) && samples.length < count; chunk++) {
    while (run + 1 < chunks.getUint32(4) && chunks.getUint32(8 + (run + 1) * 12) <= chunk + 1) run++;
    let at = wide ? Number(places.getBigUint64(8 + chunk * 8)) : places.getUint32(8 + chunk * 4);
    for (let i = chunks.getUint32(12 + run * 12); i > 0 && samples.length < count; i--) {
      const size = same || sizes.getUint32(12 + samples.length * 4);
      const to = from + (durations[samples.length] ?? 0);
      samples.push({ at, size, from, to });
      at += size;
      from = to;
    }
  }
  return samples;
}

/** How much later than the film the track starts, in seconds: an empty edit before it. */
function delayOf(track: DataView, movieScale: number): number {
  const edits = boxAt(track, "edts", "elst");
  if (!edits || !edits.getUint32(4)) return 0;
  const long = edits.getUint8(0) === 1;
  const [lasts, starts] = long ? [Number(edits.getBigUint64(8)), Number(edits.getBigInt64(16))] : [edits.getUint32(8), edits.getInt32(12)];
  return starts === -1 ? lasts / movieScale : 0;
}

function languageOf(header: DataView): string | null {
  const packed = header.getUint16(header.getUint8(0) === 1 ? 32 : 20);
  // Below that, a QuickTime number rather than three letters.
  return packed < 0x400 ? null : trackLanguageCode(String.fromCharCode(...[10, 5, 0].map((shift) => ((packed >> shift) & 31) + 0x60)));
}

function wordsOf(sample: Uint8Array): string {
  if (sample.length < 2) return "";
  const said = sample.subarray(2, 2 + ((sample[0]! << 8) | sample[1]!));
  const marked = said[0] === 0xfe && said[1] === 0xff ? "utf-16be" : said[0] === 0xff && said[1] === 0xfe ? "utf-16le" : "utf-8";
  return new TextDecoder(marked).decode(said).replace(/\r\n?/g, "\n").trim();
}

/** The subtitles in a file of `size` bytes; none for a file that isn't an MP4, or can't be read. */
export async function readMp4Captions(size: number, read: Read): Promise<EmbeddedCaptions[]> {
  try {
    const index = await indexOf(size, read);
    const movie = index && boxAt(index, "mvhd");
    if (!movie) return [];
    const movieScale = movie.getUint32(movie.getUint8(0) === 1 ? 20 : 12) || 1;
    const found: EmbeddedCaptions[] = [];
    for (const { type, view: track } of boxesIn(index)) {
      const [header, handler, table] = type === "trak" ? [boxAt(track, "mdia", "mdhd"), boxAt(track, "mdia", "hdlr"), boxAt(track, "mdia", "minf", "stbl")] : [];
      const described = table && boxAt(table, "stsd");
      if (!header || !handler || !table || !described || !["sbtl", "text", "subt"].includes(typeAt(handler, 8))) continue;
      if (!["tx3g", "text"].includes(boxesIn(described, 8)[0]?.type ?? "")) continue;
      const scale = header.getUint32(header.getUint8(0) === 1 ? 20 : 12) || 1;
      const delay = delayOf(track, movieScale);
      const cues: CaptionCue[] = [];
      for (const sample of samplesOf(table)) {
        if (sample.size <= 2 || sample.at + sample.size > size) continue;
        const text = wordsOf(await read(sample.at, sample.at + sample.size));
        if (text && sample.to > sample.from) cues.push({ from: delay + sample.from / scale, to: delay + sample.to / scale, text });
      }
      if (cues.length > 0) found.push({ language: languageOf(header), cues });
    }
    return found;
  } catch {
    // Not as it says it is: as if it had none.
    return [];
  }
}
