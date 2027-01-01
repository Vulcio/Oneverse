import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { compareEntryCodes, pdfToConvert, type ConvertSongbookSheetsRequest, type SongbookSheetConversions } from "@oneverse/core";
import type { Queue } from "bullmq";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SonicAccessService } from "../stem-separation/sonic-access.service.js";
import type { SeparationServer } from "../stem-separation/sonic-servers.js";
import { FEED, FEED_JOB_OPTIONS, givenUp, TOOK_TOO_LONG } from "./sheet-conversion.processor.js";
import { NOT_GRANTED, SheetConversionService } from "./sheet-conversion.service.js";

type Which = ConvertSongbookSheetsRequest["which"];
const FAILURES_SHOWN = 100;
const WORKING = ["QUEUED", "SUBMITTED"] as const;

/**
 * A songbook's PDFs made into sheet music at once (issue #1086), from the
 * API: what there is to convert, asking for it, and stopping. Each is a
 * conversion of its own, waiting (`sentAt` null) until the Worker's feed
 * sends it, a few at a time.
 */
@Injectable()
export class SongbookSheetConversionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly conversions: SheetConversionService,
    private readonly sonic: SonicAccessService,
    @InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue,
  ) {}

  async state(viewer: Viewer, songbookId: string): Promise<SongbookSheetConversions> {
    const [{ available, pdfs }, progress] = await Promise.all([this.pdfs(viewer, songbookId), this.progress(songbookId)]);
    const failures = pdfs.filter(({ which }) => which === "failed").sort((a, b) => compareEntryCodes(a.entryCode ?? "", b.entryCode ?? ""));
    return {
      available,
      missing: pdfs.filter(({ which }) => which === "missing").length,
      older: pdfs.filter(({ which }) => which === "older").length,
      failed: failures.length,
      failures: failures.slice(0, FAILURES_SHOWN).map(({ songVersionId, entryCode, title, filename, error }) => ({ songVersionId, entryCode, title, filename, error })),
      ...progress,
    };
  }

  async start(viewer: Viewer, songbookId: string, which: Which): Promise<SongbookSheetConversions> {
    const { available, notGranted, pdfs } = await this.pdfs(viewer, songbookId);
    if (!available && notGranted) throw new ForbiddenException(NOT_GRANTED);
    if (!available) throw new BadRequestException("The Sonic server can't make sheet music from a PDF: it needs version 1.12 or later, with its converter");
    const asked = pdfs.filter((pdf) => pdf.which === which);
    await this.prisma.client.$transaction(async (tx) => {
      // Pressed twice, each is asked for once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sheet-conversions:${songbookId}`}))`;
      const running = await tx.sheetConversion.findMany({ where: { songbookId, status: { in: [...WORKING] } }, select: { sourceAttachmentId: true, sentAt: true } });
      const already = new Set(running.filter((row) => !givenUp(row.sentAt)).map((row) => row.sourceAttachmentId));
      const createdAt = new Date();
      await tx.sheetConversion.createMany({
        data: asked
          .filter((pdf) => !already.has(pdf.attachmentId))
          .map((pdf) => ({ songVersionId: pdf.songVersionId, sourceAttachmentId: pdf.attachmentId, sourceFilename: pdf.filename, requestedByUserId: viewer.id, sonicServerId: pdf.server.id, ownServer: Boolean(pdf.server.owner), songbookId, sentAt: null, createdAt })),
      });
    });
    await this.queue.add(FEED, {}, FEED_JOB_OPTIONS);
    return this.state(viewer, songbookId);
  }

  async stop(viewer: Viewer, songbookId: string): Promise<SongbookSheetConversions> {
    await this.prisma.client.sheetConversion.deleteMany({ where: { songbookId, status: "QUEUED", sentAt: null } });
    return this.state(viewer, songbookId);
  }

  /** The songbook's PDFs the viewer sees, on songs they can change and whose server has the converter, for them to use, with what there is to do with each. */
  private async pdfs(viewer: Viewer, songbookId: string) {
    const songs = await this.prisma.client.songVersion.findMany({
      where: { AND: [{ deletedAt: null, songbookEntries: { some: { songbookId } } }, viewer.isGlobalAdmin ? {} : await this.access.contentEditableBy(viewer.id)] },
      select: {
        id: true,
        title: true,
        ownerScope: true,
        ownerTeamId: true,
        songbookEntries: { where: { songbookId }, select: { entryCode: true }, take: 1 },
        attachments: {
          where: { type: { in: ["PDF", "MUSICXML"] } },
          select: { id: true, type: true, filename: true, visibility: true, uploadedByUserId: true, sheetReport: { select: { converterVersion: true, corrected: true, checked: true } } },
        },
      },
    });
    // Songs of one team, or of no team, go to one server.
    const servers = new Map<string | null, Promise<{ server: SeparationServer; version: string } | null>>();
    let notGranted = false;
    const serverOf = (song: (typeof songs)[number]) => {
      const team = song.ownerScope === "TEAM" ? song.ownerTeamId : null;
      if (!servers.has(team)) {
        servers.set(
          team,
          this.sonic.check(viewer, team, "sheets").then(async ({ server, refusal }) => {
            if (refusal === "not-granted") notGranted = true;
            if (refusal) return null;
            const version = server && (await this.conversions.converterOf(server));
            return server && version ? { server, version } : null;
          }),
        );
      }
      return servers.get(team)!;
    };
    // Another person's private file isn't said here.
    const seen = songs.flatMap((song) => song.attachments.filter((file) => file.type === "PDF" && (["SONG", "SHARED"].includes(file.visibility) || file.uploadedByUserId === viewer.id)).map((pdf) => ({ song, pdf })));
    const rows = await this.prisma.client.sheetConversion.findMany({
      where: { songVersion: { songbookEntries: { some: { songbookId } } } },
      orderBy: { createdAt: "desc" },
      distinct: ["sourceAttachmentId"],
      select: { sourceAttachmentId: true, status: true, error: true, sentAt: true },
    });
    const last = new Map(rows.map((row) => [row.sourceAttachmentId, row]));
    const found = await Promise.all(
      seen.map(async ({ song, pdf }) => {
        const at = await serverOf(song);
        const todo = at && pdfToConvert(pdf, song.attachments, at.version);
        const before = last.get(pdf.id);
        const working = before && WORKING.some((status) => status === before.status);
        const lost = !!working && givenUp(before.sentAt);
        if (!at || !todo || (working && !lost)) return [];
        const which: Which = lost || before?.status === "FAILED" ? "failed" : todo;
        return [{ which, server: at.server, songVersionId: song.id, title: song.title, entryCode: song.songbookEntries[0]?.entryCode ?? null, attachmentId: pdf.id, filename: pdf.filename, error: lost ? TOOK_TOO_LONG : (before?.error ?? null) }];
      }),
    );
    return { available: (await Promise.all(servers.values())).some(Boolean), notGranted, pdfs: found.flat() };
  }

  private async progress(songbookId: string): Promise<Pick<SongbookSheetConversions, "progress" | "heldBack">> {
    const working = (await this.prisma.client.sheetConversion.findMany({ where: { songbookId, status: { in: [...WORKING] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, sentAt: true, error: true } })).filter((row) => !givenUp(row.sentAt));
    if (!working.length) return { progress: null, heldBack: null };
    const done = await this.prisma.client.sheetConversion.count({ where: { songbookId, status: { in: ["COMPLETED", "FAILED"] }, createdAt: { gte: working[0]!.createdAt } } });
    const waiting = working.filter((row) => !row.sentAt);
    return { progress: { total: done + working.length, done, waiting: waiting.length }, heldBack: waiting.find((row) => row.error)?.error ?? null };
  }
}
