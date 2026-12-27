import { BadRequestException } from "@nestjs/common";
import { CAPTIONS_MAX_BYTES, DECK_FILE_EXTENSION, HTML_DECK_LIMITS, ISF_MAX_SOURCE, type DeckFileKind } from "@oneverse/core";
import { isOldOffice } from "./ppt-container.js";
import { isValidAddress, signAddress } from "../common/utils/signed-address.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The end of the next day (UTC): the same address all day, so a screen keeps a slide's picture cached. */
const expiry = (now: number) => (Math.floor(now / DAY_MS) + 2) * DAY_MS;
const apiOrigin = () => new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;

/** The largest of each kind a deck takes (issue #646). */
export const DECK_FILE_LIMITS = { picture: 20 * 1024 * 1024, video: 300 * 1024 * 1024, pdf: 100 * 1024 * 1024, pptx: 200 * 1024 * 1024, ppt: 200 * 1024 * 1024, odp: 200 * 1024 * 1024, font: 20 * 1024 * 1024, sound: 100 * 1024 * 1024, html: HTML_DECK_LIMITS.bytes, shader: ISF_MAX_SOURCE, captions: CAPTIONS_MAX_BYTES, oneverse: 2 * 1024 * 1024 * 1024 } as const;
/** The most pages a PDF is made into: a deck's own limit. */
export const DECK_PDF_PAGES = 200;

export const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** PowerPoint 97 to 2003's (issue #841). */
export const PPT_TYPE = "application/vnd.ms-powerpoint";

/** OpenOffice's and LibreOffice's (issue #837). */
export const ODP_TYPE = "application/vnd.oasis.opendocument.presentation";

/** The kinds of file slides are made from, and the type each is stored as. */
export const IMPORT_TYPES = { pdf: "application/pdf", pptx: PPTX_TYPE, ppt: PPT_TYPE, odp: ODP_TYPE, oneverse: "application/vnd.oneverse.deck+zip", html: "text/html" } as const;

/** A zip whose first entry is an archive's manifest: a deck's own file (issue #848), or a backup's. */
const isOneverseZip = (start: Buffer, filename: string) => start.subarray(30, 43).toString("latin1") === "manifest.json" || filename.toLowerCase().endsWith(DECK_FILE_EXTENSION);

/** What a file to make slides from is, by its first bytes and name: a PDF, a PowerPoint (.pptx, a zip; .ppt, an old Office file), an OpenDocument presentation (.odp, a zip, issue #837), a deck's own file (issue #848), an HTML presentation (issue #768), or none. */
export function importKind(start: Buffer, filename: string): keyof typeof IMPORT_TYPES | null {
  const head = start.subarray(0, 5).toString("latin1");
  if (head === "%PDF-") return "pdf";
  if (head.startsWith("PK\u0003\u0004") && /\.(pptx|ppsx|potx)$/i.test(filename)) return "pptx";
  if (head.startsWith("PK\u0003\u0004") && /\.(odp|otp)$/i.test(filename)) return "odp";
  if (head.startsWith("PK\u0003\u0004") && isOneverseZip(start, filename)) return "oneverse";
  if (isOldOffice(start) && /\.(ppt|pps|pot)$/i.test(filename)) return "ppt";
  if (/\.html?$/i.test(filename) && /<(!doctype html|html|head|body|section|div)[\s>]/i.test(start.subarray(0, 4096).toString("utf8"))) return "html";
  return null;
}

/** Whether a file already stored looks like one a deck is made from (issue #829), by its type and size; its first bytes are read when it is. */
export function becomesDeck(file: { mimeType: string; sizeBytes: number }): boolean {
  // PowerPoint's shows are PowerPoints saved to open playing.
  const type = file.mimeType === "application/vnd.openxmlformats-officedocument.presentationml.slideshow" ? PPTX_TYPE : file.mimeType;
  const kind = (Object.keys(IMPORT_TYPES) as (keyof typeof IMPORT_TYPES)[]).find((one) => IMPORT_TYPES[one] === type) ?? null;
  return kind !== null && file.sizeBytes > 0 && file.sizeBytes <= DECK_FILE_LIMITS[kind];
}

const PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
/** Sounds every browser plays: MP3, AAC (M4A), WAV, Ogg, Opus in WebM, FLAC. */
const SOUND_TYPES = new Set(["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav", "audio/ogg", "audio/webm", "audio/flac"]);

/** An iPhone's .mov is the same box format as an MP4, and plays as one where its codec does; the names a system may give an M4A, a WAV or an MP3. */
const SAME_AS: Record<string, string> = { "video/quicktime": "video/mp4", "video/x-m4v": "video/mp4", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/mp3": "audio/mpeg", "audio/x-flac": "audio/flac" };
/** What a set's items and Media take, said when a file isn't one. */
export const MEDIA_TAKES = { picture: "A photo is a JPEG, PNG, WebP, AVIF or GIF file", video: "A video is an MP4, MOV or WebM file", sound: "A track is an MP3, AAC (M4A), WAV, Ogg or FLAC file" } as const;

/** deckFileType() for a file straight from a phone or a camera, by the names their systems give the same formats. */
export function mediaFileType(kind: "picture" | "video" | "sound", mimeType: string): { mimeType: string; limit: number } | null {
  return deckFileType(kind, SAME_AS[mimeType] ?? mimeType);
}

/** What an upload is, for a deck: a picture, a video or a sound by its type; null when it isn't one. Never shown as anything else (send-file.ts). */
export function deckFileType(kind: "picture" | "video" | "sound", mimeType: string): { mimeType: string; limit: number } | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  if (kind === "picture") return PICTURE_TYPES.has(type) ? { mimeType: type, limit: DECK_FILE_LIMITS.picture } : null;
  if (kind === "sound") return SOUND_TYPES.has(type) ? { mimeType: type, limit: DECK_FILE_LIMITS.sound } : null;
  return VIDEO_TYPES.has(type) ? { mimeType: type, limit: DECK_FILE_LIMITS.video } : null;
}

/**
 * A PowerPoint's video or sound by its name in the package (issue #722): as
 * a deck's file a browser plays, or null for one it can't (WMV, AVI, WMA).
 * A QuickTime movie is the same box format as an MP4, and plays as one.
 */
export function pptxMediaType(name: string): { kind: "video" | "sound"; mimeType: string } | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  switch (extension) {
    case "mp4":
    case "m4v":
    case "mov":
      return { kind: "video", mimeType: "video/mp4" };
    case "webm":
      return { kind: "video", mimeType: "video/webm" };
    case "mp3":
      return { kind: "sound", mimeType: "audio/mpeg" };
    case "m4a":
    case "aac":
      return { kind: "sound", mimeType: "audio/mp4" };
    case "wav":
      return { kind: "sound", mimeType: "audio/wav" };
    case "ogg":
    case "oga":
      return { kind: "sound", mimeType: "audio/ogg" };
    case "flac":
      return { kind: "sound", mimeType: "audio/flac" };
    default:
      return null;
  }
}

/** Subtitles (issue #996): written again as WebVTT, whatever they came as. */
export const CAPTIONS_TYPE = "text/vtt";

const FONT_TYPES = new Set(["font/ttf", "font/otf", "font/woff", "font/woff2"]);

/** The type a file that came in with a deck's own (issue #848) is kept as, or null for one its kind can't be. An SVG is a brand's logo, to be cleaned again. */
export function broughtFileType(kind: string, mimeType: string): string | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  if (kind === "font") return FONT_TYPES.has(type) ? type : null;
  if (kind === "html") return "text/html";
  if (kind === "shader") return "text/plain";
  if (kind === "captions") return CAPTIONS_TYPE;
  if (kind === "picture" && type === "image/svg+xml") return type;
  return kind === "picture" || kind === "video" || kind === "sound" ? (deckFileType(kind, type)?.mimeType ?? null) : null;
}

/** How long the address a deck is downloaded from works. */
const DOWNLOAD_MS = 60 * 60 * 1000;

/** Where someone downloads a deck as its own file (issue #848): theirs only, for an hour, whether they still see the deck asked again then. */
export function deckDownloadUrl(deckId: string, userId: string, now = Date.now()): string {
  const expires = now + DOWNLOAD_MS;
  const query = new URLSearchParams({ user: userId, expires: String(expires), signature: signAddress("deck-download", `${deckId}.${userId}`, expires) });
  return `${apiOrigin()}/decks/${encodeURIComponent(deckId)}/file?${query}`;
}

/** A deck file's address: signed and expiring, handed out with the deck to whoever may see it, and to the screens showing it. */
export function deckFileUrl(fileId: string, storageKey: string, now = Date.now()): string {
  const expires = expiry(now);
  const query = new URLSearchParams({ expires: String(expires), signature: signAddress("deck-files", `${fileId}.${storageKey}`, expires) });
  return `${apiOrigin()}/decks/files/${encodeURIComponent(fileId)}?${query}`;
}

/** Whether a deck's public link (issue #905) still opens its deck: one ends by itself on its last day. */
export function linkWorks(link: { expiresAt: Date | null }, now = Date.now()): boolean {
  return !link.expiresAt || link.expiresAt.getTime() > now;
}

/** A deck file's address for who has the deck's public link (issue #905): it works as long as the link does. */
export function publicDeckFileUrl(token: string, fileId: string): string {
  return `${apiOrigin()}/public/decks/${encodeURIComponent(token)}/files/${encodeURIComponent(fileId)}`;
}

export function isValidDeckFileSignature(fileId: string, storageKey: string, expires: string | undefined, given: string | undefined, now = Date.now()): boolean {
  return isValidAddress("deck-files", `${fileId}.${storageKey}`, expires, given, now);
}

export const DECK_FILE_SELECT = { id: true, kind: true, storageKey: true, mimeType: true, filename: true, sizeBytes: true, width: true, height: true } as const;

export interface DeckFileView {
  id: string;
  kind: DeckFileKind;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
}

/** A deck's files as clients get them: by id, with their address. */
export function presentDeckFiles(files: { id: string; kind: string; storageKey: string; mimeType: string; filename: string; sizeBytes: number; width: number | null; height: number | null }[]): DeckFileView[] {
  return files.map((file) => ({ id: file.id, kind: file.kind as DeckFileKind, mimeType: file.mimeType, filename: file.filename, sizeBytes: file.sizeBytes, width: file.width, height: file.height, url: deckFileUrl(file.id, file.storageKey) }));
}

/** The files a slide shows (not the file it was made from): its pictures, videos, sounds, fonts and filters, what a set and a card carry. */
export const DECK_SHOWN_KINDS: string[] = ["picture", "video", "sound", "font", "html", "shader", "captions"];

/** A picture's size in pixels; null when its file doesn't say. Refused when it can't be read. */
export async function pictureSize(buffer: Buffer): Promise<{ width: number; height: number } | null> {
  try {
    const { default: sharp } = await import("sharp");
    // As it's seen: a phone says how its photo is turned rather than turning it.
    const { autoOrient } = await sharp(buffer).metadata();
    return autoOrient.width && autoOrient.height ? { width: autoOrient.width, height: autoOrient.height } : null;
  } catch {
    throw new BadRequestException("This picture can't be read");
  }
}
