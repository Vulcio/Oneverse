import { SET_RECORDING_DAYS } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { StorageService } from "../storage/storage.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a set's file needs to know when it goes: its set's dates and its team's choice. */
export const SET_FOR_KEEPING = {
  eventDate: true,
  ownerTeam: { select: { setRecordingDays: true } },
  eventDates: { select: { date: true }, where: { cancelled: false }, orderBy: { date: "desc" as const }, take: 1 },
} as const;

export interface SetForKeeping {
  eventDate: Date | null;
  ownerTeam: { setRecordingDays: number } | null;
  eventDates: { date: Date }[];
}

/**
 * The day a set's recording is deleted (issue #728): its team's number of
 * days - SET_RECORDING_DAYS for a personal set - after the set's last date,
 * or after the recording was made when that's later or the set has no date.
 * The set itself is kept.
 */
export function setRecordingDeletedOn(set: SetForKeeping, createdAt: Date): Date {
  const dates = [set.eventDate, set.eventDates[0]?.date, createdAt].filter((date): date is Date => !!date);
  const from = Math.max(...dates.map((date) => date.getTime()));
  const days = set.ownerTeam?.setRecordingDays ?? SET_RECORDING_DAYS;
  // A calendar day: deleted once that day has begun (UTC).
  const day = new Date(from + days * DAY_MS);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
}

/**
 * Deletes the recordings for sets whose time is up (issue #728), with their
 * stored objects when nothing else uses them; a file whose set was deleted
 * is its uploader's own again. The Worker's daily job; returns how many went.
 */
export async function forgetDueSetRecordings(prisma: PrismaService, storage: StorageService, now = new Date()): Promise<number> {
  await prisma.client.attachment.updateMany({ where: { visibility: "SET", multitrackSetlistId: null }, data: { visibility: "PRIVATE" } });
  const files = await prisma.client.attachment.findMany({
    where: { visibility: "SET", multitrackSetlistId: { not: null } },
    select: { id: true, createdAt: true, storageKey: true, storedInOrganizationId: true, originalStorageKey: true, multitrackSetlist: { select: SET_FOR_KEEPING } },
  });
  const due = files.filter((file) => file.multitrackSetlist && setRecordingDeletedOn(file.multitrackSetlist, file.createdAt).getTime() <= now.getTime());
  if (due.length === 0) return 0;
  await prisma.client.attachment.deleteMany({ where: { id: { in: due.map((file) => file.id) } } });
  await storage.deleteUnreferencedFiles(due);
  return due.length;
}
