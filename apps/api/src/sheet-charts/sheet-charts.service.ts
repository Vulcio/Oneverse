import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ConflictException, Injectable, Logger } from "@nestjs/common";
import { compareEntryCodes, parseSongDocumentV2, readSheetMusic, readSongDocument, sheetMusicText, songFromSheet, takesFromSheet, type FromSheet, type SongbookSheetCharts, type SongDocumentV2 } from "@oneverse/core";
import type { Queue } from "bullmq";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { SHEET_CHARTS_QUEUE } from "../jobs/jobs.constants.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { StorageService } from "../storage/storage.service.js";

export interface SheetChartsJob {
  runId: string;
  /** Who takes it back: of the songs changed, those they may change. */
  undoneById?: string;
}

type Run = NonNullable<SongbookSheetCharts["run"]>;
type Why = SongbookSheetCharts["left"][number]["why"];
const TAKEN: readonly string[] = ["chart", "chords", "bars"] satisfies FromSheet[];
/** Nothing to take, until the song or its sheet changes. */
const NOTHING: readonly string[] = ["different", "empty", "unreadable"] satisfies Why[];
const LEFT: readonly string[] = [...NOTHING, "changed", "failed"];
const WORKING = ["queued", "running", "undoing"];
const LEFT_SHOWN = 100;
const JOB_OPTIONS = { attempts: 3, backoff: { type: "exponential", delay: 10_000 }, removeOnComplete: { count: 100 }, removeOnFail: { count: 100 } } as const;

/**
 * A songbook's charts made or completed from its songs' sheet music, all at
 * once (issue #1099): asked for, stopped and taken back from the API; the
 * Worker goes through the songs one by one, each what `songFromSheet` takes.
 * What a song had before is kept until the next time, to take it back.
 */
@Injectable()
export class SheetChartsService {
  private readonly logger = new Logger(SheetChartsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly songs: SongVersionsService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    @InjectQueue(SHEET_CHARTS_QUEUE) private readonly queue: Queue<SheetChartsJob>,
  ) {}

  async state(viewer: Viewer, songbookId: string): Promise<SongbookSheetCharts> {
    const client = this.prisma.client;
    const [todo, last] = await Promise.all([this.todo(viewer, songbookId), client.sheetChartRun.findFirst({ where: { songbookId }, orderBy: { createdAt: "desc" } })]);
    const of = (took: FromSheet) => todo.filter((song) => song.takes === took).length;
    const offered = { chart: of("chart"), chords: of("chords"), bars: of("bars") };
    if (!last) return { ...offered, run: null, left: [] };
    const outcomes = await client.sheetChart.groupBy({ by: ["outcome"], where: { runId: last.id }, _count: true });
    const count = (...which: (string | null)[]) => outcomes.filter(({ outcome }) => which.includes(outcome)).reduce((sum, { _count }) => sum + _count, 0);
    const all = outcomes.reduce((sum, { _count }) => sum + _count, 0);
    const [undone, kept, made] = [count("undone"), count("kept"), count(...TAKEN)];
    const undoing = last.status === "undoing";
    const rows = await client.sheetChart.findMany({
      where: { runId: last.id, outcome: { in: [...LEFT] }, songVersion: { deletedAt: null, songbookEntries: { some: { songbookId } } } },
      select: { songVersionId: true, outcome: true, songVersion: { select: { title: true, songbookEntries: { where: { songbookId }, select: { entryCode: true }, take: 1 } } } },
    });
    const left = rows
      .map((row) => ({ songVersionId: row.songVersionId, entryCode: row.songVersion.songbookEntries[0]?.entryCode ?? null, title: row.songVersion.title, why: row.outcome as Why }))
      .sort((a, b) => compareEntryCodes(a.entryCode ?? "", b.entryCode ?? ""));
    return {
      ...offered,
      run: {
        status: last.status as Run["status"],
        total: undoing ? made + undone + kept : all,
        done: undoing ? undone + kept : all - count(null),
        chart: count("chart"),
        chords: count("chords"),
        bars: count("bars"),
        undone,
        kept,
        finishedAt: last.finishedAt?.toISOString() ?? null,
      },
      left: left.slice(0, LEFT_SHOWN),
    };
  }

  /** Every song there's something to take for; the run under way, when there's one. */
  async start(viewer: Viewer, songbookId: string): Promise<SongbookSheetCharts> {
    const todo = await this.todo(viewer, songbookId);
    const run = await this.alone(songbookId, async (tx, working) => {
      if (working || !todo.length) return null;
      // Only the last one can be taken back.
      await tx.$executeRaw`UPDATE "SheetChart" SET "before" = NULL WHERE "before" IS NOT NULL AND "runId" IN (SELECT "id" FROM "SheetChartRun" WHERE "songbookId" = ${songbookId})`;
      return tx.sheetChartRun.create({ data: { songbookId, requestedById: viewer.id, songs: { createMany: { data: todo.map(({ songVersionId, attachmentId }) => ({ songVersionId, attachmentId })) } } } });
    });
    if (run) await this.queue.add("make", { runId: run.id }, JOB_OPTIONS);
    return this.state(viewer, songbookId);
  }

  async stop(viewer: Viewer, songbookId: string): Promise<SongbookSheetCharts> {
    await this.prisma.client.sheetChartRun.updateMany({ where: { songbookId, status: { in: ["queued", "running"] } }, data: { status: "stopped", finishedAt: new Date() } });
    return this.state(viewer, songbookId);
  }

  async undo(viewer: Viewer, songbookId: string): Promise<SongbookSheetCharts> {
    const run = await this.alone(songbookId, async (tx, working) => {
      if (working) throw new ConflictException("The songbook's charts are being made or taken back: wait until that's over");
      const last = await tx.sheetChartRun.findFirst({ where: { songbookId }, orderBy: { createdAt: "desc" } });
      if (!last || !(await tx.sheetChart.count({ where: { runId: last.id, outcome: { in: [...TAKEN] } } }))) throw new BadRequestException("There's nothing to take back");
      return tx.sheetChartRun.update({ where: { id: last.id }, data: { status: "undoing", finishedAt: null } });
    });
    await this.queue.add("undo", { runId: run.id, undoneById: viewer.id }, JOB_OPTIONS);
    return this.state(viewer, songbookId);
  }

  /** One request at a time for a songbook, with whether it has a run under way. */
  private alone<T>(songbookId: string, then: (tx: Parameters<Parameters<PrismaService["client"]["$transaction"]>[0]>[0], working: boolean) => Promise<T>): Promise<T> {
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sheet-charts:${songbookId}`}))`;
      return then(tx, (await tx.sheetChartRun.count({ where: { songbookId, status: { in: WORKING } } })) > 0);
    });
  }

  /** The songbook's songs the viewer can change. */
  private async editable(viewer: Viewer, songbookId: string) {
    return { AND: [{ deletedAt: null, songbookEntries: { some: { songbookId } } }, viewer.isGlobalAdmin ? {} : await this.access.contentEditableBy(viewer.id)] };
  }

  /** Those with sheet music the viewer sees, its newest, that lack something it may have; not those it had nothing for, as they both are. */
  private async todo(viewer: Viewer, songbookId: string): Promise<{ songVersionId: string; attachmentId: string; takes: FromSheet }[]> {
    const client = this.prisma.client;
    const sheets = await client.attachment.findMany({
      // Another person's private file isn't used.
      where: { type: "MUSICXML", OR: [{ visibility: { in: ["SONG", "SHARED"] } }, { uploadedByUserId: viewer.id }], songVersion: await this.editable(viewer, songbookId) },
      orderBy: { createdAt: "desc" },
      distinct: ["songVersionId"],
      select: { id: true, songVersionId: true },
    });
    const ids = sheets.map((sheet) => sheet.songVersionId);
    const [about, refused] = await Promise.all([
      client.$queryRaw<{ id: string; words: boolean; chords: boolean; bars: boolean; revision: number | null }[]>`
        SELECT "id", coalesce("lyricsText", '') ~ '[[:alpha:]]' AS "words",
          jsonb_path_exists("documentJson", '$.sections[*].lines[*].chords[0]') AS "chords",
          jsonb_path_exists("documentJson", '$.sections[*].rhythm.bars[0]') AS "bars",
          ("documentJson"->>'revision')::int AS "revision"
        FROM "SongVersion" WHERE "id" = ANY(${ids})`,
      client.sheetChart.findMany({ where: { songVersionId: { in: ids }, outcome: { in: [...NOTHING] } }, select: { songVersionId: true, attachmentId: true, revision: true } }),
    ]);
    const songs = new Map(about.map((song) => [song.id, song]));
    const nothing = new Set(refused.map((row) => `${row.songVersionId} ${row.attachmentId} ${row.revision}`));
    return sheets.flatMap(({ id, songVersionId }) => {
      const song = songs.get(songVersionId);
      const takes = song && takesFromSheet(song);
      return takes && !nothing.has(`${songVersionId} ${id} ${song.revision}`) ? [{ songVersionId, attachmentId: id, takes }] : [];
    });
  }

  /** The Worker's part: each song not done yet, until it's stopped. */
  async make(runId: string) {
    const client = this.prisma.client;
    await client.sheetChartRun.updateMany({ where: { id: runId, status: "queued" }, data: { status: "running" } });
    const run = await client.sheetChartRun.findUnique({ where: { id: runId } });
    if (run?.status !== "running") return { skipped: run?.status ?? "gone" };
    let made = 0;
    for (const song of await client.sheetChart.findMany({ where: { runId, outcome: null }, select: { id: true, songVersionId: true, attachmentId: true } })) {
      if (!(await client.sheetChartRun.count({ where: { id: runId, status: "running" } }))) return { made, stopped: true };
      const result = await this.takeFrom(song.songVersionId, song.attachmentId, run.requestedById);
      await client.sheetChart.updateMany({ where: { id: song.id }, data: { outcome: result.outcome, revision: result.revision, ...(result.before && { before: result.before as object }) } });
      if (TAKEN.includes(result.outcome)) made++;
    }
    const ended = await client.sheetChartRun.updateMany({ where: { id: runId, status: "running" }, data: { status: "done", finishedAt: new Date() } });
    if (ended.count) await this.over(runId);
    return { made };
  }

  /** Whoever started it is told (issue #1098); not when they stopped it or took it back themselves. */
  private async over(runId: string) {
    const client = this.prisma.client;
    const run = await client.sheetChartRun.findUnique({ where: { id: runId }, select: { requestedById: true, songbookId: true, songbook: { select: { name: true } } } });
    if (!run) return;
    const [all, done] = await Promise.all([client.sheetChart.count({ where: { runId } }), client.sheetChart.count({ where: { runId, outcome: { in: [...TAKEN] } } })]);
    await this.notifications.taskOver(run.requestedById, { kind: "SHEET_CHARTS", subject: run.songbook.name, failed: done === 0, counts: { done, failed: all - done }, url: `/songbooks/${run.songbookId}` });
  }

  private async takeFrom(songVersionId: string, attachmentId: string, authorUserId: string | null, again = true): Promise<{ outcome: FromSheet | Why; revision: number | null; before?: SongDocumentV2 }> {
    const client = this.prisma.client;
    const [row, file] = await Promise.all([
      client.songVersion.findFirst({ where: { id: songVersionId, deletedAt: null }, select: { documentJson: true } }),
      client.attachment.findUnique({ where: { id: attachmentId }, select: { storageKey: true, storedInOrganizationId: true } }),
    ]);
    if (!row || !file) return { outcome: "changed", revision: null };
    let revision: number | null = null;
    try {
      const before = readSongDocument(row.documentJson);
      revision = before.revision;
      const music = readSheetMusic(sheetMusicText(await this.storage.get(file.storageKey, file.storedInOrganizationId)) ?? "");
      if (!music) return { outcome: "unreadable", revision };
      const found = songFromSheet(before, music);
      if (!found) return { outcome: "changed", revision };
      if (typeof found === "string") return { outcome: found, revision };
      await this.songs.saveDocument(songVersionId, revision, found.document, authorUserId);
      return { outcome: found.took, revision: found.document.revision, before };
    } catch (error) {
      // Saved by someone in between: as it is now, once.
      if (error instanceof ConflictException) return again ? this.takeFrom(songVersionId, attachmentId, authorUserId, false) : { outcome: "changed", revision };
      this.logger.warn(`${songVersionId}: ${error instanceof Error ? error.message : String(error)}`);
      return { outcome: "failed", revision };
    }
  }

  /** The Worker's part of taking it back: each song as it was, unless it was changed since. */
  async takeBack(runId: string, undoneById: string) {
    const client = this.prisma.client;
    const [run, viewer] = await Promise.all([client.sheetChartRun.findUnique({ where: { id: runId } }), client.user.findUnique({ where: { id: undoneById }, select: { id: true, isGlobalAdmin: true } })]);
    if (run?.status !== "undoing") return { skipped: run?.status ?? "gone" };
    let undone = 0;
    const taken = viewer ? await client.sheetChart.findMany({ where: { runId, outcome: { in: [...TAKEN] }, songVersion: await this.editable(viewer, run.songbookId) }, select: { id: true } }) : [];
    for (const { id } of taken) {
      const song = await client.sheetChart.findUnique({ where: { id }, include: { songVersion: { select: { documentJson: true } } } });
      if (!song?.before) continue;
      const now = readSongDocument(song.songVersion.documentJson);
      let same = now.revision === song.revision;
      if (same) {
        try {
          await this.songs.saveDocument(song.songVersionId, now.revision, parseSongDocumentV2({ ...(song.before as object), revision: now.revision + 1 }), undoneById);
          undone++;
        } catch (error) {
          if (!(error instanceof ConflictException)) throw error;
          same = false;
        }
      }
      await client.sheetChart.updateMany({ where: { id }, data: { outcome: same ? "undone" : "kept" } });
    }
    await client.sheetChartRun.updateMany({ where: { id: runId }, data: { status: "undone", finishedAt: new Date() } });
    return { undone };
  }

  /** Its job failed for good: what was done stays, and can be taken back. */
  async failed(runId: string) {
    const runs = this.prisma.client.sheetChartRun;
    const failed = { status: "failed", finishedAt: new Date() };
    const making = await runs.updateMany({ where: { id: runId, status: { in: ["queued", "running"] } }, data: failed });
    if (making.count) await this.over(runId);
    else await runs.updateMany({ where: { id: runId, status: "undoing" }, data: failed });
  }
}
