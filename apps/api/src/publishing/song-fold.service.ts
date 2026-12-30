import { Injectable } from "@nestjs/common";
import {
  arrangementFromChart,
  generateId,
  ID_PREFIXES,
  mapChartIds,
  mapFlowIds,
  NoteAnchorSchema,
  remapNoteAnchor,
  newArrangementDocument,
  readSongDocument,
  remapArrangement,
  safeParseArrangementDocumentV2,
  snapshotChanges,
  type SongSnapshot,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { SongHistoryService } from "../song-versions/song-history.service.js";
import { foldCuePoints, foldNotes, keepsOwnArrangement, keptTo, ownArrangementName } from "./song-fold-rules.js";

type Tx = Prisma.TransactionClient;

/** One fold at a time, whichever process runs it. */
const FOLD_LOCK = 7_502_075;

/** What a merge by someone who manages both songs (issue #1034) does otherwise than one into the catalogue. */
export interface FoldOptions {
  /** Who merges them: what differs isn't suggested to anyone, as they chose which song stays. */
  mergedByUserId?: string;
  /** Both songs have the same owner: who saw its files still does. */
  sameOwner?: boolean;
}

/**
 * Folds a song into a catalogue song it duplicates (issue #75), so there's
 * one song rather than a copy: a song published as a copy before #73, or
 * one merged into a duplicate at review.
 *
 * Everything on it moves to the catalogue song - its arrangements (pointed
 * at the catalogue song's sections, lines and chords, by ID or by content),
 * files (kept to its owner, or its team), tags, set and songbook entries,
 * offline pins, chart settings, notes, submissions, the versions derived
 * from it - and how its owner had it becomes their arrangement of the
 * catalogue song (with its own notes as the description). Details and
 * credits that differ become a suggestion (#74) from its owner. Then it's
 * deleted, with its history. Merging two songs of one's own (issue #1034,
 * SongMergeService) goes through here too.
 */
@Injectable()
export class SongFoldService {
  constructor(
    private readonly history: SongHistoryService,
  ) {}

  /**
   * Folds `songId` into `targetId`, in `tx`. `proposerId` suggests its
   * details and credits where they differ (its owner, if a person, when
   * left out).
   */
  async fold(tx: Tx, songId: string, targetId: string, proposerId: string | null, { mergedByUserId, sameOwner = false }: FoldOptions = {}): Promise<{ arrangementId: string | null }> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FOLD_LOCK})`;
    const song = await tx.songVersion.findUniqueOrThrow({ where: { id: songId }, select: FOLDED_SONG });
    const target = await tx.songVersion.findUniqueOrThrow({ where: { id: targetId }, select: { id: true, workId: true, capo: true, notes: true, documentJson: true } });
    const songDoc = readSongDocument(song.documentJson);
    const targetDoc = readSongDocument(target.documentJson);
    const map = mapChartIds(songDoc, targetDoc);
    const fold: Fold = { tx, song, target, songDoc, targetDoc, map };

    await this.moveArrangements(fold);
    const ownArrangementId = await this.ownArrangement(fold);
    await this.suggestDetails(fold, mergedByUserId ? null : (proposerId ?? song.ownerUserId));
    await this.moveFiles(fold, keptTo(song, sameOwner));
    await this.movePeoplesChoices(fold);
    await this.moveSetsAndPlays(fold, ownArrangementId);
    await this.moveSongbookEntries(fold);
    await this.moveOfflinePins(fold);
    await this.moveChartSettings(fold, ownArrangementId);
    await this.moveNotes(fold);
    await this.moveDerivedVersions(fold);
    await this.deleteFolded(fold, ownArrangementId, mergedByUserId);
    return { arrangementId: ownArrangementId };
  }

  /** Its arrangements, pointed at the catalogue song (what doesn't map is left for their owners to review). */
  private async moveArrangements({ tx, song, target, map }: Fold) {
    const arrangements = await tx.arrangement.findMany({ where: { songVersionId: song.id }, select: { id: true, documentJson: true, isTeamDefault: true, ownerTeamId: true } });
    for (const arrangement of arrangements) {
      const parsed = safeParseArrangementDocumentV2(arrangement.documentJson);
      const teamHasDefault =
        arrangement.isTeamDefault && (await tx.arrangement.count({ where: { songVersionId: target.id, ownerTeamId: arrangement.ownerTeamId, isTeamDefault: true } })) > 0;
      await tx.arrangement.update({
        where: { id: arrangement.id },
        data: {
          songVersionId: target.id,
          ...(parsed.success && { documentJson: remapArrangement(parsed.data, map, target.id) as object }),
          ...(teamHasDefault && { isTeamDefault: false }),
        },
      });
    }
  }

  /** How its owner had it: their arrangement of the catalogue song, with its own notes as the description. Its id, or null when there's nothing to keep. */
  private async ownArrangement({ tx, song, target, songDoc, targetDoc, map }: Fold): Promise<string | null> {
    const played = arrangementFromChart(songDoc, targetDoc, map, target.id, { capo: song.capo, toCapo: target.capo });
    const notes = foldNotes(song, target);
    if (!keepsOwnArrangement(song, songDoc.sections.length, !!played, notes)) return null;
    const document = played ?? newArrangementDocument(targetDoc, target.id, () => generateId(ID_PREFIXES.arrangementItem));
    const teamDefault = song.ownerScope === "TEAM" && (await tx.arrangement.count({ where: { songVersionId: target.id, ownerTeamId: song.ownerTeamId, isTeamDefault: true } })) === 0;
    const created = await tx.arrangement.create({
      data: { songVersionId: target.id, ownerScope: song.ownerScope, ownerUserId: song.ownerUserId, ownerTeamId: song.ownerTeamId, name: ownArrangementName(song), description: notes, documentJson: document as object, isTeamDefault: teamDefault },
      select: { id: true },
    });
    return created.id;
  }

  /** Its details and credits, where they differ: a suggestion from `proposer` (not its own notes, which stay private). */
  private async suggestDetails({ tx, song, target }: Fold, proposer: string | null) {
    const [songNow, targetNow] = await Promise.all([this.history.before(tx, song.id), this.history.before(tx, target.id)]);
    if (!proposer || !songNow || !targetNow) return;
    const proposed: SongSnapshot = {
      ...targetNow.snapshot,
      details: { ...songNow.snapshot.details, notes: targetNow.snapshot.details.notes, versionName: targetNow.snapshot.details.versionName },
      credits: songNow.snapshot.credits,
    };
    if (snapshotChanges(targetNow.snapshot, proposed).length === 0) return;
    await tx.changeProposal.create({
      data: {
        songVersionId: target.id,
        proposerId: proposer,
        type: "METADATA_UPDATE",
        title: song.title,
        proposedChange: { $schema: "song-change/v1", base: targetNow.snapshot, proposed } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /** Files and reference recordings (issue #346): kept to who saw them (#73), cue points at the catalogue song's sections, stem separations following them (issue #63). */
  private async moveFiles({ tx, song, target, map }: Fold, kept: ReturnType<typeof keptTo>) {
    const songId = song.id;
    const shared = { songVersionId: songId, visibility: { in: ["SONG" as const, "SHARED" as const] } };
    if (kept === "team") await tx.attachment.updateMany({ where: shared, data: { visibility: "TEAM", visibleToTeamId: song.ownerTeamId } });
    else if (kept === "adder") {
      await tx.attachment.updateMany({ where: { ...shared, uploadedByUserId: null }, data: { uploadedByUserId: song.ownerUserId } });
      await tx.attachment.updateMany({ where: shared, data: { visibility: "PRIVATE" } });
    }
    // Their cue points (issue #110) at the catalogue song's sections; one that doesn't map is dropped.
    const cued = await tx.attachment.findMany({ where: { songVersionId: songId, cuePoints: { not: Prisma.DbNull } }, select: { id: true, cuePoints: true } });
    for (const file of cued) await tx.attachment.update({ where: { id: file.id }, data: { cuePoints: foldCuePoints(file.cuePoints, map.sections) ?? Prisma.DbNull } });
    await tx.attachment.updateMany({ where: { songVersionId: songId }, data: { songVersionId: target.id } });
    // Its reference recordings too, kept to their adders as its files are.
    if (kept === "team") await tx.songLink.updateMany({ where: shared, data: { visibility: "TEAM", visibleToTeamId: song.ownerTeamId } });
    else if (kept === "adder") {
      await tx.songLink.updateMany({ where: { ...shared, addedByUserId: null }, data: { addedByUserId: song.ownerUserId } });
      await tx.songLink.updateMany({ where: shared, data: { visibility: "PRIVATE" } });
    }
    await tx.songLink.updateMany({ where: { songVersionId: songId }, data: { songVersionId: target.id } });
    // Its stem separations follow the files they made: an HQ pass still to come lands in the song they're in now.
    await tx.stemSeparation.updateMany({ where: { songVersionId: songId }, data: { songVersionId: target.id } });
    // And its PDFs being made into sheet music (issue #1062).
    await tx.sheetConversion.updateMany({ where: { songVersionId: songId }, data: { songVersionId: target.id } });
  }

  /** Its image (#85) when the catalogue song has none, people's favorites, Quick selections and views (#81, #334), and its tags. */
  private async movePeoplesChoices({ tx, song, target }: Fold) {
    const [songId, targetId] = [song.id, target.id];
    // The same bytes stay stored either way.
    await tx.$executeRaw`
      UPDATE "SongVersion" AS target SET "imageStorageKey" = source."imageStorageKey", "imageSourceUrl" = source."imageSourceUrl"
      FROM "SongVersion" AS source
      WHERE target.id = ${targetId} AND source.id = ${songId} AND target."imageStorageKey" IS NULL AND source."imageStorageKey" IS NOT NULL`;
    // Both for one person merge.
    await tx.$executeRaw`
      INSERT INTO "FavoriteSong" ("userId", "songVersionId", "createdAt")
      SELECT "userId", ${targetId}, "createdAt" FROM "FavoriteSong" WHERE "songVersionId" = ${songId}
      ON CONFLICT ("userId", "songVersionId") DO NOTHING`;
    await tx.$executeRaw`
      INSERT INTO "QuickSelectionSong" ("userId", "songVersionId", "addedAt")
      SELECT "userId", ${targetId}, "addedAt" FROM "QuickSelectionSong" WHERE "songVersionId" = ${songId}
      ON CONFLICT ("userId", "songVersionId") DO NOTHING`;
    await tx.$executeRaw`
      INSERT INTO "SongView" ("userId", "songVersionId", "viewedAt", "count")
      SELECT "userId", ${targetId}, "viewedAt", "count" FROM "SongView" WHERE "songVersionId" = ${songId}
      ON CONFLICT ("userId", "songVersionId") DO UPDATE
        SET "viewedAt" = GREATEST("SongView"."viewedAt", EXCLUDED."viewedAt"), "count" = "SongView"."count" + EXCLUDED."count"`;
    // Tags it has that the catalogue song doesn't.
    const tags = await tx.songVersionTag.findMany({ where: { songVersionId: songId }, select: { tagId: true } });
    await tx.songVersionTag.createMany({ data: tags.map(({ tagId }) => ({ songVersionId: targetId, tagId })), skipDuplicates: true });
  }

  /** Sets (its owner's own play their arrangement where they played the song as written), the plays it was sung in (issue #1028) and the requests it fulfilled (issue #1034). */
  private async moveSetsAndPlays({ tx, song, target }: Fold, ownArrangementId: string | null) {
    if (ownArrangementId) {
      await tx.setlistItem.updateMany({
        where: { songVersionId: song.id, arrangementId: null, setlist: song.ownerScope === "TEAM" ? { ownerTeamId: song.ownerTeamId } : { ownerUserId: song.ownerUserId } },
        data: { arrangementId: ownArrangementId },
      });
    }
    await tx.setlistItem.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id } });
    // Into the other song's work.
    await tx.songPlay.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id, workId: target.workId } });
    await tx.songRequest.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id } });
  }

  /** Songbooks: one entry per song and songbook, with its number there if the other song has none. */
  private async moveSongbookEntries({ tx, song, target }: Fold) {
    for (const entry of await tx.songbookEntry.findMany({ where: { songVersionId: song.id }, select: { id: true, songbookId: true, entryCode: true } })) {
      const there = await tx.songbookEntry.findFirst({ where: { songVersionId: target.id, songbookId: entry.songbookId }, select: { id: true, entryCode: true } });
      if (there) {
        await tx.songbookEntry.delete({ where: { id: entry.id } });
        if (!there.entryCode && entry.entryCode) await tx.songbookEntry.update({ where: { id: there.id }, data: { entryCode: entry.entryCode } });
      } else await tx.songbookEntry.update({ where: { id: entry.id }, data: { songVersionId: target.id } });
    }
  }

  /** Offline pins: one per user and song. */
  private async moveOfflinePins({ tx, song, target }: Fold) {
    for (const pin of await tx.offlinePin.findMany({ where: { kind: "SONG", targetId: song.id }, select: { id: true, userId: true } })) {
      const there = await tx.offlinePin.count({ where: { userId: pin.userId, kind: "SONG", targetId: target.id } });
      if (there > 0) await tx.offlinePin.delete({ where: { id: pin.id } });
      else await tx.offlinePin.update({ where: { id: pin.id }, data: { targetId: target.id } });
    }
  }

  /** Chart settings: an arrangement's follow it; the song-as-written ones go to its owner's arrangement, or the song. Players' chosen chord shapes (issue #207) follow, unless they already chose one for that chord there. */
  private async moveChartSettings({ tx, song, target }: Fold, ownArrangementId: string | null) {
    for (const choice of await tx.chordShapeChoice.findMany({ where: { songVersionId: song.id } })) {
      const there = await tx.chordShapeChoice.count({ where: { userId: choice.userId, songVersionId: target.id, instrument: choice.instrument, tuning: choice.tuning, chord: choice.chord } });
      if (there > 0) await tx.chordShapeChoice.delete({ where: { id: choice.id } });
      else await tx.chordShapeChoice.update({ where: { id: choice.id }, data: { songVersionId: target.id } });
    }
    await tx.chartPreference.updateMany({ where: { songVersionId: song.id, arrangementId: { not: null } }, data: { songVersionId: target.id } });
    const key = ownArrangementId ?? "";
    for (const preference of await tx.chartPreference.findMany({ where: { songVersionId: song.id, arrangementKey: "" }, select: { id: true, userId: true } })) {
      const there = await tx.chartPreference.count({ where: { userId: preference.userId, songVersionId: target.id, arrangementKey: key } });
      if (there > 0) await tx.chartPreference.delete({ where: { id: preference.id } });
      else await tx.chartPreference.update({ where: { id: preference.id }, data: { songVersionId: target.id, arrangementKey: key, arrangementId: ownArrangementId } });
    }
  }

  /** Notes (issue #256), pinned to the same places in the catalogue song (what has no match there moves up); submissions and suggestions. */
  private async moveNotes({ tx, song, target, songDoc, targetDoc, map }: Fold) {
    const flowMap = mapFlowIds(songDoc, targetDoc, map);
    for (const note of await tx.note.findMany({ where: { songVersionId: song.id }, select: { id: true, anchor: true } })) {
      const anchor = NoteAnchorSchema.safeParse(note.anchor);
      await tx.note.update({ where: { id: note.id }, data: { songVersionId: target.id, anchor: anchor.success ? remapNoteAnchor(anchor.data, map, flowMap) : { kind: "song" } } });
    }
    await tx.submission.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id } });
    await tx.changeProposal.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id } });
  }

  /** Versions derived from it (a translation) now derive from the catalogue song, in its Work - which can't derive from itself. */
  private async moveDerivedVersions({ tx, song, target }: Fold) {
    await tx.songVersion.updateMany({ where: { id: target.id, parentVersionId: song.id }, data: { parentVersionId: null, relationshipType: null } });
    await tx.songVersion.updateMany({ where: { parentVersionId: song.id }, data: { parentVersionId: target.id } });
    if (song.workId === target.workId) return;
    await tx.songVersion.updateMany({ where: { workId: song.workId, NOT: { id: song.id } }, data: { workId: target.workId } });
    await tx.songPlay.updateMany({ where: { workId: song.workId }, data: { workId: target.workId } });
  }

  /** References that don't cascade, then the song, and its Work if nothing's left in it; the fold in the catalogue song's history of changes. */
  private async deleteFolded({ tx, song, target }: Fold, ownArrangementId: string | null, mergedByUserId: string | undefined) {
    await tx.work.updateMany({ where: { preferredOriginalVersionId: song.id }, data: { preferredOriginalVersionId: null } });
    await tx.auditEvent.updateMany({ where: { songVersionId: song.id }, data: { songVersionId: target.id } });
    await tx.songVersion.delete({ where: { id: song.id } });
    await tx.work.deleteMany({ where: { id: song.workId, versions: { none: {} } } });
    await tx.auditEvent.create({
      data: { action: "UPDATED", entityType: "SongVersion", entityId: target.id, songVersionId: target.id, ...(mergedByUserId && { actorUserId: mergedByUserId }), metadata: { folded: song.id, arrangement: ownArrangementId } },
    });
  }
}

/** What a fold reads of the song folded. */
const FOLDED_SONG = {
  id: true,
  workId: true,
  title: true,
  versionName: true,
  notes: true,
  capo: true,
  documentJson: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  ownerUser: { select: { displayName: true, locale: true } },
  ownerTeam: { select: { name: true } },
} satisfies Prisma.SongVersionSelect;

/** One fold under way: the transaction, both songs and their charts, and how the folded one's IDs map onto the other's. */
interface Fold {
  tx: Tx;
  song: Prisma.SongVersionGetPayload<{ select: typeof FOLDED_SONG }>;
  target: { id: string; workId: string; capo: number | null; notes: string | null; documentJson: Prisma.JsonValue };
  songDoc: ReturnType<typeof readSongDocument>;
  targetDoc: ReturnType<typeof readSongDocument>;
  map: ReturnType<typeof mapChartIds>;
}
