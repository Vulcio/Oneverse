import { readReferenceLink } from "../streaming-links/reference.js";
import type { DeckElement } from "./index.js";

/**
 * YouTube videos on slides (issue #688). YouTube's terms allow playing a
 * video only in its own player, so a slide keeps the video's ID and each
 * screen that's online plays it embedded; offline, and in the editor, its
 * picture stands in for it.
 */

type YouTube = Extract<DeckElement, { kind: "youtube" }>;

/** A pasted YouTube address (watch, youtu.be, shorts, embed, with its "t="), or a bare ID: the video and where it starts. Null for anything else. */
export function deckYouTubeLink(input: string): { video: string; start?: number } | null {
  const trimmed = input.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return { video: trimmed };
  const link = readReferenceLink(trimmed);
  if (link?.service !== "YOUTUBE" || !link.value || !/^[\w-]{6,20}$/.test(link.value)) return null;
  return { video: link.value, ...(link.startSeconds ? { start: link.startSeconds } : {}) };
}

/** The same among words searched for (issue #997): only an address, since a word of eleven letters could be an ID. */
export function searchedYouTubeLink(query: string): { video: string; start?: number } | null {
  return /youtu/i.test(query) ? deckYouTubeLink(query) : null;
}

/** The address a screen plays it from: YouTube's privacy-enhanced player, without its controls, as the slide says. `origin`: the page that runs it (issue #995), through YouTube's own API; `waits`: not started until that page does. */
export function deckYouTubeEmbed(element: Pick<YouTube, "video" | "start" | "end" | "loop" | "muted">, { origin, waits = false }: { origin?: string; waits?: boolean } = {}): string {
  const query = new URLSearchParams({ autoplay: waits ? "0" : "1", controls: "0", playsinline: "1", rel: "0", disablekb: "1", iv_load_policy: "3", mute: element.muted ? "1" : "0" });
  if (element.start) query.set("start", String(element.start));
  if (element.end) query.set("end", String(element.end));
  // YouTube loops one video only as a playlist of itself.
  if (element.loop) {
    query.set("loop", "1");
    query.set("playlist", element.video);
  }
  if (origin) {
    query.set("enablejsapi", "1");
    query.set("origin", origin);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(element.video)}?${query}`;
}

/** Its picture, where it can't play (offline, the editor, a thumbnail). */
export function deckYouTubePicture(video: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(video)}/hqdefault.jpg`;
}

/** Its address on YouTube, to open it there. */
export function deckYouTubeAddress(element: Pick<YouTube, "video" | "start">): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(element.video)}${element.start ? `&t=${element.start}` : ""}`;
}

/** A time in a video as people write it: "1:05", "1:02:03"; `exact`, with its tenths when it has some, "1:05.5". */
export function deckVideoTime(seconds: number, { exact = false }: { exact?: boolean } = {}): string {
  const tenths = exact ? Math.round(Math.max(0, seconds) * 10) % 10 : 0;
  if (tenths) return `${deckVideoTime(Math.floor(Math.round(seconds * 10) / 10))}.${tenths}`;
  const whole = Math.max(0, Math.round(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A time typed as "1:05", "1:02:03", "65" or "1m5s", in seconds; `exact`, tenths too ("1:05.5"). Null when it isn't one, undefined when empty. */
export function deckReadVideoTime(text: string, { exact = false }: { exact?: boolean } = {}): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const tenths = exact ? /^([\d:]+)[.,](\d)$/.exec(trimmed) : null;
  if (tenths) {
    const whole = deckReadVideoTime(tenths[1]!);
    return typeof whole === "number" ? whole + Number(tenths[2]) / 10 : null;
  }
  const parts = /^(\d+)(?::(\d{1,2}))?(?::(\d{1,2}))?$/.exec(trimmed);
  if (parts) {
    const numbers = [parts[1], parts[2], parts[3]].filter((part): part is string => part !== undefined).map(Number);
    if (numbers.slice(1).some((part) => part > 59)) return null;
    return numbers.reduce((total, part) => total * 60 + part, 0);
  }
  const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(trimmed);
  if (units && (units[1] || units[2] || units[3])) return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
  return null;
}
