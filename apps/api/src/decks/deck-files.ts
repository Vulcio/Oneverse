import type { DeckFileKind } from "@oneverse/core";
import { isValidAddress, signAddress } from "../common/utils/signed-address.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The end of the next day (UTC): the same address all day, so a screen keeps a slide's picture cached. */
const expiry = (now: number) => (Math.floor(now / DAY_MS) + 2) * DAY_MS;
const apiOrigin = () => new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;

/** The largest of each kind a deck takes (issue #646). */
export const DECK_FILE_LIMITS = { picture: 20 * 1024 * 1024, video: 300 * 1024 * 1024, pdf: 100 * 1024 * 1024, pptx: 200 * 1024 * 1024, font: 20 * 1024 * 1024 } as const;
/** The most pages a PDF is made into: a deck's own limit. */
export const DECK_PDF_PAGES = 200;

export const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** What a file to make slides from is, by its first bytes and name: a PDF, a PowerPoint (.pptx, a zip), or neither. */
export function importKind(file: { buffer: Buffer; originalname: string }): "pdf" | "pptx" | null {
  const head = file.buffer.subarray(0, 5).toString("latin1");
  if (head === "%PDF-") return "pdf";
  if (head.startsWith("PK\u0003\u0004") && /\.(pptx|ppsx|potx)$/i.test(file.originalname)) return "pptx";
  return null;
}

const PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);

/** What an upload is, for a deck: a picture or a video by its type; null when it isn't one. Never shown as anything else (send-file.ts). */
export function deckFileType(kind: "picture" | "video", mimeType: string): { mimeType: string; limit: number } | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  if (kind === "picture") return PICTURE_TYPES.has(type) ? { mimeType: type, limit: DECK_FILE_LIMITS.picture } : null;
  return VIDEO_TYPES.has(type) ? { mimeType: type, limit: DECK_FILE_LIMITS.video } : null;
}

/** A deck file's address: signed and expiring, handed out with the deck to whoever may see it, and to the screens showing it. */
export function deckFileUrl(fileId: string, storageKey: string, now = Date.now()): string {
  const expires = expiry(now);
  const query = new URLSearchParams({ expires: String(expires), signature: signAddress("deck-files", `${fileId}.${storageKey}`, expires) });
  return `${apiOrigin()}/decks/files/${encodeURIComponent(fileId)}?${query}`;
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

/** The files a slide shows (not the file it was made from): its pictures, videos and fonts, what a set and a card carry. */
export const DECK_SHOWN_KINDS: string[] = ["picture", "video", "font"];
