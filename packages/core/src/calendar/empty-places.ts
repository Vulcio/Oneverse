import { addDays, daysBetween, localDate, localTime, weekdayOf, zonedInstant, type AvailabilityAnswer } from "./index.js";
import { coversPart, isEventOnlyPart, LEAD, partKey, peopleOn, peopleShort, placesLeft, type AssignmentStatus, type EventPart, type EventTeam, type PartMember } from "./parts.js";

/** How many weeks before a date a team starts asking about its empty places (issue #950). */
export const ASK_AHEAD_WEEKS = { min: 1, max: 12, default: 3 } as const;
/** From this many days before a date, everyone who could take an empty place is asked, no longer one person at a time. */
export const ASK_EVERYONE_DAYS = 5;
/** How long one person has a place to themselves before the next is asked. */
export const ASK_TURN_HOURS = 48;
/** The key of an empty place that's no position's: the team is short of people. */
export const PEOPLE_PLACE = "PEOPLE";

/** An empty place of a date: a position's key (or PEOPLE_PLACE), and how many are missing. */
export interface EmptyPlace {
  key: string;
  count: number;
}

/**
 * A date's empty places (issue #950): its positions with places left, and the
 * people its team still needs besides. Someone who joined without being put on a
 * position fills the one they'd like, or, having said none, the first they
 * cover - never the leading place, a Host's or a Speaker's, which someone is put on.
 */
export function emptyPlaces(
  parts: readonly EventPart[],
  team: Pick<EventTeam, "peopleMin"> | null,
  joined: readonly (PartMember & { userId: string; wishes: readonly string[] })[],
  lineup: readonly { userId: string | null; guestName?: string | null; partKey: string; status: AssignmentStatus }[],
): EmptyPlace[] {
  const left = new Map(parts.map((part) => [partKey(part), placesLeft(part, lineup)]));
  const placed = new Set(lineup.filter((one) => one.status !== "DECLINED").map((one) => one.userId));
  const unplaced = joined.filter((one) => !placed.has(one.userId));
  const positions = parts.filter((part) => !part.part || !isEventOnlyPart(part.part));
  // Those who said what they'd like first: the others fit around them.
  for (const one of [...unplaced.filter((person) => person.wishes.length > 0), ...unplaced.filter((person) => person.wishes.length === 0)]) {
    const part = positions.find((position) => left.get(partKey(position))! > 0 && (one.wishes.length > 0 ? one.wishes.includes(partKey(position)) : coversPart(one, position)));
    if (part) left.set(partKey(part), left.get(partKey(part))! - 1);
  }
  const empty = parts.map((part) => ({ key: partKey(part), count: left.get(partKey(part))! })).filter((place) => place.count > 0);
  // The people it's short of, those its empty positions will bring apart.
  const short = team ? peopleShort(team, peopleOn(joined.map((one) => ({ userId: one.userId, answer: "AVAILABLE" as const })), lineup)) : 0;
  const more = short - empty.reduce((sum, place) => sum + place.count, 0);
  return more > 0 ? [...empty, { key: PEOPLE_PLACE, count: more }] : empty;
}

/** Someone who could be asked to take a place: what they cover, their answer that date, and how often they serve around then. */
export interface PlaceCandidate extends PartMember {
  userId: string;
  /** Their own answer, UNAVAILABLE when away. */
  answer: AvailabilityAnswer | null;
  /** How many dates they serve on around then: those who serve least are asked first. */
  serving: number;
}

/**
 * Who's asked to take an empty place, in turn (issue #950): those who cover
 * it, not already on it, nor unavailable or away, nor having declined it -
 * first those who joined, then those who answered If needed, then the
 * others; among them, those who serve least. `part` null: a place for anyone
 * not on the date yet.
 */
export function placeAskOrder(part: EventPart | null, members: readonly PlaceCandidate[], lineup: readonly { userId: string | null; partKey: string; status: AssignmentStatus }[]): string[] {
  const key = part ? partKey(part) : null;
  const passed = new Set(lineup.filter((one) => (key ? one.partKey === key : one.status !== "DECLINED")).map((one) => one.userId));
  const rank = (answer: AvailabilityAnswer | null) => (answer === "AVAILABLE" ? 0 : answer === "IF_NEEDED" ? 1 : 2);
  return members
    .filter((member) => !passed.has(member.userId) && member.answer !== "UNAVAILABLE" && (part ? coversPart(member, part) : member.answer !== "AVAILABLE"))
    .sort((a, b) => rank(a.answer) - rank(b.answer) || a.serving - b.serving || (a.userId < b.userId ? -1 : 1))
    .map((member) => member.userId);
}

/** Whether people are asked to take a part when it's empty: not a Host's or a Speaker's, whom the team picks. */
export function isAskedPart(part: EventPart): boolean {
  return !part.part || part.part === LEAD || !isEventOnlyPart(part.part);
}

/** How a date's empty places are asked about on `today`: not yet (or no longer), one person at a time, or everyone who could. */
export function placeAsking(date: string, today: string, weeks: number): "NOT_YET" | "ONE" | "EVERYONE" {
  const days = daysBetween(today, date);
  if (days < 0 || days > weeks * 7) return "NOT_YET";
  return days <= ASK_EVERYONE_DAYS ? "EVERYONE" : "ONE";
}

/** Whether it's a time to ask people for something, where the event is: from 9:00 to 20:00. */
export function isAskingTime(timeZone: string, now: string | Date): boolean {
  const time = localTime(now, timeZone);
  return time >= "09:00" && time < "20:00";
}

/**
 * Whether a team's admins are due their list of empty places (issue #950):
 * once it's turned on, then every Monday from 9:00. A Monday missed is made
 * up for on the next run.
 */
export function emptyPlacesListDue(lastSentAt: string | Date | null, timeZone: string, now: string | Date): boolean {
  if (!isAskingTime(timeZone, now)) return false;
  if (!lastSentAt) return true;
  const today = localDate(now, timeZone);
  const monday = zonedInstant(addDays(today, -((weekdayOf(today) + 6) % 7)), "09:00", timeZone);
  return new Date(lastSentAt).getTime() < new Date(monday).getTime();
}
