import type { QuizFileView, QuizMediaKind } from "@oneverse/core";
import { isValidAddress, signAddress } from "../common/utils/signed-address.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The end of the next day (UTC): the same address all day, so a screen keeps a question's picture cached. */
const expiry = (now: number) => (Math.floor(now / DAY_MS) + 2) * DAY_MS;
const apiOrigin = () => new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;

/** The largest of each kind a quiz takes (issue #700). */
export const QUIZ_FILE_LIMITS: Record<QuizMediaKind, number> = { picture: 20 * 1024 * 1024, audio: 50 * 1024 * 1024, video: 300 * 1024 * 1024 };

const TYPES: Record<QuizMediaKind, Set<string>> = {
  picture: new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]),
  audio: new Set(["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/wav", "audio/x-wav", "audio/webm", "audio/flac"]),
  video: new Set(["video/mp4", "video/webm"]),
};

/** What an upload is, for a quiz: its type when it's the kind it says (an M4A named as it often is: audio/mp4); null when it isn't. Never shown as anything else (send-file.ts). */
export function quizFileType(kind: QuizMediaKind, mimeType: string): string | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  if (!TYPES[kind].has(type)) return null;
  return type === "audio/x-m4a" ? "audio/mp4" : type === "audio/x-wav" ? "audio/wav" : type;
}

/** A quiz file's address: signed and expiring, handed out with the quiz to whoever may see it, and with the decks showing it. */
function quizFileUrl(fileId: string, storageKey: string, now = Date.now()): string {
  const expires = expiry(now);
  const query = new URLSearchParams({ expires: String(expires), signature: signAddress("quiz-files", `${fileId}.${storageKey}`, expires) });
  return `${apiOrigin()}/quizzes/files/${encodeURIComponent(fileId)}?${query}`;
}

export function isValidQuizFileSignature(fileId: string, storageKey: string, expires: string | undefined, given: string | undefined, now = Date.now()): boolean {
  return isValidAddress("quiz-files", `${fileId}.${storageKey}`, expires, given, now);
}

export const QUIZ_FILE_SELECT = { id: true, kind: true, storageKey: true, mimeType: true, filename: true, sizeBytes: true, width: true, height: true } as const;

/** A quiz's files as clients get them: by id, with their address. */
export function presentQuizFiles(files: { id: string; kind: string; storageKey: string; mimeType: string; filename: string; sizeBytes: number; width: number | null; height: number | null }[]): QuizFileView[] {
  return files.map((file) => ({ id: file.id, kind: file.kind as QuizMediaKind, mimeType: file.mimeType, filename: file.filename, sizeBytes: file.sizeBytes, width: file.width, height: file.height, url: quizFileUrl(file.id, file.storageKey) }));
}
