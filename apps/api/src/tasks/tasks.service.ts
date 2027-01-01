import { Injectable } from "@nestjs/common";
import type { BackgroundTask, DeckImporting } from "@oneverse/core";
import { ARCHIVE_OWNER_NAMES, archivePage, archiveSubject } from "../archives/archives.service.js";
import { webAddresses } from "../common/utils/web-apps.js";
import { isImporting } from "../decks/deck-history.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { givenUp } from "../sheet-conversion/sheet-conversion.processor.js";
import { sectionsAgainOf } from "../stem-separation/analysis.js";

/** One that nothing has touched for this long was lost with its process: not shown as going. */
const LOST_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
const AT_MOST = 50;

/**
 * The background tasks someone started that are still going (issue #1098),
 * read from what each keeps of itself - a separation's status, an import's
 * count - so there's no second record of them to go stale.
 */
@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  async running(userId: string): Promise<BackgroundTask[]> {
    const lists = await Promise.all([this.stems(userId), this.sheets(userId), this.songbookSheets(userId), this.sheetCharts(userId), this.bulkUploads(userId), this.songInfo(userId), this.archives(userId), this.slides(userId)]);
    return lists.flat().sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  private get since() {
    return new Date(Date.now() - LOST_AFTER_MS);
  }

  private async stems(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.stemSeparation.findMany({
      where: { requestedByUserId: userId, status: { in: ["QUEUED", "SUBMITTED", "FAST_READY"] }, updatedAt: { gt: this.since }, songVersion: { deletedAt: null } },
      include: { songVersion: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: AT_MOST,
    });
    return rows
      // An analysis nobody asked for says nothing.
      .filter((row) => sectionsAgainOf(row.hints) !== "words")
      .map((row) => ({
        id: row.id,
        kind: row.analysisOnly ? "ANALYSIS" : "STEMS",
        subject: row.songVersion.title,
        url: `/library/${row.songVersionId}?tab=audio`,
        step: row.status === "QUEUED" ? "waiting" : row.status === "FAST_READY" ? "refining" : "working",
        done: null,
        total: null,
        startedAt: row.createdAt.toISOString(),
      }));
  }

  private async sheets(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.sheetConversion.findMany({
      where: { requestedByUserId: userId, songbookId: null, status: { in: ["QUEUED", "SUBMITTED"] }, songVersion: { deletedAt: null } },
      include: { songVersion: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: AT_MOST,
    });
    return rows
      .filter((row) => !givenUp(row.sentAt))
      .map((row) => ({ id: row.id, kind: "SHEET", subject: row.songVersion.title, url: `/library/${row.songVersionId}?tab=files`, step: row.status === "QUEUED" ? "waiting" : "working", done: null, total: null, startedAt: row.createdAt.toISOString() }));
  }

  /** A songbook's, as one: those asked for together were made at the same moment. */
  private async songbookSheets(userId: string): Promise<BackgroundTask[]> {
    const conversions = this.prisma.client.sheetConversion;
    const going = await conversions.groupBy({
      by: ["songbookId", "createdAt"],
      where: { requestedByUserId: userId, songbookId: { not: null }, status: { in: ["QUEUED", "SUBMITTED"] }, OR: [{ sentAt: null }, { sentAt: { gt: this.since } }] },
      orderBy: { createdAt: "desc" },
      take: AT_MOST,
    });
    return Promise.all(
      going.map(async ({ songbookId, createdAt }): Promise<BackgroundTask> => {
        const together = { songbookId, requestedByUserId: userId, createdAt };
        const [songbook, total, done] = await Promise.all([
          this.prisma.client.songbook.findUnique({ where: { id: songbookId! }, select: { name: true } }),
          conversions.count({ where: together }),
          conversions.count({ where: { ...together, status: { in: ["COMPLETED", "FAILED"] } } }),
        ]);
        return { id: `${songbookId}-${createdAt.getTime()}`, kind: "SONGBOOK_SHEETS", subject: songbook?.name ?? "", url: `/songbooks/${songbookId}`, step: "working", done, total, startedAt: createdAt.toISOString() };
      }),
    );
  }

  /** Not one being taken back. */
  private async sheetCharts(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.sheetChartRun.findMany({
      where: { requestedById: userId, status: { in: ["queued", "running"] }, createdAt: { gt: this.since } },
      include: { songbook: { select: { name: true } }, _count: { select: { songs: true } } },
      orderBy: { createdAt: "desc" },
      take: AT_MOST,
    });
    return Promise.all(
      rows.map(async (row): Promise<BackgroundTask> => {
        const done = await this.prisma.client.sheetChart.count({ where: { runId: row.id, outcome: { not: null } } });
        return { id: row.id, kind: "SHEET_CHARTS", subject: row.songbook.name, url: `/songbooks/${row.songbookId}`, step: row.status === "queued" ? "waiting" : "working", done, total: row._count.songs, startedAt: row.createdAt.toISOString() };
      }),
    );
  }

  private async bulkUploads(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.bulkUpload.findMany({ where: { requestedByUserId: userId, finishedAt: null, total: { gt: 0 }, updatedAt: { gt: this.since } }, include: { songbook: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: AT_MOST });
    return rows.map((row) => ({ id: row.id, kind: "BULK_UPLOAD", subject: row.songbook.name, url: `/songbooks/${row.songbookId}`, step: "working", done: row.done + row.failed, total: row.total, startedAt: row.createdAt.toISOString() }));
  }

  private async songInfo(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.songInfoRefresh.findMany({ where: { requestedById: userId, status: { in: ["queued", "running"] }, createdAt: { gt: this.since } }, select: { id: true, songbookId: true, status: true, done: true, total: true, createdAt: true, songbook: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: AT_MOST });
    return rows.map((row) => ({ id: row.id, kind: "SONG_INFO", subject: row.songbook.name, url: `/songbooks/${row.songbookId}`, step: row.status === "queued" ? "waiting" : "working", done: row.done, total: row.total, startedAt: row.createdAt.toISOString() }));
  }

  private async archives(userId: string): Promise<BackgroundTask[]> {
    const rows = await this.prisma.client.contentArchive.findMany({ where: { requestedByUserId: userId, trigger: "MANUAL", status: { in: ["PENDING", "RUNNING"] }, createdAt: { gt: this.since } }, include: ARCHIVE_OWNER_NAMES, orderBy: { createdAt: "desc" }, take: AT_MOST });
    if (rows.length === 0) return [];
    const { oneverse } = await webAddresses();
    return rows.map((row) => ({ id: row.id, kind: row.kind === "EXPORT" ? "ARCHIVE_EXPORT" : "ARCHIVE_IMPORT", subject: archiveSubject(row), url: archivePage(row, oneverse), step: row.status === "PENDING" ? "waiting" : "working", done: null, total: null, startedAt: row.createdAt.toISOString() }));
  }

  /** Files being made into slides: the deck says how far its is, the file who sent it. */
  private async slides(userId: string): Promise<BackgroundTask[]> {
    const files = await this.prisma.client.deckFile.findMany({
      where: { uploadedByUserId: userId, createdAt: { gt: this.since }, deck: { OR: ["waiting", "working"].map((state) => ({ importing: { path: ["state"], equals: state } })) } },
      select: { id: true, deckId: true, createdAt: true, deck: { select: { importing: true } } },
    });
    const going = files.filter((file) => isImporting(file.deck.importing, file.id));
    if (going.length === 0) return [];
    const { slides } = await webAddresses();
    return going.map((file) => {
      const { name, state, done, pages } = file.deck.importing as unknown as DeckImporting;
      return { id: file.id, kind: "SLIDES", subject: name, url: slides && `${slides}/decks/${file.deckId}`, step: state === "waiting" ? "waiting" : "working", done: pages ? done : null, total: pages || null, startedAt: file.createdAt.toISOString() };
    });
  }
}
