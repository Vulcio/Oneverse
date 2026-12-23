import type { Messages } from "../i18n/index.js";
import { HTML_DECK_LIMITS } from "../slides/html.js";

const HTML_TYPE = "text/html";

/** What a speaker without an account may send for their date (issue #526), through their link. */
export const SPEAKER_FILE_LIMITS = { files: 20, bytes: 200 * 1024 * 1024 } as const;

/**
 * The files taken, by their extension, and the type each is kept as - never
 * the one its sender's browser says. No sound: uploading audio is a role's (issue #183).
 */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  html: HTML_TYPE,
  htm: HTML_TYPE,
  key: "application/vnd.apple.keynote",
  odp: "application/vnd.oasis.opendocument.presentation",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  rtf: "application/rtf",
  txt: "text/plain",
  md: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

/** For a file picker's `accept`. */
export const SPEAKER_FILE_ACCEPT = Object.keys(TYPES).map((extension) => `.${extension}`).join(",");

/** What a file is kept as, by its name; null for one that isn't taken. */
export function speakerFileType(filename: string): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  return extension && Object.hasOwn(TYPES, extension) ? TYPES[extension]! : null;
}

/** The largest one of a name's kind taken, in bytes. */
export function speakerFileLimit(filename: string): number {
  return speakerFileType(filename) === HTML_TYPE ? HTML_DECK_LIMITS.bytes : SPEAKER_FILE_LIMITS.bytes;
}

/** The email with a speaker's link, in the language of the admin who sends it. */
export function speakerLinkEmail(data: { name: string; event: string; team: string; startsAt: string; timeZone: string }, messages: Messages, locale: string): { subject: string; lines: string[]; open: string } {
  const words = messages.speakerFiles.email;
  const when = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: data.timeZone }).format(new Date(data.startsAt));
  const values: Record<string, string> = { name: data.name, event: data.event, team: data.team, when };
  // A function, so a "$&" in a name stays as it is.
  const say = (template: string) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");
  return { subject: say(words.subject), lines: [say(words.body), say(words.private), data.team], open: words.open };
}
