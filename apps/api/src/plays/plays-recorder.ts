import { Injectable } from "@nestjs/common";
import { readSongDocument, transposeKey } from "@oneverse/core";
import { PrismaService } from "../prisma/prisma.service.js";

/** How many past dates one pass of the record writes, so a first run over years of dates goes in steps. */
const DATES_PER_PASS = 200;
const startOfTodayUtc = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
};

/**
 * The play record of the teams' own dates (issue #1028): each past event date
 * with a set goes in once, the first time it's over (the Worker, every few
 * hours); an organisation's event's shared set counts for each group whose
 * date it is.
 */
@Injectable()
export class PlaysRecorder {
  constructor(private readonly prisma: PrismaService) {}

  /** Writes the plays of past event dates not recorded yet; how many dates it did. Runs until none are left. */
  async recordPastDates(): Promise<number> {
    let done = 0;
    for (;;) {
      const count = await this.recordSome();
      done += count;
      if (count < DATES_PER_PASS) return done;
    }
  }

  private async recordSome(): Promise<number> {
    const dates = await this.prisma.client.teamEventDate.findMany({
      where: { playsRecordedAt: null, cancelled: false, replaced: false, setlistId: { not: null }, date: { lt: new Date(startOfTodayUtc()) }, event: { rehearsalForId: null } },
      select: {
        id: true,
        date: true,
        setlistId: true,
        event: { select: { teamId: true, typeId: true, type: { select: { name: true } } } },
        setlist: {
          select: {
            items: {
              where: { kind: "SONG", songVersionId: { not: null } },
              orderBy: { position: "asc" },
              select: { transposeSteps: true, songVersion: { select: { id: true, workId: true, title: true, ccli: true, documentJson: true } } },
            },
          },
        },
      },
      orderBy: { date: "asc" },
      take: DATES_PER_PASS,
    });
    for (const date of dates) {
      const items = date.setlist?.items.filter((item) => item.songVersion) ?? [];
      await this.prisma.client.$transaction([
        this.prisma.client.songPlay.createMany({
          data: items.map((item, index) => {
            const song = item.songVersion!;
            const key = readSongDocument(song.documentJson).defaults.key;
            return {
              teamId: date.event.teamId,
              date: date.date,
              songVersionId: song.id,
              workId: song.workId,
              title: song.title,
              ccli: song.ccli,
              typeId: date.event.typeId,
              typeName: date.event.type?.name ?? null,
              key: key ? (transposeKey(key, item.transposeSteps) ?? key) : null,
              position: index + 1,
              source: "SET" as const,
              setlistId: date.setlistId,
              eventDateId: date.id,
            };
          }),
        }),
        this.prisma.client.teamEventDate.update({ where: { id: date.id }, data: { playsRecordedAt: new Date() } }),
      ]);
    }
    return dates.length;
  }
}
