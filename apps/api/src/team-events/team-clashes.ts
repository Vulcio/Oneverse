import { ConflictException } from "@nestjs/common";
import { teamsClash } from "@oneverse/core";
import type { AccessPolicyService } from "../access/access-policy.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { signedUpFor, signupKey } from "./signups.js";
import { day } from "./team-events.service.js";

type Client = PrismaService["client"];

/** A team someone is on that day, which clashes with the one asked about (issue #949). */
export type TeamClash = { teamId: string; teamName: string };

/** Who's on a clashing team, by event date and person. */
export type TeamClashes = (eventId: string, date: string, userId: string | null) => TeamClash | undefined;

/**
 * The teams of an organisation's event that clash (issue #949): one person
 * can't serve in both the same day. For each of these event dates, who's on
 * a clashing team of the same event that day - signed up (signedUpFor), or
 * asked to join and waiting: asking for both would be deciding later.
 * `userIds`: only these people.
 */
export async function teamClashesOn(prisma: Client, dates: readonly { eventId: string; date: string }[], userIds?: readonly string[]): Promise<TeamClashes> {
  const none: TeamClashes = () => undefined;
  if (dates.length === 0) return none;
  const events = await prisma.teamEvent.findMany({ where: { id: { in: [...new Set(dates.map((one) => one.eventId))] }, organizationEventId: { not: null } }, select: { id: true, organizationEventId: true } });
  if (events.length === 0) return none;
  const parts = await prisma.teamEvent.findMany({ where: { organizationEventId: { in: [...new Set(events.map((event) => event.organizationEventId!))] } }, select: { id: true, teamId: true, organizationEventId: true, clashesWith: true, team: { select: { name: true } } }, orderBy: { team: { name: "asc" } } });
  const clashing = new Map(
    events.map((event) => {
      const own = parts.find((part) => part.id === event.id)!;
      return [event.id, parts.filter((part) => part.organizationEventId === own.organizationEventId && teamsClash(own, part))];
    }),
  );
  // Every group's part falls on the same dates: moved and cancelled together.
  const others = dates.flatMap((one) => (clashing.get(one.eventId) ?? []).map((part) => ({ eventId: part.id, date: one.date })));
  if (others.length === 0) return none;
  const [signedUp, waiting] = await Promise.all([
    signedUpFor(prisma, others),
    prisma.teamEventAnswer.findMany({ where: { waiting: true, OR: others.map((one) => ({ eventId: one.eventId, date: day(one.date) })), ...(userIds && { userId: { in: [...userIds] } }) }, select: { eventId: true, date: true, userId: true } }),
  ]);
  for (const row of waiting) {
    const key = signupKey(row.eventId, row.date.toISOString().slice(0, 10));
    signedUp.set(key, [...(signedUp.get(key) ?? []), row.userId]);
  }
  return (eventId, date, userId) => {
    if (!userId) return undefined;
    const part = clashing.get(eventId)?.find((one) => signedUp.get(signupKey(one.id, date))?.includes(userId));
    return part && { teamId: part.teamId, teamName: part.team.name };
  };
}

/** How a viewer reads a clashing team: its name, or "" for a hidden one (issue #664) they don't see. */
export async function clashNames(access: AccessPolicyService, viewerId: string, teamIds: readonly string[]): Promise<(clash: TeamClash) => string> {
  const hidden = await access.hiddenAmong({ id: viewerId, isGlobalAdmin: false }, [...new Set(teamIds)]);
  return (clash) => (hidden.has(clash.teamId) ? "" : clash.teamName);
}

/**
 * Refused when someone would come onto a date while on a team that clashes
 * with it that day (issue #949); not someone already on it, whom an admin put
 * there anyway. `by`: the admin putting them there, who may do it `anyway`;
 * left out, they do it themselves.
 */
export async function refuseTeamsClash(prisma: Client, access: AccessPolicyService, event: { id: string; team: { name: string } }, date: string, userId: string, by?: string): Promise<void> {
  const clash = (await teamClashesOn(prisma, [{ eventId: event.id, date }], [userId]))(event.id, date, userId);
  if (!clash) return;
  const on = await signedUpFor(prisma, [{ eventId: event.id, date }]);
  if (on.get(signupKey(event.id, date))?.includes(userId)) return;
  const team = by && by !== userId ? (await clashNames(access, by, [clash.teamId]))(clash) : clash.teamName;
  const message = by && by !== userId ? `They're on ${team || "another team"} that day, which clashes with ${event.team.name}` : `You're on ${team} that day, which clashes with ${event.team.name}`;
  throw new ConflictException({ statusCode: 409, error: "Conflict", code: "TEAMS_CLASH", message: [message], team });
}
