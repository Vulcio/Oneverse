/**
 * Subtitles of a video file (issue #996): SubRip (.srt) and WebVTT (.vtt)
 * read as the same lines and times, and written as WebVTT, which is how
 * they're kept. Only what's said and when: colours, places and styles are
 * left out.
 */
export interface CaptionCue {
  /** Seconds from the video's beginning. */
  from: number;
  to: number;
  /** Its lines, as plain text. */
  text: string;
}

/** The largest file of subtitles taken: a long film's are about 200 KB. */
export const CAPTIONS_MAX_BYTES = 5 * 1024 * 1024;
const CUES_MAX = 20_000;

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/;
const TIMES = new RegExp(`^\\s*${TIME.source}\\s*-->\\s*${TIME.source}`);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: " ", lrm: "", rlm: "", quot: '"', "#39": "'" };

const secondsOf = ([hours, minutes, seconds, part]: (string | undefined)[]) => Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds) + Number((part ?? "0").padEnd(3, "0")) / 1000;

/** Without its marks: `<i>`, `<c.yellow>`, `<00:01.000>`, SubRip's `{\an8}`. */
const plain = (line: string) =>
  line
    .replace(/<\/?[a-z0-9][^<>]*>/gi, "")
    .replace(/\{\\[^{}]*\}/g, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm|quot|#39);/g, (_, name: string) => ENTITIES[name]!)
    .trim();

/** Its subtitles in their order; none when it isn't a file of them. */
export function readCaptions(text: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  for (let at = 0; at < lines.length && cues.length < CUES_MAX; at++) {
    const times = TIMES.exec(lines[at]!);
    if (!times) continue;
    const [from, to] = [secondsOf(times.slice(1, 5)), secondsOf(times.slice(5, 9))];
    const said: string[] = [];
    // Up to the empty line after it, or the next one's times when that line is missing.
    while (at + 1 < lines.length && lines[at + 1]!.trim() && !TIMES.test(lines[at + 1]!)) said.push(plain(lines[++at]!));
    const words = said.filter(Boolean).join("\n");
    if (words && to > from) cues.push({ from, to, text: words });
  }
  return cues.sort((a, b) => a.from - b.from);
}

const stamp = (seconds: number) => {
  const ms = Math.round(seconds * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, "0")}`;
};

/** The subtitles as WebVTT. */
export function writeCaptions(cues: readonly CaptionCue[]): string {
  const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `WEBVTT\n\n${cues.map((cue) => `${stamp(cue.from)} --> ${stamp(cue.to)}\n${escaped(cue.text)}\n`).join("\n")}`;
}

/** What's written `at` seconds into the video: two said at once, one above the other; "" when nothing is. */
export function captionsAt(cues: readonly CaptionCue[], at: number): string {
  return cues
    .filter((cue) => cue.from <= at && at < cue.to)
    .map((cue) => cue.text)
    .join("\n");
}
