import { keepMarks, placesToCheck, readSheetReport, type SheetReport } from "@oneverse/core";
import type { Prisma, PrismaClient } from "@oneverse/db";

/** A report's row (issue #1057), from what the converter wrote. */
export function sheetReportData(report: SheetReport) {
  return {
    converter: report.converter?.name ?? null,
    converterVersion: report.converter?.version ?? null,
    source: report.source ?? null,
    report: report as unknown as Prisma.InputJsonObject,
    toCheck: placesToCheck(report),
    corrected: report.corrected ?? false,
    checked: report.checked ?? false,
  };
}

/** What a file's list says of its report; the whole of it is asked for on its own. */
export const SHEET_REPORT_SUMMARY = { toCheck: true, source: true, converter: true, converterVersion: true, corrected: true, checked: true } satisfies Prisma.SheetReportSelect;

/** The report with what someone had marked in the one before it (issue #1054). */
function marked(report: SheetReport, before: { report: Prisma.JsonValue } | null | undefined): SheetReport {
  const read = before && readSheetReport(before.report);
  // Corrected in Songverse: which one that is goes on being counted.
  return read ? keepMarks(read, { ...report, ...(read.revision && { revision: read.revision }) }) : report;
}

type StoredFile = { storageKey: string; storedInOrganizationId: string | null };

/**
 * A songbook's MusicXML file onto its song (issue #1057). The same bytes
 * aren't added twice; a newer conversion takes the place of the one the
 * converter made before, unless someone corrected or checked that one. A file
 * that came without a report is someone's own: never replaced.
 * `beside`: when it can't take that one's place, it's kept under this name instead (issue #1062).
 * Answers whether the file is on the song, and the stored files it may have left unused.
 */
export async function keepSheet(client: PrismaClient, file: Prisma.AttachmentUncheckedCreateInput, report: SheetReport | null, beside?: string): Promise<{ kept: boolean; unused: StoredFile[] }> {
  return client.$transaction(async (tx) => {
    const sheets = await tx.attachment.findMany({
      where: { songVersionId: file.songVersionId, type: "MUSICXML", OR: [{ storageKey: file.storageKey }, { filename: { equals: file.filename, mode: "insensitive" } }] },
      include: { sheetReport: { select: { corrected: true, checked: true, report: true } } },
    });
    const same = sheets.find((sheet) => sheet.storageKey === file.storageKey);
    if (same) {
      if (!report) return { kept: true, unused: [] };
      const data = sheetReportData(marked(report, same.sheetReport));
      // Checked or corrected once, it stays so.
      const { corrected, checked } = { corrected: data.corrected || !!same.sheetReport?.corrected, checked: data.checked || !!same.sheetReport?.checked };
      await tx.sheetReport.upsert({ where: { attachmentId: same.id }, create: { attachmentId: same.id, ...data }, update: { ...data, corrected, checked } });
      return { kept: true, unused: [] };
    }
    const earlier = report ? sheets.filter((sheet) => sheet.sheetReport) : [];
    const byHand = !!report && (report.corrected || report.checked);
    if (!byHand && earlier.some((sheet) => sheet.sheetReport!.corrected || sheet.sheetReport!.checked)) {
      if (!beside || !report) return { kept: false, unused: [{ storageKey: file.storageKey, storedInOrganizationId: file.storedInOrganizationId ?? null }] };
      await tx.attachment.create({ data: { ...file, filename: beside, sheetReport: { create: sheetReportData(report) } } satisfies Prisma.AttachmentUncheckedCreateInput });
      return { kept: true, unused: [] };
    }
    const [last] = earlier;
    await tx.attachment.create({
      data: {
        ...file,
        // Whom it's shown to, and what it's for, stay as they were.
        ...(last && { visibility: last.visibility, visibleToTeamId: last.visibleToTeamId, instrument: last.instrument, writtenKey: last.writtenKey }),
        ...(report && { sheetReport: { create: sheetReportData(marked(report, last?.sheetReport)) } }),
      } satisfies Prisma.AttachmentUncheckedCreateInput,
    });
    await tx.attachment.deleteMany({ where: { id: { in: earlier.map((sheet) => sheet.id) } } });
    return { kept: true, unused: earlier };
  });
}
