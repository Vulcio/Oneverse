import { addDays, eventDates, localDate } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { changesOf, dateText, day, timingOf, withDates, type EventRow } from "../team-events/team-events.service.js";

/** An approved request (issue #623) opens a screen this long before its date starts, as a screen on wheels goes to its event (#566). */
export const REQUEST_LEAD_MINUTES = 60;

/**
 * When an approved request lets its team use the screen (issue #623): from
 * REQUEST_LEAD_MINUTES before the date starts until it ends; null when the
 * event isn't on that date, or it's cancelled.
 */
export function requestWindow(event: EventRow, date: string): { from: Date; until: Date } | null {
  const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
  if (!shown || shown.cancelled) return null;
  return { from: new Date(new Date(shown.startsAt).getTime() - REQUEST_LEAD_MINUTES * 60_000), until: new Date(shown.endsAt) };
}

/**
 * The organisation screens a user's teams may use now by an approved
 * request (issue #623): the date's window covers `now`.
 */
export async function grantedScreens(db: Prisma.TransactionClient, teamIds: readonly string[], now = new Date()): Promise<Set<string>> {
  if (teamIds.length === 0) return new Set();
  // A date's window lies within a day of it, whatever its time zone; a date over several days ends at most a week on.
  const today = localDate(now, "UTC");
  const rows = await db.screenRequest.findMany({
    where: { status: "APPROVED", teamId: { in: [...teamIds] }, date: { gte: day(addDays(today, -8)), lte: day(addDays(today, 1)) } },
    select: { screenId: true, date: true, event: { include: withDates } },
  });
  const at = now.getTime();
  return new Set(
    rows.flatMap((row) => {
      const window = requestWindow(row.event, dateText(row.date));
      return window && window.from.getTime() <= at && at < window.until.getTime() ? [row.screenId] : [];
    }),
  );
}

/** Whose an organisation's screen is to use (issue #623): its allowed teams, and its approving team. */
export interface ScreenTeams {
  approvingTeamId?: string | null;
  allowedTeams?: { id: string }[];
}

/** Whether a team is allowed on a screen without asking (issue #623). */
export const teamAllowed = (screen: ScreenTeams, teamId: string) => screen.approvingTeamId === teamId || !!screen.allowedTeams?.some((team) => team.id === teamId);
