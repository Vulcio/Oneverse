import { Injectable } from "@nestjs/common";
import { readSongDocument, transposeKey } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";

/** How many past dates one pass of the record writes, so a first run over years of dates goes in steps. */
const DATES_PER_PASS = 200;
const startOfTodayUtc = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
};

/** A set's songs, as they're written in the record. */
const SONGS = {
  where: { kind: "SONG", songVersionId: { not: null } },
  orderBy: { position: "asc" },
  select: { transposeSteps: true, songVersion: { select: { id: true, workId: true, title: true, ccli: true, documentJson: true } } },
} satisfies Prisma.Setlist$itemsArgs;
type SongItem = Prisma.SetlistItemGetPayload<{ select: (typeof SONGS)["select"] }>;

/**
 * The play record of the teams' own dates (issue #1028): each past event date
 * with a set goes in once, the first time it's over (the Worker, every few
 * hours); an organisation's event's shared set counts for each group whose
 * date it is. A set dated by hand, on no calendar date, goes in the same way
 * (issue #1077): its team's, or the first team's that changes an
 * organisation's.
 */
@Injectable()
export class PlaysRecorder {
  constructor(private readonly prisma: PrismaService) {}

  /** Writes the plays of past event dates, and of sets dated by hand, not recorded yet; how many it did. Runs until none are left. */
  async recordPastDates(): Promise<number> {
    let done = 0;
    for (const some of [() => this.recordDates(), () => this.recordSets()]) {
      for (;;) {
        const count = await some();
        done += count;
        if (count < DATES_PER_PASS) break;
      }
    }
    return done;
  }

  private async recordDates(): Promise<number> {
    const dates = await this.prisma.client.teamEventDate.findMany({
      where: { playsRecordedAt: null, cancelled: false, replaced: false, setlistId: { not: null }, date: { lt: new Date(startOfTodayUtc()) }, event: { rehearsalForId: null } },
      select: {
        id: true,
        date: true,
        setlistId: true,
        event: { select: { teamId: true, typeId: true, type: { select: { name: true } } } },
        setlist: { select: { ownerOrganizationId: true, items: SONGS } },
      },
      orderBy: { date: "asc" },
      take: DATES_PER_PASS,
    });
    for (const date of dates) {
      const played = { teamId: date.event.teamId, organizationId: date.setlist?.ownerOrganizationId ?? null, date: date.date, typeId: date.event.typeId, typeName: date.event.type?.name ?? null, setlistId: date.setlistId, eventDateId: date.id };
      await this.prisma.client.$transaction([
        this.prisma.client.songPlay.createMany({ data: playsOf(date.setlist?.items ?? [], played) }),
        this.prisma.client.teamEventDate.update({ where: { id: date.id }, data: { playsRecordedAt: new Date() } }),
      ]);
    }
    return dates.length;
  }

  private async recordSets(): Promise<number> {
    const sets = await this.prisma.client.setlist.findMany({
      where: {
        playsRecordedAt: null,
        playImportId: null,
        eventDate: { lt: new Date(startOfTodayUtc()) },
        eventDates: { none: {} },
        songPlays: { none: {} },
        items: { some: SONGS.where },
        OR: [{ ownerTeamId: { not: null } }, { ownerOrganizationId: { not: null }, editorTeams: { some: {} } }],
      },
      select: { id: true, eventDate: true, ownerTeamId: true, ownerOrganizationId: true, editorTeams: { orderBy: { createdAt: "asc" }, take: 1, select: { teamId: true } }, items: SONGS },
      orderBy: { eventDate: "asc" },
      take: DATES_PER_PASS,
    });
    for (const set of sets) {
      const played = { teamId: set.ownerTeamId ?? set.editorTeams[0]!.teamId, organizationId: set.ownerOrganizationId, date: set.eventDate!, setlistId: set.id };
      await this.prisma.client.$transaction([
        this.prisma.client.songPlay.createMany({ data: playsOf(set.items, played) }),
        this.prisma.client.setlist.update({ where: { id: set.id }, data: { playsRecordedAt: new Date() } }),
      ]);
    }
    return sets.length;
  }
}

function playsOf(items: SongItem[], played: Omit<Prisma.SongPlayCreateManyInput, "title" | "source">): Prisma.SongPlayCreateManyInput[] {
  return items
    .flatMap((item) => (item.songVersion ? [{ song: item.songVersion, transposeSteps: item.transposeSteps }] : []))
    .map(({ song, transposeSteps }, index) => {
      const key = readSongDocument(song.documentJson).defaults.key;
      return {
        ...played,
        songVersionId: song.id,
        workId: song.workId,
        title: song.title,
        ccli: song.ccli,
        key: key ? (transposeKey(key, transposeSteps) ?? key) : null,
        position: index + 1,
        source: "SET" as const,
      };
    });
}
