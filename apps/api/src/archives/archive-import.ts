import { COLLECTION_MAX, COLLECTION_PARTS, CollectionShownSchema, DECK_LIMITS, deckKeepCalendars, deckQuizIds, NoteAnchorSchema, QUIZ_LIMITS, readQuizDocument, readDeckDocument, readSetMedia, readItemPassage, renameDeckFiles, readItemScreenTemplate, readItemText, safeParseArrangementDocumentV2, safeParseSongDocumentV2, slugify, type CollectionPart, type MediaKind } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { calendarsSeen } from "../decks/deck-calendars.service.js";
import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { z } from "zod";
import type { AccessPolicyService } from "../access/access-policy.service.js";
import { joinTeamOrganization } from "../organizations/organizations.service.js";
import { DECK_FILE_LIMITS, deckFileType } from "../decks/deck-files.js";
import { readMediaUse } from "../media/media-files.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { QUIZ_FILE_LIMITS, quizFileType } from "../quizzes/quiz-files.js";
import { capabilitiesOf } from "../roles/capabilities.js";
import type { SongHistoryService } from "../song-versions/song-history.service.js";
import type { StorageQuotaService } from "../storage/storage-quota.service.js";
import type { StorageService } from "../storage/storage.service.js";
import {
  ARCHIVE_FILES,
  ARCHIVE_FORMAT_VERSION,
  ArchiveContentSchemas,
  ArchiveManifestSchema,
  isSha256,
  type ArchiveAttachment,
  type ArchiveContent,
  type ArchiveImportSummary,
  type ArchiveQuiz,
  type ArchiveSet,
  type ArchiveSong,
  type ArchiveSongbook,
} from "./archive-format.js";
import type { ArchiveOwner } from "./archive-export.js";
import {
  attachmentData,
  freeName,
  matchingTagIds,
  noteContent,
  noteWhere,
  parentsFirst,
  pointQuizSlides,
  renameQuizFiles,
  sameEntries,
  sameJson,
  setEventDate,
  setFingerprint,
  setItemCommon,
  songbookSections,
  songData,
  Summary,
  usableIdentifiers,
  visibilityFor,
  webAddress,
  isUploadedAudio,
  type Owner,
  type PresentFiles,
  type ServerTag,
} from "./archive-import-rules.js";
import { readArchive } from "./archive-zip.js";

type Tx = Prisma.TransactionClient;
/** Who a quiz comes in for: with a deck's file (issue #848), an organisation too. */
export type QuizOwner = Owner | { ownerScope: "ORGANIZATION"; ownerUserId: null; ownerTeamId: null; ownerOrganizationId: string };

export interface ImportDeps {
  prisma: PrismaService;
  storage: StorageService;
  quota: StorageQuotaService;
  policy: AccessPolicyService;
  history: SongHistoryService;
}

/** Reads and checks an archive's content: what's missing is empty, what's wrong is refused with why. */
export async function readArchiveContent(
  body: Readable,
  folder: string,
  maxBytes: number,
  onFile: (sha256: string, path: string, sizeBytes: number) => Promise<void>,
): Promise<ArchiveContent> {
  const json = await readArchive(body, {
    json: new Set(Object.values(ARCHIVE_FILES)),
    wantsFile: (name) => name.startsWith("files/") && isSha256(name.slice(6)),
    folder,
    maxBytes,
    onFile: async (name, file) => {
      try {
        // Only bytes that are what the archive says they are.
        if (file.sha256 === name.slice(6)) await onFile(file.sha256, file.path, file.sizeBytes);
      } finally {
        await rm(file.path, { force: true });
      }
    },
  });
  const manifestJson = json.get(ARCHIVE_FILES.manifest);
  if (!manifestJson) throw new Error("This isn't a Oneverse archive: it has no manifest.json");
  const manifest = ArchiveManifestSchema.safeParse(manifestJson);
  if (!manifest.success) throw new Error("This isn't a Oneverse archive: its manifest.json can't be read");
  if (manifest.data.version > ARCHIVE_FORMAT_VERSION) throw new Error(`This archive was made by a newer Oneverse (format ${manifest.data.version}); update this server to import it`);
  const part = <T>(name: string, schema: z.ZodType<T>, fallback: T): T => {
    const value = json.get(name);
    if (value === undefined) return fallback;
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`${name} in the archive can't be read (${issue?.path.join(".") ?? ""}: ${issue?.message ?? "invalid"})`);
    }
    return parsed.data;
  };
  return {
    manifest: manifest.data,
    songs: part(ARCHIVE_FILES.songs, ArchiveContentSchemas.songs, []),
    arrangements: part(ARCHIVE_FILES.arrangements, ArchiveContentSchemas.arrangements, []),
    songbooks: part(ARCHIVE_FILES.songbooks, ArchiveContentSchemas.songbooks, []),
    sets: part(ARCHIVE_FILES.sets, ArchiveContentSchemas.sets, []),
    notes: part(ARCHIVE_FILES.notes, ArchiveContentSchemas.notes, []),
    decks: part(ARCHIVE_FILES.decks, ArchiveContentSchemas.decks, []),
    quizzes: part(ARCHIVE_FILES.quizzes, ArchiveContentSchemas.quizzes, []),
    media: part(ARCHIVE_FILES.media, ArchiveContentSchemas.media, []),
    collections: part(ARCHIVE_FILES.collections, ArchiveContentSchemas.collections, []),
  };
}

/**
 * Brings an archive's content in for `destination` (issue #351), as
 * `importerId`: everything gets new IDs and belongs to the destination;
 * nothing already there is changed. A song, an arrangement, a songbook or a
 * set that's already there the same is used as it is (so importing twice
 * adds nothing). What the archive points at without holding (a catalogue
 * song) is kept only if the importer can see it; the rest is left out, with
 * why. People the archive names are never made authors of anything: notes
 * by others say who wrote them in their text.
 *
 * `present` is the files the archive held (already stored); a file it only
 * names is left out.
 */
export async function importArchiveContent(deps: ImportDeps, content: ArchiveContent, destination: ArchiveOwner, importerId: string, present: PresentFiles): Promise<ArchiveImportSummary> {
  const db = deps.prisma.client;
  const summary = new Summary();
  const importer = await db.user.findUniqueOrThrow({ where: { id: importerId }, select: { id: true, isGlobalAdmin: true } });
  const importerTeams = new Set(await deps.policy.teamIds(importer.id));
  const mayUploadAudio = importer.isGlobalAdmin || (await capabilitiesOf(db, importer.id)).canUploadAudio;

  // Where each of the archive's teams' content goes.
  const teamMap = await planTeams(deps, content, destination);
  // Storage: what the files will count, checked before anything is written.
  await checkStorage(deps, content, teamMap, importer.id, present);
  const songs = await songResolver(deps, content, importer.id);

  const tags = await db.tag.findMany({ select: { id: true, slug: true, label: true, scope: true, ownerUserId: true, ownerTeamId: true, isApproved: true } });
  const tuning = new Map((await db.tuningPreset.findMany({ select: { id: true, slug: true } })).map((preset) => [preset.slug, preset.id]));

  await db.$transaction(
    async (tx) => {
      await teamMap.create(tx, importer.id, summary);
      const run: ImportRun = {
        deps,
        tx,
        content,
        destination,
        importerId: importer.id,
        importerTeams,
        mayUploadAudio,
        present,
        summary,
        teamMap,
        songs,
        tags,
        tuning,
        links: new Map(),
        attachments: [],
        arrangementIds: new Map(),
        songbookIds: new Map(),
        setIds: new Map(),
        deckIds: new Map(),
        mediaIds: new Map(),
        quizIds: new Map(),
      };
      await importSongs(run);
      await importArrangements(run);
      await importSongbooks(run);
      await importQuizzes(run);
      await importDecks(run);
      await importMedia(run);
      await importCollections(run);
      await importSets(run);
      await pointMultitracksAtSets(run);
      await importNotes(run);
    },
    { timeout: 30 * 60 * 1000, maxWait: 30_000 },
  );
  return summary.result;
}

type TeamMap = Awaited<ReturnType<typeof planTeams>>;
type SongResolver = Awaited<ReturnType<typeof songResolver>>;

/** One import in its transaction: what it reads from, and the IDs it gave so far (the archive's ID to the new one). */
interface ImportRun {
  deps: ImportDeps;
  tx: Tx;
  content: ArchiveContent;
  destination: ArchiveOwner;
  importerId: string;
  importerTeams: ReadonlySet<string>;
  /** Whether they may upload audio files (issue #183): an archive is no way around it. */
  mayUploadAudio: boolean;
  /** The files the archive held (already stored). */
  present: PresentFiles;
  summary: Summary;
  teamMap: TeamMap;
  songs: SongResolver;
  tags: ServerTag[];
  /** Tuning presets by slug. */
  tuning: ReadonlyMap<string, string>;
  links: Map<string, string>;
  /** Files made, to point a multitrack's at its set once the sets are in. */
  attachments: { archive: ArchiveAttachment; id: string }[];
  arrangementIds: Map<string, string>;
  songbookIds: Map<string, string>;
  setIds: Map<string, string>;
  deckIds: Map<string, string>;
  /** The archive's media here, by its id there. */
  mediaIds: Map<string, string>;
  quizIds: Map<string, string>;
}

/** Refuses an import whose files don't fit where they go (a team made by the import has nothing to count yet). */
async function checkStorage(deps: ImportDeps, content: ArchiveContent, teamMap: TeamMap, importerId: string, present: PresentFiles) {
  const bytesByOwner = new Map<string, number>();
  // The bytes the archive really held: its own sizes are whatever whoever made it wrote.
  const bytesOf = (file: { sha256: string; originalSha256?: string | null }) => {
    const size = present.get(file.sha256);
    return size === undefined ? 0 : size + ((file.originalSha256 && present.get(file.originalSha256)) || 0);
  };
  for (const song of content.songs) {
    const key = teamMap.ownerOf(song.teamId).ownerTeamId ?? "me";
    for (const file of song.attachments) bytesByOwner.set(key, (bytesByOwner.get(key) ?? 0) + bytesOf(file));
  }
  for (const one of [...content.decks, ...content.quizzes]) {
    const key = teamMap.ownerOf(one.teamId).ownerTeamId ?? "me";
    for (const file of one.files) bytesByOwner.set(key, (bytesByOwner.get(key) ?? 0) + bytesOf(file));
  }
  for (const { teamId, file } of content.media) {
    const key = teamMap.ownerOf(teamId).ownerTeamId ?? "me";
    if (file) bytesByOwner.set(key, (bytesByOwner.get(key) ?? 0) + bytesOf(file));
  }
  for (const [key, bytes] of bytesByOwner) {
    if (key === "me") await deps.quota.assertCanStore(importerId, bytes);
    else if (!teamMap.created.has(key)) await deps.quota.assertCanStoreForTeam(importerId, key, bytes);
  }
}

/**
 * The songs things point at: the archive's own, once imported (`held`), and
 * songs the archive points at without holding them, kept if the importer can
 * see them - looked up before the transaction.
 */
async function songResolver(deps: ImportDeps, content: ArchiveContent, importerId: string) {
  const db = deps.prisma.client;
  const viewer = { id: importerId, isGlobalAdmin: false };
  const outside = new Map<string, string | null>();
  const outsideSong = async (songId: string): Promise<string | null> => {
    if (outside.has(songId)) return outside.get(songId)!;
    const song = await db.songVersion.findUnique({
      where: { id: songId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, publicationState: true, deletedAt: true },
    });
    const seen = song && (await deps.policy.canSeeSong(viewer, song)) ? song.id : null;
    outside.set(songId, seen);
    return seen;
  };
  for (const ref of [...content.arrangements, ...content.songbooks.flatMap((book) => book.entries), ...content.notes, ...content.sets.flatMap((set) => set.items)]) {
    const id = "songId" in ref ? ref.songId : null;
    if (id && !content.songs.some((song) => song.id === id)) await outsideSong(id);
  }
  const held = new Map<string, string>();
  return { held, resolve: async (songId: string) => held.get(songId) ?? (await outsideSong(songId)) };
}

/** Songs, parents first so a version goes in its original's Work; one already there the same is kept. */
async function importSongs(run: ImportRun) {
  const { tx, summary, songs } = run;
  const workOf = new Map<string, string>();
  for (const song of parentsFirst(run.content.songs)) {
    const owner = run.teamMap.ownerOf(song.teamId);
    const parsed = safeParseSongDocumentV2(song.documentJson);
    if (!parsed.success) {
      summary.leave(`Song "${song.title}": its chart can't be read`);
      continue;
    }
    const document = parsed.data;
    const existing = await tx.songVersion.findFirst({
      where: { ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, title: song.title, documentJson: { equals: document as object } },
      select: { id: true, workId: true },
    });
    if (existing) {
      songs.held.set(song.id, existing.id);
      workOf.set(existing.id, existing.workId);
      summary.result.kept.songs += 1;
      continue;
    }
    const parentId = song.parentId ? songs.held.get(song.parentId) : undefined;
    const workId = (parentId && workOf.get(parentId)) || (await tx.work.create({ data: {}, select: { id: true } })).id;
    const created = await tx.songVersion.create({ data: songData(song, document, owner, workId, parentId, run.present), select: { id: true } });
    if (!parentId) await tx.work.update({ where: { id: workId }, data: { preferredOriginalVersionId: created.id } });
    songs.held.set(song.id, created.id);
    workOf.set(created.id, workId);
    await importSongParts(run, song, owner, created.id);
    await run.deps.history.record(tx, created.id, { kind: "CREATED", authorUserId: run.importerId });
    summary.result.created.songs += 1;
  }
}

/** A new song's credits, tags, identifiers, links and files. */
async function importSongParts(run: ImportRun, song: ArchiveSong, owner: Owner, songVersionId: string) {
  const { tx, summary } = run;
  if (song.credits.length) {
    await tx.versionContributor.createMany({ data: song.credits.map((credit, displayOrder) => ({ songVersionId, source: credit.source ?? null, roles: credit.roles, displayOrder })) });
  }
  const tagIds = matchingTagIds(run.tags, owner, song.tags);
  if (tagIds.length) await tx.songVersionTag.createMany({ data: tagIds.map((tagId) => ({ songVersionId, tagId })) });
  for (const identifier of usableIdentifiers(song.identifiers)) {
    await tx.songVersionIdentifier.create({
      data: {
        songVersionId,
        type: identifier.type as never,
        value: identifier.value,
        sourceUrl: webAddress(identifier.sourceUrl),
        note: identifier.note ?? null,
        ...(identifier.details !== undefined && identifier.details !== null && { details: identifier.details as object }),
      },
    });
  }
  for (const link of song.links) {
    if (!webAddress(link.url)) {
      summary.leave(`Link "${link.label}" of "${song.title}": its address isn't a web address`);
      continue;
    }
    const made = await tx.songLink.create({
      data: {
        songVersionId,
        url: link.url,
        service: link.service,
        value: link.value ?? null,
        label: link.label,
        startSeconds: link.startSeconds ?? null,
        addedByUserId: run.importerId,
        ...visibilityFor(owner, link.visibility, link.visibleToTeamId, run.importerTeams),
      },
      select: { id: true },
    });
    run.links.set(link.id, made.id);
  }
  for (const file of song.attachments) {
    if (!run.present.has(file.sha256)) {
      summary.leave(`File "${file.filename}" of "${song.title}": not in the archive`);
      continue;
    }
    if (!run.mayUploadAudio && isUploadedAudio(file)) {
      summary.leave(`File "${file.filename}" of "${song.title}": uploading audio files needs a role that allows it`);
      continue;
    }
    const visibility = visibilityFor(owner, file.visibility, file.visibleToTeamId, run.importerTeams);
    const made = await tx.attachment.create({ data: attachmentData(file, songVersionId, run.importerId, visibility, run.present), select: { id: true } });
    run.attachments.push({ archive: file, id: made.id });
    summary.result.created.files += 1;
  }
}

/** An arrangement's row on `songId` (a set item's own with `setlistItemId`), or null when it can't be read. */
async function arrangementData(run: ImportRun, arrangement: ArchiveContent["arrangements"][number], owner: Owner, songId: string, setlistItemId: string | null) {
  const parsed = safeParseArrangementDocumentV2(arrangement.documentJson);
  if (!parsed.success) return null;
  return {
    ...owner,
    songVersionId: songId,
    name: arrangement.name,
    description: arrangement.description ?? null,
    instrumentation: arrangement.instrumentation?.slice(0, 100) || null,
    documentJson: { ...parsed.data, songVersionId: songId } as object,
    isTeamDefault: !!owner.ownerTeamId && arrangement.isTeamDefault && (await run.tx.arrangement.count({ where: { songVersionId: songId, ownerTeamId: owner.ownerTeamId, isTeamDefault: true } })) === 0,
    setlistItemId,
    linkId: arrangement.linkId ? (run.links.get(arrangement.linkId) ?? null) : null,
    multitrackId: arrangement.multitrackId ?? null,
    guitarTuningPresetId: arrangement.guitarTuningSlug ? (run.tuning.get(arrangement.guitarTuningSlug) ?? null) : null,
  };
}

/** Arrangements (a set's own come with the set); one already there the same is kept. */
async function importArrangements(run: ImportRun) {
  const { tx, summary } = run;
  for (const arrangement of run.content.arrangements.filter((one) => !one.setItemId)) {
    const owner = run.teamMap.ownerOf(arrangement.teamId);
    const songId = await run.songs.resolve(arrangement.songId);
    if (!songId) {
      summary.leave(`Arrangement "${arrangement.name}" of "${arrangement.songTitle ?? arrangement.songId}": its song isn't on this server, or you can't see it`);
      continue;
    }
    const data = await arrangementData(run, arrangement, owner, songId, null);
    if (!data) {
      summary.leave(`Arrangement "${arrangement.name}": it can't be read`);
      continue;
    }
    const existing = await tx.arrangement.findFirst({
      where: { songVersionId: songId, ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, name: arrangement.name, setlistItemId: null },
      select: { id: true, documentJson: true },
    });
    if (existing && sameJson(existing.documentJson, data.documentJson)) {
      run.arrangementIds.set(arrangement.id, existing.id);
      summary.result.kept.arrangements += 1;
      continue;
    }
    const made = await tx.arrangement.create({ data, select: { id: true } });
    run.arrangementIds.set(arrangement.id, made.id);
    summary.result.created.arrangements += 1;
  }
}

/** Songbooks: a song or an entry code once each; one already there the same is kept, a new one with a free name. */
async function importSongbooks(run: ImportRun) {
  const { tx, summary } = run;
  for (const songbook of run.content.songbooks) {
    const owner = run.teamMap.ownerOf(songbook.teamId);
    const entries = await songbookEntries(run, songbook);
    const sameName = await tx.songbook.findMany({
      where: { ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, name: { startsWith: songbook.name } },
      select: { id: true, name: true, entries: { select: { songVersionId: true, entryCode: true } } },
    });
    const same = sameName.find((book) => book.name === songbook.name && sameEntries(book.entries, entries));
    if (same) {
      run.songbookIds.set(songbook.id, same.id);
      summary.result.kept.songbooks += 1;
      continue;
    }
    const sections = songbookSections(songbook.sections);
    const made = await tx.songbook.create({
      data: {
        ...owner,
        name: freeName(songbook.name, sameName.map((book) => book.name)),
        abbreviation: songbook.abbreviation ?? null,
        language: songbook.language ?? null,
        publisher: songbook.publisher ?? null,
        year: songbook.year ?? null,
        kind: songbook.kind,
        color: songbook.color ?? null,
        avatarStorageKey: songbook.avatarSha256 && run.present.has(songbook.avatarSha256) ? songbook.avatarSha256 : null,
        ...(sections && { sections }),
        entries: { create: entries },
      },
      select: { id: true },
    });
    run.songbookIds.set(songbook.id, made.id);
    summary.result.created.songbooks += 1;
  }
}

async function songbookEntries(run: ImportRun, songbook: ArchiveSongbook) {
  const entries: { songVersionId: string; entryCode: string | null }[] = [];
  const codes = new Set<string>();
  const inIt = new Set<string>();
  for (const entry of songbook.entries) {
    const songId = await run.songs.resolve(entry.songId);
    if (!songId) {
      run.summary.leave(`"${entry.songTitle ?? entry.songId}" in songbook "${songbook.name}": not on this server, or you can't see it`);
      continue;
    }
    const code = entry.entryCode?.trim() || null;
    if (inIt.has(songId) || (code && codes.has(code))) continue;
    inIt.add(songId);
    if (code) codes.add(code);
    entries.push({ songVersionId: songId, entryCode: code });
  }
  return entries;
}

/** Sets, their items and the arrangements of their own; one already there the same (name, date, items) is kept. */
async function importSets(run: ImportRun) {
  const { tx, summary } = run;
  for (const set of run.content.sets) {
    const owner = run.teamMap.ownerOf(set.teamId);
    const items = await setItems(run, set);
    const eventDate = setEventDate(set.eventDate);
    const sameName = await tx.setlist.findMany({
      where: { ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, name: set.name ?? null, eventDate },
      select: { id: true, items: { orderBy: { position: "asc" }, select: { kind: true, songVersionId: true, text: true, passage: true, deckId: true, quizId: true } } },
    });
    const mine = setFingerprint(items.map(({ data }) => ({ kind: data.kind!, songVersionId: data.songVersion?.connect?.id, text: data.text, passage: data.passage, deckId: data.deck?.connect?.id, quizId: data.quiz?.connect?.id })));
    const same = sameName.find((one) => setFingerprint(one.items) === mine);
    if (same) {
      run.setIds.set(set.id, same.id);
      summary.result.kept.sets += 1;
      continue;
    }
    const made = await tx.setlist.create({
      data: { ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, name: set.name ?? null, description: set.description ?? null, eventDate },
      select: { id: true },
    });
    run.setIds.set(set.id, made.id);
    const segments: string[] = [];
    for (const [position, name] of set.segments.entries()) segments.push((await tx.setSegment.create({ data: { setlistId: made.id, name, position, repeats: set.segmentsRepeating.includes(position) }, select: { id: true } })).id);
    // Never back in an earlier segment, whatever the file says: they follow one another.
    let segment = -1;
    for (const { archive, data } of items) {
      segment = Math.max(segment, archive.segment ?? -1);
      const segmentId = segments[segment];
      const item = await tx.setlistItem.create({ data: { ...data, ...(segmentId && { segment: { connect: { id: segmentId } } }), setlist: { connect: { id: made.id } } }, select: { id: true, songVersionId: true } });
      const own = run.content.arrangements.find((arrangement) => arrangement.setItemId === archive.id);
      if (own && item.songVersionId) {
        const arrangement = await arrangementData(run, own, owner, item.songVersionId, item.id);
        if (arrangement) {
          const created = await tx.arrangement.create({ data: arrangement, select: { id: true } });
          if (archive.arrangementId === own.id) await tx.setlistItem.update({ where: { id: item.id }, data: { arrangementId: created.id } });
          summary.result.created.arrangements += 1;
        }
      }
    }
    summary.result.created.sets += 1;
  }
}

/** A set's items in order, as rows: a song the importer can't have, a text or passage that can't be read, or a deck or quiz the archive doesn't hold, left out. */
async function setItems(run: ImportRun, set: ArchiveSet) {
  const items: { archive: ArchiveSet["items"][number]; data: Prisma.SetlistItemCreateWithoutSetlistInput }[] = [];
  for (const item of [...set.items].sort((a, b) => a.position - b.position)) {
    const common = setItemCommon(item);
    if (item.kind === "SONG") {
      const songId = item.songId ? await run.songs.resolve(item.songId) : null;
      if (!songId) {
        run.summary.leave(`"${item.songTitle ?? item.songId}" in set "${set.name ?? set.eventDate ?? ""}": not on this server, or you can't see it`);
        continue;
      }
      const arrangementId = item.arrangementId ? run.arrangementIds.get(item.arrangementId) : undefined;
      items.push({ archive: item, data: { kind: "SONG", position: items.length, ...common, songVersion: { connect: { id: songId } }, ...(arrangementId && { arrangement: { connect: { id: arrangementId } } }) } });
    } else if (item.kind === "TEXT") {
      const text = readItemText(item.text);
      if (!text) continue;
      items.push({ archive: item, data: { kind: "TEXT", position: items.length, ...common, text } });
    } else if (item.kind === "DECK") {
      const deckId = item.deckId ? run.deckIds.get(item.deckId) : undefined;
      if (!deckId) {
        run.summary.leave(`Presentation "${item.deckName ?? item.deckId}" in set "${set.name ?? set.eventDate ?? ""}": not in the archive`);
        continue;
      }
      items.push({ archive: item, data: { kind: "DECK", position: items.length, ...common, deck: { connect: { id: deckId } } } });
    } else if (item.kind === "QUIZ") {
      const quizId = item.quizId ? run.quizIds.get(item.quizId) : undefined;
      if (!quizId) {
        run.summary.leave(`Quiz "${item.quizName ?? item.quizId}" in set "${set.name ?? set.eventDate ?? ""}": not in the archive`);
        continue;
      }
      items.push({ archive: item, data: { kind: "QUIZ", position: items.length, ...common, quiz: { connect: { id: quizId } } } });
    } else {
      const passage = readItemPassage(item.passage);
      if (!passage) continue;
      const template = readItemScreenTemplate(item.screenTemplate);
      items.push({ archive: item, data: { kind: "PASSAGE", position: items.length, ...common, passage, ...(template && "builtIn" in template && { screenTemplate: template }) } });
    }
  }
  return items;
}

/** Quizzes (issue #819), with the files their questions show. */
async function importQuizzes(run: ImportRun) {
  const { summary } = run;
  for (const quiz of run.content.quizzes) {
    const made = await importQuiz(run.tx, quiz, run.teamMap.ownerOf(quiz.teamId), run.importerId, run.present, (what) => summary.leave(what));
    if (!made) continue;
    run.quizIds.set(quiz.id, made.id);
    if (made.kept) summary.result.kept.quizzes += 1;
    else summary.result.created.quizzes += 1;
    summary.result.created.files += made.files;
  }
}

/**
 * One quiz, with a new id: a file that isn't what a quiz takes, or whose
 * bytes the archive didn't hold, is taken off its question. One `owner` has
 * already, the same, is kept. Null when it can't be read.
 */
export async function importQuiz(tx: Tx, quiz: ArchiveQuiz, owner: QuizOwner, importerId: string, present: PresentFiles, leave: (what: string) => void): Promise<{ id: string; kept: boolean; files: number } | null> {
  let document;
  try {
    document = readQuizDocument(quiz.document);
  } catch {
    leave(`Quiz "${quiz.name}": it can't be read`);
    return null;
  }
  const files = new Map<string, (typeof quiz.files)[number] & { type: string; size: number }>();
  for (const file of quiz.files) {
    const size = present.get(file.sha256);
    const type = quizFileType(file.kind, file.mimeType);
    if (size === undefined) leave(`File "${file.filename}" of quiz "${quiz.name}": not in the archive`);
    else if (!type || size > QUIZ_FILE_LIMITS[file.kind]) leave(`File "${file.filename}" of quiz "${quiz.name}": not a file a quiz can show`);
    else files.set(file.id, { ...file, type, size });
  }
  const name = quiz.name.slice(0, QUIZ_LIMITS.name);
  const byBytes = renameQuizFiles(document, (id) => files.get(id)?.sha256);
  const sameName = await tx.quiz.findMany({ where: { ...owner, name }, select: { id: true, document: true, files: { select: { id: true, storageKey: true } } } });
  const same = sameName.find((one) => {
    try {
      const keys = new Map(one.files.map((file) => [file.id, file.storageKey]));
      return sameJson(renameQuizFiles(readQuizDocument(one.document), (id) => keys.get(id)), byBytes);
    } catch {
      return false;
    }
  });
  if (same) return { id: same.id, kept: true, files: 0 };
  const made = await tx.quiz.create({ data: { ...owner, name, document: renameQuizFiles(document, () => undefined) as object }, select: { id: true } });
  const ids = new Map<string, string>();
  for (const file of files.values()) {
    const created = await tx.quizFile.create({
      data: {
        quizId: made.id,
        kind: file.kind,
        storageKey: file.sha256,
        mimeType: file.type,
        filename: file.filename.slice(0, 200),
        sizeBytes: file.size,
        width: file.width ?? null,
        height: file.height ?? null,
        uploadedByUserId: importerId,
      },
      select: { id: true },
    });
    ids.set(file.id, created.id);
  }
  if (ids.size) await tx.quiz.update({ where: { id: made.id }, data: { document: renameQuizFiles(document, (id) => ids.get(id)) as object } });
  return { id: made.id, kept: false, files: ids.size };
}

/**
 * The quizzes a deck's Quiz slides show, by the archive's id: those that came
 * in with it, or one on this server the importer can see. Anyone a set is
 * shown to sees its deck's quizzes, so another's never comes in by its id.
 */
export async function quizzesOfDeck(tx: Tx, policy: AccessPolicyService, importerId: string, held: ReadonlyMap<string, string>, quizIds: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const outside: string[] = [];
  for (const id of quizIds) {
    const made = held.get(id);
    if (made) found.set(id, made);
    else outside.push(id);
  }
  if (outside.length === 0) return found;
  const viewer = { id: importerId, isGlobalAdmin: false };
  const quizzes = await tx.quiz.findMany({ where: { id: { in: outside } }, select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
  for (const quiz of quizzes) if (await policy.canSeeQuiz(viewer, quiz)) found.set(quiz.id, quiz.id);
  return found;
}

/**
 * Decks of slides (issue #679), with the files they show: each file gets a new
 * id, and a picture whose bytes the archive didn't hold is taken off its
 * slide. One already there the same (owner, name and slides, its files by
 * their bytes) is kept. Its brand kit isn't in archives: its colours and fonts
 * fall back to their defaults.
 */
async function importDecks(run: ImportRun) {
  const { tx, summary } = run;
  if (run.content.decks.length === 0) return;
  // Their calendars (issue #650) stay only where the importer sees whose they are.
  const calendars = await calendarsSeen(tx, { id: run.importerId, isGlobalAdmin: false });
  for (const deck of run.content.decks) {
    let document;
    try {
      document = readDeckDocument(deck.document);
    } catch {
      summary.leave(`Presentation "${deck.name}": it can't be read`);
      continue;
    }
    const slides = document.slides.length;
    document = pointQuizSlides(document, await quizzesOfDeck(tx, run.deps.policy, run.importerId, run.quizIds, deckQuizIds(document)));
    document = deckKeepCalendars(document, calendars);
    if (document.slides.length < slides) summary.leave(`Quiz slides of presentation "${deck.name}": their quiz isn't in the archive, or you can't see it`);
    const files = new Map<string, (typeof deck.files)[number]>();
    for (const file of deck.files) {
      const size = run.present.get(file.sha256);
      if (size === undefined) summary.leave(`File "${file.filename}" of presentation "${deck.name}": not in the archive`);
      else if (size > DECK_FILE_LIMITS[file.kind]) summary.leave(`File "${file.filename}" of presentation "${deck.name}": too big`);
      else files.set(file.id, file);
    }
    const owner = run.teamMap.ownerOf(deck.teamId);
    const media = readSetMedia(deck.setMedia);
    const byBytes = JSON.stringify(renameDeckFiles(document, (id) => files.get(id)?.sha256));
    const sameName = await tx.deck.findMany({
      where: { ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, name: deck.name.slice(0, DECK_LIMITS.name) },
      select: { id: true, document: true, setMedia: true, files: { select: { id: true, storageKey: true } } },
    });
    const taken = new Set(run.deckIds.values());
    const same = sameName.find((one) => {
      // A set's own photos or video (issue #906) are one item's alone: two alike in the archive stay two.
      if (!!one.setMedia !== !!media || (media && taken.has(one.id))) return false;
      try {
        const keys = new Map(one.files.map((file) => [file.id, file.storageKey]));
        return JSON.stringify(renameDeckFiles(readDeckDocument(one.document), (id) => keys.get(id))) === byBytes;
      } catch {
        return false;
      }
    });
    if (same) {
      run.deckIds.set(deck.id, same.id);
      summary.result.kept.decks += 1;
      continue;
    }
    const made = await tx.deck.create({
      data: { ...owner, name: deck.name.slice(0, DECK_LIMITS.name), document: renameDeckFiles(document, () => undefined) as object, ...(media && { setMedia: media }) },
      select: { id: true },
    });
    const ids = new Map<string, string>();
    for (const file of files.values()) {
      const created = await tx.deckFile.create({
        data: {
          deckId: made.id,
          kind: file.kind,
          storageKey: file.sha256,
          mimeType: file.mimeType,
          filename: file.filename.slice(0, 200),
          sizeBytes: run.present.get(file.sha256)!,
          width: file.width ?? null,
          height: file.height ?? null,
          uploadedByUserId: run.importerId,
        },
        select: { id: true },
      });
      ids.set(file.id, created.id);
      summary.result.created.files += 1;
    }
    await tx.deck.update({ where: { id: made.id }, data: { document: renameDeckFiles(document, (id) => ids.get(id)) as object } });
    run.deckIds.set(deck.id, made.id);
    summary.result.created.decks += 1;
  }
}

/** What's kept in Media (issue #910): the same file, or YouTube video, its new owner has there already is kept as it is. */
async function importMedia(run: ImportRun) {
  const { tx, summary } = run;
  for (const { id, teamId, kind, name, use, youtube, file, seconds } of run.content.media) {
    const owner = run.teamMap.ownerOf(teamId);
    const type = file && kind !== "youtube" ? deckFileType(kind, file.mimeType) : null;
    const size = file && run.present.get(file.sha256);
    if (kind === "youtube" ? !youtube : !type || size === undefined || size > type.limit) {
      summary.leave(`"${name}" of Media: ${file && size === undefined ? "not in the archive" : "it can't be read"}`);
      continue;
    }
    const what = kind === "youtube" ? { youtubeId: youtube! } : { storageKey: file!.sha256 };
    const of = { ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId };
    const there = await tx.mediaFile.findFirst({ where: { ...of, ...what, deletedAt: null }, select: { id: true } });
    if (there) {
      run.mediaIds.set(id, there.id);
      summary.result.kept.media += 1;
      continue;
    }
    const usual = readMediaUse(use);
    const made = await tx.mediaFile.create({
      select: { id: true },
      data: {
        ...of,
        ...what,
        kind,
        name: name.slice(0, 120),
        ...(usual && { use: usual }),
        ...(type && { mimeType: type.mimeType, filename: file!.filename.slice(0, 200), sizeBytes: size!, width: file!.width ?? null, height: file!.height ?? null }),
        seconds: seconds ?? null,
        uploadedByUserId: run.importerId,
        ...(kind === "youtube" && { previewedAt: new Date() }),
      },
    });
    run.mediaIds.set(id, made.id);
    summary.result.created.media += 1;
    if (file) summary.result.created.files += 1;
  }
}

/** Media's collections, with what of them came in; one of the same name and content its new owner has already is kept as it is. */
async function importCollections({ tx, content, teamMap, mediaIds, importerId }: ImportRun) {
  for (const { teamId, name, shown, media } of content.collections) {
    const look = CollectionShownSchema.safeParse(shown).data;
    if (!look) continue;
    const { ownerScope, ownerUserId, ownerTeamId } = teamMap.ownerOf(teamId);
    const of = { ownerScope, ownerUserId, ownerTeamId, name: name.slice(0, 120) };
    const held = [...new Set(media.flatMap((one) => mediaIds.get(one) ?? []))];
    const kinds = new Map((await tx.mediaFile.findMany({ where: { id: { in: held } }, select: { id: true, kind: true } })).map((one) => [one.id, COLLECTION_PARTS[one.kind as MediaKind]]));
    const room: Record<CollectionPart, number> = { ...COLLECTION_MAX };
    // No more of each than it can hold: a list written by hand could say anything.
    const items = held.filter((one) => kinds.has(one) && room[kinds.get(one)!]-- > 0);
    const alike = await tx.mediaCollection.findMany({ where: of, select: { items: { orderBy: { position: "asc" }, select: { mediaId: true } } } });
    if (alike.some((one) => one.items.map((item) => item.mediaId).join() === items.join())) continue;
    await tx.mediaCollection.create({ data: { ...of, shown: look, createdByUserId: importerId, items: { create: items.map((mediaId, position) => ({ mediaId, position })) } } });
  }
}

/** A multitrack's files belong to a set: pointed at the new one. */
async function pointMultitracksAtSets(run: ImportRun) {
  for (const { archive, id } of run.attachments) {
    const setId = archive.multitrackSetId ? run.setIds.get(archive.multitrackSetId) : undefined;
    if (setId) await run.tx.attachment.update({ where: { id }, data: { multitrackSetlistId: setId } });
  }
}

/** Notes: the importer's; another's say who wrote them. One already there the same isn't added again. */
async function importNotes(run: ImportRun) {
  const { tx, summary } = run;
  for (const note of run.content.notes) {
    const songId = await run.songs.resolve(note.songId);
    const anchor = NoteAnchorSchema.safeParse(note.anchor);
    if (!songId || !anchor.success) {
      summary.leave(`A note on "${note.songTitle ?? note.songId}": ${songId ? "it can't be read" : "its song isn't on this server, or you can't see it"}`);
      continue;
    }
    const where = noteWhere(note, run.teamMap.ownerOf(note.teamId), {
      personal: run.destination.scope === "USER",
      importerTeams: run.importerTeams,
      songbookIds: run.songbookIds,
      setIds: run.setIds,
      songsHeld: run.songs.held,
    });
    if (!where) {
      summary.leave(`A note on "${note.songTitle ?? note.songId}": where it was isn't in the archive`);
      continue;
    }
    const content = noteContent(note);
    const already = await tx.note.count({ where: { ...where, songVersionId: songId, authorUserId: run.importerId, content } });
    if (already > 0) continue;
    await tx.note.create({
      data: {
        ...where,
        songVersionId: songId,
        authorUserId: run.importerId,
        content,
        anchor: anchor.data as object,
        resolvedAt: note.resolvedAt ? new Date(note.resolvedAt) : null,
        replies: { create: note.replies.map((reply) => ({ authorUserId: run.importerId, content: reply.authorName ? `${reply.authorName}: ${reply.content}` : reply.content })) },
      },
    });
    summary.result.created.notes += 1;
  }
}

/** Where each of an archive's teams' content goes, and the teams an organisation's import makes. */
async function planTeams(deps: ImportDeps, content: ArchiveContent, destination: ArchiveOwner) {
  const db = deps.prisma.client;
  const fixed = (owner: Owner) => ({ ownerOf: (_teamId?: string | null) => owner, created: new Set<string>(), create: async (_tx: Tx, _by: string, _summary: Summary) => undefined });
  if (destination.scope === "USER") return fixed({ ownerScope: "USER", ownerUserId: destination.userId, ownerTeamId: null });
  if (destination.scope === "TEAM") return fixed({ ownerScope: "TEAM", ownerUserId: null, ownerTeamId: destination.teamId });

  // An organisation's: each team to its team by ID, then by name, or a new group; a person's content to a group named after them.
  const teams = await db.team.findMany({ where: { organizationId: destination.organizationId, usesSongverse: true }, select: { id: true, name: true } });
  const names = new Map(content.manifest.teams.map((team) => [team.id, team.name]));
  const wanted = new Set<string>();
  for (const item of [...content.songs, ...content.arrangements, ...content.songbooks, ...content.sets, ...content.decks, ...content.quizzes, ...content.notes]) wanted.add(item.teamId ?? "");
  const map = new Map<string, string>();
  const toCreate = new Map<string, string>();
  for (const key of wanted) {
    const name = (key ? names.get(key) : content.manifest.scope.name) ?? content.manifest.scope.name;
    const found = teams.find((team) => team.id === key) ?? teams.find((team) => team.name.toLowerCase() === name.toLowerCase());
    if (found) map.set(key, found.id);
    else toCreate.set(key, name.slice(0, 100));
  }
  const created = new Set<string>();
  return {
    created,
    ownerOf: (teamId?: string | null): Owner => ({ ownerScope: "TEAM", ownerUserId: null, ownerTeamId: map.get(teamId ?? "") ?? map.get("")! ?? [...map.values()][0]! }),
    create: async (tx: Tx, by: string, summary: Summary) => {
      for (const [key, name] of toCreate) {
        const team = await tx.team.create({
          data: { name, slug: `${slugify(name) || "team"}-${randomBytes(3).toString("hex")}`, organizationId: destination.organizationId, memberships: { create: { userId: by, role: "ADMIN" } } },
          select: { id: true },
        });
        await joinTeamOrganization(tx as never, team.id, [by]);
        map.set(key, team.id);
        created.add(team.id);
        summary.result.created.teams += 1;
      }
    },
  };
}
