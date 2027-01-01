import type { SongContents, SongContentsFilter } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import type { Viewer } from "../access/access-policy.service.js";
import { AttachmentsService } from "../attachments/attachments.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { SongLinksService } from "../song-links/song-links.service.js";

/*
 * What a song has (issue #1102): words and chords in its chart (columns the
 * database works out), a PDF or sheet music in its files, a YouTube video in
 * its links - of the files and links, only those the viewer sees.
 */

const PDF = { OR: [{ type: "PDF" }, { mimeType: "application/pdf" }] } satisfies Prisma.AttachmentWhereInput;
const SHEET = { type: "MUSICXML" } satisfies Prisma.AttachmentWhereInput;

const filesOf = (viewer: Viewer, teamIds: string[], kind: Prisma.AttachmentWhereInput): Prisma.AttachmentWhereInput => ({ AND: [kind, AttachmentsService.visibleWhere(viewer, { teamIds })] });
const videosOf = (viewer: Viewer, teamIds: string[]): Prisma.SongLinkWhereInput => ({ AND: [{ service: "YOUTUBE" }, SongLinksService.visibleWhere(viewer, teamIds)] });

/** The songs that have what `filter` says. */
export function songContentsWhere(viewer: Viewer, teamIds: string[], filter: SongContentsFilter): Prisma.SongVersionWhereInput {
  switch (filter) {
    case "chords":
      return { hasChords: true };
    case "lyricsOnly":
      return { hasLyrics: true, hasChords: false };
    case "noChart":
      return { hasLyrics: false, hasChords: false };
    case "pdf":
      return { attachments: { some: filesOf(viewer, teamIds, PDF) } };
    case "sheet":
      return { attachments: { some: filesOf(viewer, teamIds, SHEET) } };
    case "video":
      return { OR: [{ identifiers: { some: { type: "YOUTUBE" } } }, { links: { some: videosOf(viewer, teamIds) } }] };
  }
}

/** What each of the songs `ids` has, by its ID. */
export async function songContentsOf(prisma: PrismaService, viewer: Viewer, teamIds: string[], ids: string[]): Promise<Map<string, SongContents>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.client.songVersion.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      hasLyrics: true,
      hasChords: true,
      attachments: { where: filesOf(viewer, teamIds, { OR: [PDF, SHEET] }), select: { type: true } },
      identifiers: { where: { type: "YOUTUBE" }, select: { id: true } },
      links: { where: videosOf(viewer, teamIds), select: { id: true } },
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        lyrics: !!row.hasLyrics,
        chords: !!row.hasChords,
        pdf: row.attachments.some((file) => file.type !== "MUSICXML"),
        sheet: row.attachments.some((file) => file.type === "MUSICXML"),
        video: row.identifiers.length > 0 || row.links.length > 0,
      },
    ]),
  );
}
