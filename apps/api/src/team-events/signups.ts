import { LEAD, signedUpPeople } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";
import { dateText, day } from "./team-events.service.js";

type Client = PrismaService["client"];

/** An event date's key in the maps below. */
export const signupKey = (eventId: string, date: string) => `${eventId}|${date}`;

/** A place someone offered to take, waiting to be confirmed (issues #559, #605, #788). */
export const offerWaits = (place: { userId: string | null; assignedByUserId: string | null; status: string }) => place.status === "PENDING" && !!place.userId && place.assignedByUserId === place.userId;

/**
 * Whoever leads a team on a date (issue #605): on its leading place, not
 * declining, nor only having asked to (issue #788) - until an admin
 * confirms, they have none of a leader's rights.
 */
export async function leadersOn(prisma: Client, eventId: string, date: string): Promise<string[]> {
  const places = await prisma.teamEventAssignment.findMany({ where: { eventId, date: day(date), partKey: LEAD, userId: { not: null }, status: { not: "DECLINED" } }, select: { userId: true, assignedByUserId: true, status: true } });
  return places.filter((place) => !offerWaits(place)).map((place) => place.userId!);
}

/**
 * Who signed up for each of these event dates (issue #235): the people on
 * its line-up and those who joined it, answering Available (signedUpPeople
 * in @oneverse/core), not those still waiting to be confirmed (issue #788).
 * Joining after declining a place counts: the last word. The one rule for the sidebar, the
 * calendar link, the reminders and the notifications.
 */
export async function signedUpFor(prisma: Client, dates: { eventId: string; date: string }[]): Promise<Map<string, string[]>> {
  const unique = [...new Map(dates.map((one) => [signupKey(one.eventId, one.date), one])).values()];
  const out = new Map<string, string[]>();
  if (unique.length === 0) return out;
  const where = { OR: unique.map((one) => ({ eventId: one.eventId, date: day(one.date) })) };
  const [answers, lineup] = await Promise.all([
    prisma.teamEventAnswer.findMany({ where, select: { eventId: true, date: true, userId: true, answer: true, waiting: true, updatedAt: true } }),
    // Guests without an account (no userId) fill a part, but aren't anyone to tell.
    prisma.teamEventAssignment.findMany({ where: { ...where, userId: { not: null } }, select: { eventId: true, date: true, userId: true, status: true, respondedAt: true } }),
  ]);
  for (const one of unique) {
    const key = signupKey(one.eventId, one.date);
    const matches = <T extends { eventId: string; date: Date }>(row: T) => row.eventId === one.eventId && dateText(row.date) === one.date;
    const answered = answers.filter(matches);
    const joinedSince = (place: (typeof lineup)[number]) => answered.some((row) => row.userId === place.userId && row.answer === "AVAILABLE" && !!place.respondedAt && row.updatedAt > place.respondedAt);
    const places = lineup.filter((row) => matches(row) && !(row.status === "DECLINED" && joinedSince(row)));
    out.set(key, signedUpPeople(answered, places.map((row) => ({ ...row, userId: row.userId! }))));
  }
  return out;
}
