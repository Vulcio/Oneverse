import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { SHEET_VERSIONS_KEPT, SheetEditError, correctSheet, markPlaces, moveBars, readSheetMusic, readSheetReport, sheetMusicText, undoneReport, writeXml, type SheetEditProblem, type SheetReport } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import type { Viewer } from "../access/access-policy.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { AttachmentsService } from "./attachments.service.js";
import type { CorrectSheetDto, ReviewSheetDto } from "./dto/upload-attachment.dto.js";
import { sheetReportData } from "./sheet-reports.js";

const WHY: Record<SheetEditProblem, string> = {
  missing: "edits: there is nothing to correct there",
  chord: "edits: that chord can't be read",
  held: "edits: a note is held over that bar line",
  repeat: "edits: a repeat or an ending starts or stops there",
};

/** Going over a converted sheet beside its PDF (issue #1054): what someone made of its places to check, and the corrections they made. */
@Injectable()
export class SheetReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly attachments: AttachmentsService,
  ) {}

  /** Marks places, or the whole song, as looked at. */
  async review(viewer: Viewer, songVersionId: string, attachmentId: string, { places = [], checked }: ReviewSheetDto): Promise<SheetReport> {
    await this.changeable(viewer, songVersionId, attachmentId);
    return this.prisma.client.$transaction(async (tx) => {
      const before = await this.lockedReport(tx, attachmentId);
      const report = markPlaces({ ...before, ...(checked !== undefined && { checked }) }, places);
      await tx.sheetReport.update({ where: { attachmentId }, data: sheetReportData(report) });
      return report;
    });
  }

  /**
   * Makes corrections on the sheet. A file's bytes never change under its id
   * (they're cached for good by it): the corrected sheet is a new file in the
   * place of the one before, with its report, and no conversion replaces it.
   */
  async correct(viewer: Viewer, songVersionId: string, attachmentId: string, { revision, edits, places = [] }: CorrectSheetDto) {
    const attachment = await this.changeable(viewer, songVersionId, attachmentId);
    const text = sheetMusicText(await this.storage.get(attachment.storageKey, attachment.storedInOrganizationId)) ?? "";
    const music = readSheetMusic(text);
    if (!music) throw new BadRequestException("This file can't be read as sheet music");
    let corrected;
    try {
      corrected = correctSheet(music.root, edits);
    } catch (error) {
      if (error instanceof SheetEditError) throw new BadRequestException(WHY[error.problem]);
      throw error;
    }
    const { moved } = corrected;
    return this.replace(viewer, songVersionId, attachment, writeXml(corrected.root), revision, async (tx, before) => {
      await tx.sheetVersion.create({ data: { attachmentId, music: text, report: before } });
      const old = await tx.sheetVersion.findMany({ where: { attachmentId }, orderBy: { createdAt: "desc" }, skip: SHEET_VERSIONS_KEPT, select: { id: true } });
      await tx.sheetVersion.deleteMany({ where: { id: { in: old.map(({ id }) => id) } } });
      return { ...moved.reduce(moveBars, markPlaces(before, places.map((place) => ({ place, mark: "corrected" as const })))), corrected: true, revision: revision + 1 };
    });
  }

  /** Puts the sheet back as it was before the corrections saved last. */
  async undo(viewer: Viewer, songVersionId: string, attachmentId: string, revision: number) {
    const attachment = await this.changeable(viewer, songVersionId, attachmentId);
    const last = await this.prisma.client.sheetVersion.findFirst({ where: { attachmentId }, orderBy: { createdAt: "desc" } });
    const report = last && readSheetReport(last.report);
    if (!report) throw new NotFoundException("No saved correction of this sheet can be taken back");
    return this.replace(viewer, songVersionId, attachment, last.music, revision, async (tx, before) => {
      // Taken back by someone else a moment ago.
      if (!(await tx.sheetVersion.deleteMany({ where: { id: last.id, attachmentId } })).count) throw changed();
      return undoneReport(report, before);
    });
  }

  /** The sheet's new content, as a new file in the place of the one before, with the report `reported` makes of its own. */
  private async replace(viewer: Viewer, songVersionId: string, attachment: { id: string; storageKey: string; storedInOrganizationId: string | null }, music: string, revision: number, reported: (tx: Prisma.TransactionClient, before: SheetReport) => Promise<SheetReport>) {
    const attachmentId = attachment.id;
    const body = Buffer.from(music, "utf8");
    await this.attachments.assertCanAddFile(viewer, songVersionId, body.length);
    const mimeType = "application/vnd.recordare.musicxml+xml";
    const { hash, sizeBytes } = await this.storage.put(body, mimeType, attachment.storedInOrganizationId);
    const id = await this.prisma.client.$transaction(async (tx) => {
      const before = await this.lockedReport(tx, attachmentId);
      if ((before.revision ?? 0) !== revision) throw changed();
      const report = await reported(tx, before);
      const kept = await tx.attachment.findUniqueOrThrow({ where: { id: attachmentId }, omit: { id: true, createdAt: true } });
      const created = await tx.attachment.create({
        data: {
          ...(kept as Prisma.AttachmentUncheckedCreateInput),
          // A compressed one is written out as it is.
          filename: kept.filename.replace(/\.mxl$/i, ".musicxml"),
          mimeType,
          storageKey: hash,
          sizeBytes,
          sheetReport: { create: sheetReportData(report) },
        },
        select: { id: true },
      });
      await tx.sheetVersion.updateMany({ where: { attachmentId }, data: { attachmentId: created.id } });
      await tx.attachment.delete({ where: { id: attachmentId } });
      return created.id;
    });
    if (hash !== attachment.storageKey) await this.storage.deleteUnreferencedFiles([attachment]);
    return this.attachments.presented(viewer, songVersionId, id);
  }

  /** The file, when the viewer may change it. */
  private async changeable(viewer: Viewer, songVersionId: string, attachmentId: string) {
    const { attachment, canChange } = await this.attachments.findWithRights(viewer, songVersionId, attachmentId);
    if (!canChange) throw new ForbiddenException("Only its uploader or the song's editors can correct this file");
    return attachment;
  }

  /** Its report, nobody else's change coming between reading and writing it. */
  private async lockedReport(tx: Prisma.TransactionClient, attachmentId: string): Promise<SheetReport> {
    await tx.$queryRaw`SELECT "attachmentId" FROM "SheetReport" WHERE "attachmentId" = ${attachmentId} FOR UPDATE`;
    const row = await tx.sheetReport.findUnique({ where: { attachmentId }, select: { report: true } });
    // Corrected by someone else a moment ago: another file has its place.
    if (!row && !(await tx.attachment.findUnique({ where: { id: attachmentId }, select: { id: true } }))) throw changed();
    const report = row && readSheetReport(row.report);
    if (!report) throw new NotFoundException("This file has no report");
    return report;
  }
}

const changed = () => new ConflictException({ code: "SHEET_CHANGED", message: "Someone corrected this sheet since you opened it: open it again to see their corrections" });
