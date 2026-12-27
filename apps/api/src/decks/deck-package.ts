import { DECK_FILE_EXTENSION, deckCaptionFileIds, deckFileBrand, deckFileIds, deckFilterFileIds, deckQuizIds, readDeckDocument, readPictureFilter, type DeckBrandView, type DeckLeftOut } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { createHash } from "node:crypto";
import type { Writable } from "node:stream";
import type { AccessPolicyService, Viewer } from "../access/access-policy.service.js";
import { archivedDeck, archivedQuiz } from "../archives/archive-export.js";
import { ARCHIVE_FILES, ARCHIVE_FORMAT, ARCHIVE_FORMAT_VERSION, archiveFilePath, type ArchiveDeck, type ArchiveManifest } from "../archives/archive-format.js";
import { readArchiveContent } from "../archives/archive-import.js";
import { ArchiveWriter } from "../archives/archive-zip.js";
import { sanitizeSvg } from "../brands/brand-files.js";
import { serverVersion } from "../common/version.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { StorageService } from "../storage/storage.service.js";
import { broughtFileType, DECK_FILE_LIMITS } from "./deck-files.js";

/** A deck's own file's name: the deck's, without what a computer refuses in one. */
export function deckPackageName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
  return `${clean.slice(0, 120) || "presentation"}${DECK_FILE_EXTENSION}`;
}

type PackagedDeck = { id: string; ownerTeamId: string | null; name: string; document: Prisma.JsonValue; files: Parameters<typeof archivedDeck>[0]["files"] };

/**
 * Writes a deck as a file of its own (issue #848) to `out`: an archive
 * (issue #351) of one deck, with the files its slides show and those of its
 * quizzes `viewer` can open. Nothing in it says whose it is or was.
 */
export async function writeDeckPackage(deps: { prisma: PrismaService; storage: StorageService; access: AccessPolicyService }, deck: PackagedDeck, brand: DeckBrandView | null, viewer: Viewer, out: Writable): Promise<void> {
  const kept = archivedDeck(deck);
  if (!kept) throw new Error("This deck can't be read");
  const decks: ArchiveDeck[] = [{ ...kept, teamId: null, ...(brand && { brand: deckFileBrand(brand) }) }];
  const quizIds = deckQuizIds(readDeckDocument(deck.document));
  const quizRows = quizIds.length ? await deps.prisma.client.quiz.findMany({ where: { id: { in: quizIds } }, include: { files: true } }) : [];
  const quizzes = [];
  for (const quiz of quizRows) {
    const one = (await deps.access.canSeeQuiz(viewer, quiz)) ? archivedQuiz(quiz) : null;
    if (one) quizzes.push({ ...one, teamId: null });
  }
  const files = new Set([...decks, ...quizzes].flatMap((one) => one.files.map((file) => file.sha256)));
  const manifest: ArchiveManifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    server: { version: serverVersion().version },
    scope: { kind: "USER", id: deck.id, name: deck.name.slice(0, 200) },
    teams: [],
    counts: { decks: 1, quizzes: quizzes.length, files: files.size },
  };
  const writer = new ArchiveWriter(out);
  try {
    // First: what tells it from any other zip (importKind()).
    await writer.addJson(ARCHIVE_FILES.manifest, manifest);
    await writer.addJson(ARCHIVE_FILES.decks, decks);
    if (quizzes.length) await writer.addJson(ARCHIVE_FILES.quizzes, quizzes);
    await writer.addText("README.txt", `"${deck.name}", a presentation made in Oneverse Slides.\n\nTo open it: Import a presentation, in Oneverse Slides.\n`);
    for (const sha of files) {
      const body = await deps.storage.stream(sha).catch(() => null);
      // A file storage lost is left out; opening it says so.
      if (body) await writer.addStream(archiveFilePath(sha), body);
    }
    await writer.finish();
  } catch (error) {
    await writer.abort();
    throw error;
  }
}

/** A file of a deck's package as the deck keeps it. */
export interface BroughtFile {
  /** Its id in the package's document. */
  id: string;
  kind: string;
  storageKey: string;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}

/** Why a file isn't a presentation to open, in words for whoever opened it. */
export class DeckPackageUnreadable extends Error {}

/**
 * Reads a deck's own file (issue #848), its files stored as they're read.
 * Trusts nothing it says: each file is one a slide shows, where its kind
 * goes, of a type and size a deck takes. The rest is left out, and counted.
 * `stored` is told every object stored, for the caller to clean up.
 */
export async function readDeckPackage(storage: StorageService, source: { storageKey: string; sizeBytes: number }, folder: string, stored: string[]) {
  const present = new Map<string, number>();
  const content = await readArchiveContent(await storage.stream(source.storageKey), folder, source.sizeBytes * 4 + 256 * 1024 * 1024, async (sha256, path, bytes) => {
    await storage.putFile(path, sha256, bytes, "application/octet-stream");
    stored.push(sha256);
    present.set(sha256, bytes);
  }).catch((error: unknown) => {
    throw new DeckPackageUnreadable(error instanceof Error ? error.message : String(error));
  });
  const [deck] = content.decks;
  if (!deck) throw new DeckPackageUnreadable("There's no presentation in this file");
  if (content.decks.length > 1) throw new DeckPackageUnreadable("This is a backup with several presentations: import it in Backups, in your account's settings");
  let document;
  try {
    document = readDeckDocument(deck.document);
  } catch {
    throw new DeckPackageUnreadable("The presentation in this file can't be read");
  }
  const shown = new Set(deckFileIds(document));
  const fonts = new Set((document.fonts ?? []).map((face) => face.file));
  const filters = deckFilterFileIds(document);
  const captions = deckCaptionFileIds(document);
  const html = new Set([...document.slides, ...(document.layouts ?? [])].flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "html" ? [element.file] : []))));
  const files: BroughtFile[] = [];
  for (const file of deck.files) {
    const size = present.get(file.sha256);
    const mimeType = broughtFileType(file.kind, file.mimeType);
    const inPlace = (file.kind === "font") === fonts.has(file.id) && (file.kind === "shader") === filters.has(file.id) && (file.kind === "html") === html.has(file.id) && (file.kind === "captions") === captions.has(file.id);
    if (!shown.has(file.id) || size === undefined || !mimeType || !inPlace || size > DECK_FILE_LIMITS[file.kind]) continue;
    const one: BroughtFile = { id: file.id, kind: file.kind, storageKey: file.sha256, mimeType, filename: file.filename.slice(0, 200), sizeBytes: size, width: file.width ?? null, height: file.height ?? null };
    if (file.kind === "shader" && "error" in readPictureFilter((await storage.get(file.sha256)).toString("utf8"))) continue;
    if (mimeType === "image/svg+xml") {
      // Shown as a picture because it was cleaned: cleaned here, whoever made the file.
      const clean = sanitizeSvg(await storage.get(file.sha256));
      if (!clean) continue;
      one.storageKey = createHash("sha256").update(clean).digest("hex");
      one.sizeBytes = clean.length;
      await storage.put(clean, mimeType);
      stored.push(one.storageKey);
    }
    files.push(one);
  }
  const found = new Set(files.map((file) => file.id));
  const leftOut: DeckLeftOut = {};
  for (const id of shown) {
    if (found.has(id)) continue;
    const kind = fonts.has(id) ? "fonts" : ["video", "sound", "captions"].includes(deck.files.find((file) => file.id === id)?.kind ?? "") ? "media" : "pictures";
    leftOut[kind] = (leftOut[kind] ?? 0) + 1;
  }
  return { deck, document, files, quizzes: content.quizzes, present, leftOut };
}
