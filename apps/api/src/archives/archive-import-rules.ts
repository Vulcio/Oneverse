import { lyricsSearchText, readAutoNext, readItemTimer, readRecordingChords, readSheetReport, sectionsWithoutImages, validateSongbookSections, type DeckDocument, type QuizDocument, type SongDocumentV2 } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { sheetReportData } from "../attachments/sheet-reports.js";
import type { ArchiveAttachment, ArchiveImportSummary, ArchiveNote, ArchiveSet, ArchiveSong, ArchiveSongbook } from "./archive-format.js";

/**
 * What an archive's import decides without the database (issue #351):
 * where things go, what's left out and what's the same as what's there.
 * archive-import.ts reads and writes; these say what to write.
 */

export type Owner = { ownerScope: "USER"; ownerUserId: string; ownerTeamId: null } | { ownerScope: "TEAM"; ownerUserId: null; ownerTeamId: string };
export type Visibility = "PRIVATE" | "TEAM" | "SONG" | "SHARED";

/** Same set-item chords as a set's own (UpdateSetlistItemSchema). */
const TRANSITION_CHORD = /^[#b]?[1-7][^/\s]{0,12}(?:\/[#b]?[1-7])?$/;
const LEFT_OUT_SHOWN = 100;
const IDENTIFIER_TYPES = new Set(["CCLI", "ISWC", "ISRC", "MUSICBRAINZ_WORK", "MUSICBRAINZ_RECORDING", "SPOTIFY", "APPLE_MUSIC", "DEEZER", "YOUTUBE", "CUSTOM", "METADATA_MATCH"]);

/** What was made, kept and left out (the first hundred reasons, and how many). */
export class Summary {
  readonly result: ArchiveImportSummary = {
    created: { songs: 0, arrangements: 0, songbooks: 0, sets: 0, decks: 0, quizzes: 0, media: 0, notes: 0, files: 0, teams: 0 },
    kept: { songs: 0, arrangements: 0, songbooks: 0, sets: 0, decks: 0, quizzes: 0, media: 0 },
    leftOut: [],
    leftOutCount: 0,
  };
  leave(why: string) {
    this.result.leftOutCount += 1;
    if (this.result.leftOut.length < LEFT_OUT_SHOWN) this.result.leftOut.push(why);
  }
}

/** The files an archive held (already stored): their hash, and how big they really are. */
export type PresentFiles = ReadonlyMap<string, number>;

/** An address as an archive gives it, if a page may link to it: never a "javascript:" one. */
export function webAddress(address: string | null | undefined): string | null {
  if (!address || !URL.canParse(address)) return null;
  return /^https?:$/.test(new URL(address).protocol) ? address : null;
}

/** Whether a file is audio that took the right to upload it (issue #183), as an upload has it: what's recorded in Songverse doesn't. */
export function isUploadedAudio(file: Pick<ArchiveAttachment, "type" | "mimeType" | "origin">): boolean {
  return (file.type === "AUDIO" || file.mimeType.startsWith("audio/")) && file.origin !== "RECORDED";
}

/** Seen by a team: the owner's team, or the archive's when the importer is in it; else private. */
export function visibilityFor(owner: Owner, visibility: string, teamId: string | null | undefined, importerTeams: ReadonlySet<string>): { visibility: Visibility; visibleToTeamId: string | null } {
  if (visibility !== "TEAM") return { visibility: visibility as Exclude<Visibility, "TEAM">, visibleToTeamId: null };
  const team = owner.ownerTeamId ?? (teamId && importerTeams.has(teamId) ? teamId : null);
  return team ? { visibility: "TEAM", visibleToTeamId: team } : { visibility: "PRIVATE", visibleToTeamId: null };
}

export interface ServerTag {
  id: string;
  slug: string;
  label: string;
  scope: string;
  ownerUserId: string | null;
  ownerTeamId: string | null;
  isApproved: boolean;
}

/** The server's tags a song's archive tags are, by slug or label: approved global ones, or the owner's own. */
export function matchingTagIds(tags: readonly ServerTag[], owner: Owner, wanted: ArchiveSong["tags"]): string[] {
  const usable = (tag: ServerTag) => (tag.scope === "GLOBAL" && tag.isApproved) || (tag.scope === "USER" && tag.ownerUserId === owner.ownerUserId) || (tag.scope === "TEAM" && tag.ownerTeamId === owner.ownerTeamId);
  const ids = wanted.map((one) => tags.find((tag) => usable(tag) && (tag.slug === one.slug || tag.label.toLowerCase() === one.label.toLowerCase()))?.id).filter((id): id is string => !!id);
  return [...new Set(ids)];
}

/** A song's identifiers the server knows the type of, the first of each type. */
export function usableIdentifiers(identifiers: ArchiveSong["identifiers"]): ArchiveSong["identifiers"] {
  const types = new Set<string>();
  return identifiers.filter((identifier) => {
    if (types.has(identifier.type) || !IDENTIFIER_TYPES.has(identifier.type)) return false;
    types.add(identifier.type);
    return true;
  });
}

/** A new song's row: `present` the files the archive held (its picture only if it did). */
export function songData(song: ArchiveSong, document: SongDocumentV2, owner: Owner, workId: string, parentId: string | undefined, present: PresentFiles) {
  const image = !!song.imageSha256 && present.has(song.imageSha256);
  return {
    ...owner,
    workId,
    title: song.title,
    alternateTitle: song.alternateTitle ?? null,
    versionName: song.versionName ?? null,
    sortTitle: song.sortTitle ?? null,
    language: song.language,
    trustLabel: song.trustLabel ?? null,
    imageStorageKey: image ? song.imageSha256! : null,
    imageSourceUrl: image ? webAddress(song.imageSourceUrl) : null,
    copyright: song.copyright ?? null,
    copyrightYear: song.copyrightYear ?? null,
    publisher: song.publisher ?? null,
    album: song.album ?? null,
    year: song.year ?? null,
    isrc: song.isrc ?? null,
    reference: song.reference ?? null,
    notes: song.notes ?? null,
    ccli: song.ccli ?? null,
    capo: song.capo ?? null,
    documentJson: document as object,
    lyricsText: lyricsSearchText(document),
    ...(parentId && { parentVersionId: parentId, relationshipType: song.relationshipType ?? "UNKNOWN_ORIGIN" }),
    defaultGrooveStyleId: song.defaultGrooveStyleId ?? null,
    defaultGrooveVariant: song.defaultGrooveVariant ?? null,
  };
}

/** A song's file's row, its original kept only if the archive held it. */
export function attachmentData(file: ArchiveAttachment, songVersionId: string, uploadedByUserId: string, visibility: ReturnType<typeof visibilityFor>, present: PresentFiles) {
  const original = !!file.originalSha256 && present.has(file.originalSha256);
  const chords = readRecordingChords(file.recordingChords);
  const sheetReport = readSheetReport(file.sheetReport);
  return {
    songVersionId,
    type: file.type,
    filename: file.filename,
    mimeType: file.mimeType,
    storageKey: file.sha256,
    // Its real size, never the archive's word for it: it counts against the storage limit.
    sizeBytes: present.get(file.sha256) ?? file.sizeBytes,
    ...(original && { originalStorageKey: file.originalSha256, originalMimeType: file.originalMimeType ?? null, originalSizeBytes: present.get(file.originalSha256!) ?? null }),
    stemPart: file.stemPart ?? null,
    pitchOffset: file.pitchOffset ?? null,
    ...(file.cuePoints !== undefined && file.cuePoints !== null && { cuePoints: file.cuePoints as object }),
    locked: file.locked,
    origin: file.origin,
    detected: file.detected,
    partName: file.partName ?? null,
    instrument: file.instrument ?? null,
    writtenKey: file.writtenKey ?? null,
    recordingKey: file.recordingKey ?? null,
    recordingTempo: file.recordingTempo ?? null,
    recordingFirstBeat: file.recordingFirstBeat ?? null,
    recordingFreeIntro: file.recordingFreeIntro,
    recordingBeats: file.recordingBeats,
    recordingDownbeats: file.recordingDownbeats,
    ...(chords && { recordingChords: chords as unknown as Prisma.InputJsonValue }),
    recordingTimeSignature: file.recordingTimeSignature ?? null,
    multitrackId: file.multitrackId ?? null,
    multitrackName: file.multitrackName ?? null,
    otherTake: file.otherTake,
    ...(sheetReport && { sheetReport: { create: sheetReportData(sheetReport) } }),
    uploadedByUserId,
    ...visibility,
  };
}

/** A songbook's sections as the server keeps them; none when they can't be read. */
export function songbookSections(sections: ArchiveSongbook["sections"]): object | undefined {
  if (sections === undefined || sections === null) return undefined;
  try {
    return sectionsWithoutImages(validateSongbookSections(sections));
  } catch {
    return undefined;
  }
}

/** What every kind of set item keeps: its key, tempo, notes, transition (chords the set's own would take) timer, and how it moves on by itself. */
export function setItemCommon(item: ArchiveSet["items"][number]) {
  const timer = readItemTimer(item.timer);
  const autoNext = readAutoNext(item.autoNext);
  return {
    transposeSteps: item.transposeSteps,
    tempoOverride: item.tempoOverride ?? null,
    notes: item.notes ?? null,
    transition: item.transition ?? null,
    transitionNote: item.transitionNote ?? null,
    transitionChords: item.transitionChords.filter((chord) => TRANSITION_CHORD.test(chord)),
    ...(timer && { timer: timer as object }),
    autoplay: item.autoplay,
    ...(autoNext && { autoNext: autoNext as object }),
  };
}

/** A set's date as the server keeps it (midnight UTC), or none. */
export function setEventDate(eventDate: string | null | undefined): Date | null {
  return eventDate && /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? new Date(`${eventDate}T00:00:00Z`) : null;
}

/** A set's items, compared: what each is, in order (a JSON object's keys sorted, as the database keeps them in its own order). */
export function setFingerprint(rows: { kind: string; songVersionId?: string | null; text?: unknown; passage?: unknown; deckId?: string | null; quizId?: string | null }[]): string {
  return JSON.stringify(sorted(rows.map((row) => [row.kind, row.songVersionId ?? null, row.text ?? null, row.passage ?? null, ...(row.deckId ? [row.deckId] : []), ...(row.quizId ? [row.quizId] : [])])));
}

/** A quiz with its files' ids changed: media whose file has no new id is taken off its question. */
export function renameQuizFiles(document: QuizDocument, rename: (fileId: string) => string | undefined): QuizDocument {
  return {
    ...document,
    questions: document.questions.map(({ media, ...question }) => {
      const file = media && rename(media.file);
      return file ? { ...question, media: { ...media, file } } : question;
    }),
  };
}

/** A deck with its Quiz slides pointed at the quizzes `to` gives; a slide whose quiz has none is taken out. */
export function pointQuizSlides(document: DeckDocument, to: ReadonlyMap<string, string>): DeckDocument {
  return {
    ...document,
    slides: document.slides.flatMap((slide) => {
      if (!slide.quiz) return [slide];
      const quizId = to.get(slide.quiz.quizId);
      return quizId ? [{ ...slide, quiz: { quizId } }] : [];
    }),
  };
}

export type NoteWhere = { place: "ME" | "TEAM" | "SONGBOOK" | "SET" | "SONG"; teamId: string | null; songbookId: string | null; setlistId: string | null };

/**
 * Where an archive's note goes, or null when where it was isn't in the
 * archive: one's own (or any, into a person's own) stay theirs; a team's
 * goes to the owner's team, the archive's if the importer's in it, else
 * the importer's own; a songbook's or a set's to the one imported; a
 * song's only on a song the archive held.
 */
export function noteWhere(
  note: ArchiveNote,
  owner: Owner,
  into: { personal: boolean; importerTeams: ReadonlySet<string>; songbookIds: ReadonlyMap<string, string>; setIds: ReadonlyMap<string, string>; songsHeld: ReadonlyMap<string, string> },
): NoteWhere | null {
  const none = { teamId: null, songbookId: null, setlistId: null };
  if (note.place === "ME") return note.mine || into.personal ? { place: "ME", ...none } : null;
  if (note.place === "TEAM") {
    const teamId = owner.ownerTeamId ?? (note.teamId && into.importerTeams.has(note.teamId) ? note.teamId : null);
    return teamId ? { place: "TEAM", ...none, teamId } : { place: "ME", ...none };
  }
  if (note.place === "SONGBOOK") {
    const songbookId = note.songbookId ? into.songbookIds.get(note.songbookId) : undefined;
    return songbookId ? { place: "SONGBOOK", ...none, songbookId } : null;
  }
  if (note.place === "SET") {
    const setlistId = note.setId ? into.setIds.get(note.setId) : undefined;
    return setlistId ? { place: "SET", ...none, setlistId } : null;
  }
  return into.songsHeld.has(note.songId) ? { place: "SONG", ...none } : null;
}

/** A note's text as the importer's: another's says who wrote it. */
export function noteContent(note: ArchiveNote): string {
  return note.mine || !note.authorName ? note.content : `${note.authorName}: ${note.content}`;
}

/** Songs with their original (in the archive) before them. */
export function parentsFirst(songs: ArchiveSong[]): ArchiveSong[] {
  const byId = new Map(songs.map((song) => [song.id, song]));
  const done = new Set<string>();
  const order: ArchiveSong[] = [];
  const visit = (song: ArchiveSong, depth: number) => {
    if (done.has(song.id)) return;
    done.add(song.id);
    const parent = song.parentId ? byId.get(song.parentId) : undefined;
    if (parent && depth < 50) visit(parent, depth + 1);
    order.push(song);
  };
  for (const song of songs) visit(song, 0);
  return order;
}

export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted((value as Record<string, unknown>)[key])]));
  return value;
}

export function sameEntries(a: { songVersionId: string; entryCode: string | null }[], b: { songVersionId: string; entryCode: string | null }[]): boolean {
  const key = (rows: typeof a) => rows.map((row) => `${row.songVersionId}:${row.entryCode ?? ""}`).sort().join("|");
  return key(a) === key(b);
}

/** `name`, or "name (imported)", "name (imported 2)"… when it's taken. */
export function freeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? `${name} (imported)` : `${name} (imported ${n})`;
    if (!taken.includes(candidate)) return candidate;
  }
}
