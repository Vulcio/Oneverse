import type { AvailabilityAnswer } from "./index.js";

/**
 * The parts an event needs (issue #235, phase 7): an instrument or a role
 * members say they do (dashboard > Roles: INSTRUMENTS, an admin's custom
 * instrument's ID, TECH_ROLES), or a name the team gives ("Worship
 * leader"), each with how many.
 */
export interface EventPart {
  /** An instrument or role key, or a custom instrument's ID; null for a named part. */
  part?: string | null;
  /** One of the group's own positions (issue #241: "Greeter"), by its ID. */
  position?: string | null;
  /** A part's own name, when it isn't one of those; a position's, as it's shown. */
  name?: string | null;
  count: number;
  /** It must be filled (issue #528): a date whose line-up lacks it says so ("Missing: Host"). */
  required?: boolean | null;
  /**
   * The team its people come from (issues #528, #559): its members put
   * themselves on it while places are left. The event's own team or groups
   * of its organisation, by ID (older events may list several).
   */
  openTo?: string[] | null;
  /**
   * Whoever fills it leads the date's set (issue #559, GLOSSARY.md's "Set
   * leader"): with the team's admins, they edit it. Left out: a team's
   * leading place does (SET_LEADING_PARTS, issue #605).
   */
  leadsSet?: boolean | null;
}

/** Whether whoever fills a part leads the date's set (issues #559, #605): a team's leading place, or a part the event marked. */
export function leadsSet(part: EventPart): boolean {
  return part.leadsSet ?? (!!part.part && SET_LEADING_PARTS.includes(part.part));
}

/**
 * A team's leading places on an event's dates (issue #605): the key of
 * their line-up rows, shown as the team's name ("Louange"). Its people
 * lead the team that date - they ask for positions and, in a team whose
 * leaders edit the set, edit it.
 */
export const LEAD = "LEAD";

/**
 * What an event asks of one of its teams besides positions (issue #605):
 * how many lead it (0: nobody leads, a Welcome team), whether a team admin
 * confirms or names them, whether joining it waits to be confirmed (issue
 * #788: by a team admin or one of the date's leaders), how many people it needs at least and at most
 * (leaders and positions included; null: not said), whether the date is
 * missing it until it has them, and whether someone from outside may lead
 * (a guest speaker).
 */
export interface EventTeam {
  leaders: number;
  leadSupervised: boolean;
  joinSupervised: boolean;
  peopleMin: number | null;
  peopleMax: number | null;
  required: boolean;
  takesGuests: boolean;
}

/** A team added to an event with nothing else said (issue #605): one leader, one person. */
export const EVENT_TEAM_DEFAULTS: EventTeam = { leaders: 1, leadSupervised: false, joinSupervised: false, peopleMin: 1, peopleMax: null, required: false, takesGuests: false };

/** The most leaders a team has on an event, and the most people it needs. */
export const EVENT_LEADERS_MAX = 10;
export const EVENT_PEOPLE_MAX = 200;

/** One date's own numbers for a team (issue #605), against its event's; null or left out: the event's. */
export interface EventTeamOnDate {
  leaders?: number | null;
  peopleMin?: number | null;
  peopleMax?: number | null;
}

/** A team's numbers on one date (issue #605): the date's own where it changed them, else the event's. */
export function teamOnDate(team: EventTeam, date: EventTeamOnDate | null | undefined): EventTeam {
  return {
    ...team,
    leaders: date?.leaders ?? team.leaders,
    peopleMin: date?.peopleMin !== undefined && date?.peopleMin !== null ? date.peopleMin : team.peopleMin,
    peopleMax: date?.peopleMax !== undefined && date?.peopleMax !== null ? date.peopleMax : team.peopleMax,
  };
}

/** Why a team's numbers don't hold together (issue #605), worded for a 400; null when they do. */
export function eventTeamProblem(team: Pick<EventTeam, "leaders" | "peopleMin" | "peopleMax">): string | null {
  if (team.peopleMin !== null && team.peopleMax !== null && team.peopleMax < team.peopleMin) return "peopleMax must not be less than peopleMin";
  if (team.peopleMax !== null && team.peopleMax < team.leaders) return "peopleMax must not be less than leaders";
  return null;
}

/**
 * Whether leading waits for one of the team's admins (issues #605, #788):
 * said on its own, or because joining waits - its leaders confirm the
 * others, so they're confirmed first.
 */
export function leadingWaits(team: Pick<EventTeam, "leadSupervised"> & Partial<Pick<EventTeam, "joinSupervised">>): boolean {
  return team.leadSupervised || !!team.joinSupervised;
}

/**
 * A team's leading place on a date (issue #605), as a part: its leaders,
 * open to its members. None when it has no leaders.
 */
export function leadPart(team: Pick<EventTeam, "leaders" | "required">, teamId: string): EventPart | null {
  return team.leaders > 0 ? { part: LEAD, count: team.leaders, ...(team.required && { required: true }), openTo: [teamId] } : null;
}

/**
 * How many people a team has on a date (issue #605): those on its line-up,
 * not declining, and those who joined it (answered Available) - each once.
 * Someone without an account counts by name; someone who asked to join and
 * waits to be confirmed (issue #788) doesn't count, whatever place they asked for.
 */
export function peopleOn(answers: readonly { userId: string; answer: AvailabilityAnswer | null; waiting?: boolean }[], lineup: readonly { userId: string | null; guestName?: string | null; status: AssignmentStatus }[]): number {
  const on = new Set<string>();
  for (const place of lineup) if (place.status !== "DECLINED") on.add(place.userId ?? `guest:${place.guestName ?? ""}`);
  for (const answer of answers) if (answer.answer === "AVAILABLE") on.add(answer.userId);
  for (const answer of answers) if (answer.waiting) on.delete(answer.userId);
  return on.size;
}

/**
 * Who else is there on a date besides its line-up (issue #1079): those who
 * joined without a place on it, and those who can be there if needed. Not
 * someone who asked to join and waits to be confirmed (issue #788). With the
 * line-up, these are the people peopleOn() counts, and the backups.
 */
export function peopleWithoutPlace(answers: readonly { userId: string; answer: AvailabilityAnswer | null; waiting?: boolean }[], lineup: readonly { userId: string | null; status: AssignmentStatus }[]): { joined: string[]; ifNeeded: string[] } {
  const placed = new Set(lineup.filter((place) => place.status !== "DECLINED").map((place) => place.userId));
  const off = answers.filter((one) => !one.waiting && !placed.has(one.userId));
  const those = (answer: AvailabilityAnswer) => [...new Set(off.filter((one) => one.answer === answer).map((one) => one.userId))];
  return { joined: those("AVAILABLE"), ifNeeded: those("IF_NEEDED") };
}

/** Whether a team has all the people it takes on a date (issue #605): its max reached. Without a max, never. */
export function teamFull(team: Pick<EventTeam, "peopleMax">, on: number): boolean {
  return team.peopleMax !== null && on >= team.peopleMax;
}

/** How many more people a team needs on a date (issue #605): its min less those on (0 when it has them, or says none). */
export function peopleShort(team: Pick<EventTeam, "peopleMin">, on: number): number {
  return Math.max(0, (team.peopleMin ?? 0) - on);
}

/** The keys of a date's parts whose people lead its set (issue #559), in the order the event lists them. */
export function setLeadingKeys(parts: readonly EventPart[]): string[] {
  return parts.filter(leadsSet).map((part) => partKey(part));
}

/** The most teams a part is open to. */
export const OPEN_TO_LIMIT = 10;

/** How many places of a part are left: its count less those on it, not declining. */
export function placesLeft(part: EventPart, lineup: readonly { partKey: string; status: AssignmentStatus }[]): number {
  const key = partKey(part);
  return Math.max(0, part.count - lineup.filter((one) => one.partKey === key && one.status !== "DECLINED").length);
}

/**
 * The open places (issue #528) someone may take on a date, by key: parts
 * open to one of their teams, not given ones, with places left, that
 * they aren't on already.
 */
export function volunteerOptions(parts: readonly EventPart[], lineup: readonly { userId: string | null; partKey: string; status: AssignmentStatus }[], userId: string, teamIds: ReadonlySet<string>, member?: PartMember): string[] {
  return parts
    .filter((part) => part.openTo?.some((id) => teamIds.has(id)))
    // Issue #605: given what they play, only the places they cover - a team's leading place is anyone's in it.
    .filter((part) => !member || coversPart(member, part))
    .filter((part) => placesLeft(part, lineup) > 0 && !lineup.some((one) => one.partKey === partKey(part) && one.userId === userId && one.status !== "DECLINED"))
    .map((part) => partKey(part));
}

/** The required parts (issue #528) a line-up doesn't fill yet, by key. */
export function missingRequired(parts: readonly EventPart[], lineup: readonly { partKey: string; status: AssignmentStatus }[]): string[] {
  return parts.filter((part) => part.required && placesLeft(part, lineup) > 0).map((part) => partKey(part));
}

/** The most parts an event lists, and the most people one part needs. */
export const EVENT_PARTS_LIMIT = 30;
export const EVENT_PART_COUNT_MAX = 20;

/** Who someone is, for the parts: what they said they do. */
export interface PartMember {
  instruments: string[];
  techRoles: string[];
  /** The group's own positions they cover (issue #241). */
  positionIds?: string[];
}

/**
 * Whether a member covers a part: they listed its instrument or role, or
 * ticked the group's position. A named part, Host or Speaker (nobody lists
 * those, issue #559), anyone.
 */
export function coversPart(member: PartMember, part: EventPart): boolean {
  if (part.position) return (member.positionIds ?? []).includes(part.position);
  if (!part.part || isEventOnlyPart(part.part)) return true;
  return member.instruments.includes(part.part) || member.techRoles.includes(part.part);
}

/** A part's stable key: its instrument or role, "position:" and a position's ID, else "name:" and its name in lower case. */
export function partKey(part: EventPart): string {
  if (part.position) return `position:${part.position}`;
  return part.part ? part.part : `name:${(part.name ?? "").trim().toLowerCase()}`;
}

/**
 * The parts someone may say they'd like to play on a date (issues #520,
 * #605): the date's own positions (not its leading place), then what they
 * play that it doesn't ask for - their instruments, and the team's positions
 * they cover (`positions` gives those their names). Wishes are kept by
 * partKey(); one not asked for is an "extra" the date's leaders see.
 */
export function wishOptions(parts: readonly EventPart[], member: PartMember, positions: readonly { id: string; name: string }[] = []): EventPart[] {
  const asked = parts.filter((part) => !(part.part && isEventOnlyPart(part.part)));
  const taken = new Set(asked.map((part) => partKey(part)));
  const own: EventPart[] = [
    ...member.instruments.map((part) => ({ part, count: 1 })),
    ...(member.positionIds ?? []).map((id) => ({ position: id, name: positions.find((one) => one.id === id)?.name ?? null, count: 1 })),
  ];
  return [...asked, ...own.filter((part) => !taken.has(partKey(part)))];
}

/** The longest list of wishes kept with an answer. */
export const WISHES_LIMIT = 30;

/** Who takes charge of the music (issue #520): the role, and the part an event asks for. */
export const MUSIC_LEADER = "MUSIC_LEADER";
/**
 * Who hosts it ("Présidence", issue #520): picks its songs, passages and
 * announcements. Nobody lists it oneself; since issue #559 it comes from
 * a team the event names, like any position, and no role gives it.
 */
export const HOST = "HOST";
/**
 * Who speaks or preaches (issue #523). Like hosting, from a team the event
 * names (issue #559) - and, unlike hosting, a guest: one of the admin's
 * People or someone without an account (GUEST_PARTS).
 */
export const SPEAKER = "SPEAKER";

/** Parts only an event asks for (issues #520, #523, #605): never listed by oneself, never a date's ask - a team's leading place among them. */
export const EVENT_ONLY_PARTS: readonly string[] = [HOST, SPEAKER, LEAD];

/** Whether only an event asks for a part (EVENT_ONLY_PARTS): a team's leading place, and the old Host and Speaker. */
export function isEventOnlyPart(key: string): boolean {
  return EVENT_ONLY_PARTS.includes(key);
}

/** Event-only parts a guest can fill too (issue #523): someone from outside, by name or one of the admin's People. */
export const GUEST_PARTS: readonly string[] = [SPEAKER];

/**
 * Whether a part is for members only (brice, issue #520): hosting. Never
 * someone without an account or from outside the team and its organisation.
 */
export function isMembersOnlyPart(key: string): boolean {
  return isEventOnlyPart(key) && !GUEST_PARTS.includes(key);
}
/**
 * The roles events asked for before teams led them (issue #549): an event
 * still made that way shows them by name. Since issue #605 an event asks
 * teams, each with its leaders, and the teams' positions.
 */
export const EVENT_ROLES: readonly string[] = [HOST, SPEAKER, MUSIC_LEADER, "MEDIA_OPERATOR", "SOUND_ENGINEER", "LIGHTS", "TECHNICIAN"];

/** The most parts a date asks for besides its event's (issue #549). */
export const DATE_ASKS_LIMIT = 20;

/**
 * A date's parts (issue #549): its event's, then what the date asks for
 * besides - the instruments its music lead asked for - unless the event
 * lists that part already.
 */
export function withAsks(parts: readonly EventPart[], asks: readonly EventPart[] | null | undefined): EventPart[] {
  if (!asks?.length) return [...parts];
  const taken = new Set(parts.map((part) => partKey(part)));
  return [...parts, ...asks.filter((part) => !taken.has(partKey(part)))];
}

/** The parts whose people lead a date's set when the event doesn't say (issues #520, #605): the team's leading place. */
export const SET_LEADING_PARTS: readonly string[] = [LEAD];

/**
 * Whoever's on a date's line-up on a part that leads its set (issues #520,
 * #559), not declining: they edit the date's set. In the order of `keys`
 * (setLeadingKeys() of the date's parts; left out, Host then Music leader).
 */
export function setLeaders(lineup: readonly { userId: string | null; partKey: string; status: AssignmentStatus }[], keys: readonly string[] = SET_LEADING_PARTS): { userId: string; partKey: string }[] {
  const leading = lineup.filter((one) => keys.includes(one.partKey) && one.status !== "DECLINED" && one.userId);
  return leading.map((one) => ({ userId: one.userId!, partKey: one.partKey })).sort((a, b) => keys.indexOf(a.partKey) - keys.indexOf(b.partKey));
}

/**
 * One team's date that a set was made for (issue #578): a team's own event
 * has one; an organisation's event one per group it needs, all pointing at
 * the same set. `editsSet` is the event's choice for the team, `dateEditsSet`
 * this date's exception (null or left out: the event's).
 */
export interface SetDateTeam {
  teamId: string;
  editsSet: boolean;
  dateEditsSet?: boolean | null;
  /** That team's line-up for the date; `partKey` left out counts as a leading place. */
  lineup: readonly { userId: string | null; status: AssignmentStatus; partKey?: string; /** Offered by themselves, and not confirmed yet (issue #788): they don't lead until it is. */ waiting?: boolean }[];
  /** The parts whose people lead the set (setLeadingKeys()); left out, the team's leading place (issue #605). */
  leadingKeys?: readonly string[];
}

/** Whether a team edits a date's set (issue #578): this date's exception, else its event's choice. */
export function teamEditsSet(team: Pick<SetDateTeam, "editsSet" | "dateEditsSet">): boolean {
  return team.dateEditsSet ?? team.editsSet;
}

/** Whoever leads a team on a date (issue #605): on one of its leading parts, not declining, nor waiting to be confirmed. */
function leadingPlaces(team: SetDateTeam) {
  const keys = team.leadingKeys ?? SET_LEADING_PARTS;
  return team.lineup.filter((place) => place.status !== "DECLINED" && !place.waiting && !!place.userId && (place.partKey === undefined || keys.includes(place.partKey)));
}

/**
 * What someone may do with a date's set (issues #578, #605): every team it's
 * made for views it - their members, and whoever is on one of their
 * line-ups; in a team that edits it, its admins and its leaders that date
 * (not declining) edit it. Someone who views it and was granted their ask to
 * edit edits it too. Null: none of its teams'.
 */
export function setRight(viewer: { userId: string; teamRoles: Readonly<Record<string, "ADMIN" | "MEMBER">>; granted?: boolean }, teams: readonly SetDateTeam[]): "edit" | "view" | null {
  let right: "edit" | "view" | null = null;
  for (const team of teams) {
    const role = viewer.teamRoles[team.teamId];
    const onLineup = team.lineup.some((place) => place.userId === viewer.userId && place.status !== "DECLINED");
    const leads = leadingPlaces(team).some((place) => place.userId === viewer.userId);
    if (teamEditsSet(team) && (role === "ADMIN" || leads)) return "edit";
    if (role || onLineup) right = "view";
  }
  return right === "view" && viewer.granted ? "edit" : right;
}

/**
 * Who edits a date's set through its teams (issues #578, #605), to tell when
 * someone asks to edit it: the admins of the teams that edit it (`admins`,
 * by team) and their leaders that date. Once each.
 */
export function setEditors(teams: readonly SetDateTeam[], admins: Readonly<Record<string, readonly string[]>>): string[] {
  const editors = teams.filter(teamEditsSet).flatMap((team) => [...(admins[team.teamId] ?? []), ...leadingPlaces(team).map((place) => place.userId!)]);
  return [...new Set(editors)];
}

/** Someone scheduled on a part for a date (issue #235, phase 7): asked, then accepted or declined. */
export const ASSIGNMENT_STATUSES = ["PENDING", "ACCEPTED", "DECLINED"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/**
 * Who signed up for a date: the people on its line-up - asked or accepted -
 * and those who joined it (answered Available), whether or not they have a
 * place on it; not someone who declined the only places they were given, nor
 * someone who asked to join and waits to be confirmed (issue #788).
 */
export function signedUpPeople(answers: { userId: string; answer: AvailabilityAnswer | null; waiting?: boolean }[], lineup: { userId: string; status: AssignmentStatus }[]): string[] {
  const scheduled = lineup.filter((one) => one.status !== "DECLINED").map((one) => one.userId);
  const declined = new Set(lineup.filter((one) => one.status === "DECLINED").map((one) => one.userId));
  const joined = answers.filter((one) => one.answer === "AVAILABLE" && !declined.has(one.userId)).map((one) => one.userId);
  const waiting = new Set(answers.filter((one) => one.waiting).map((one) => one.userId));
  return [...new Set([...scheduled, ...joined])].filter((userId) => !waiting.has(userId));
}

/**
 * Who's offered someone's place when they ask for a replacement (issue
 * #235, phase 7): the members who cover its part, not the one asking, not
 * already on that part, and not unavailable that date (or away).
 */
export function swapCandidates(
  part: EventPart,
  members: (PartMember & { userId: string; answer: AvailabilityAnswer | null })[],
  lineup: { userId: string; partKey: string; status: AssignmentStatus }[],
  requesterId: string,
): string[] {
  const key = partKey(part);
  const onIt = new Set(lineup.filter((one) => one.partKey === key && one.status !== "DECLINED").map((one) => one.userId));
  return members.filter((member) => member.userId !== requesterId && !onIt.has(member.userId) && member.answer !== "UNAVAILABLE" && coversPart(member, part)).map((member) => member.userId);
}

/**
 * When a replacement asked for goes to everyone who could take it (issue
 * #240): until then only those who answered If needed are asked - for a
 * day, or two hours when the date is less than two days away.
 */
export function swapWidensAt(requestedAt: string | Date, startsAt: string): string {
  const hour = 3_600_000;
  const asked = new Date(requestedAt).getTime();
  const soon = new Date(startsAt).getTime() - asked < 48 * hour;
  return new Date(asked + (soon ? 2 : 24) * hour).toISOString();
}

/** One part on a date: who covers it, by answer, and how many short of what it needs. */
export interface PartCoverage {
  key: string;
  part: string | null;
  /** One of the group's positions (issue #241). */
  position: string | null;
  name: string | null;
  count: number;
  /** Members covering it who answered Available, If needed. */
  available: number;
  ifNeeded: number;
  /** How many are scheduled on it (asked or accepted). */
  scheduled: number;
  /** How many more it needs: than scheduled once the date has a line-up, else than available (0: covered). */
  missing: number;
}

/**
 * How a date's parts are covered by the members' answers (their own, or
 * Not available when away): each part, how many who cover it are
 * available or if needed, and how many it's short. A member counts for
 * each part they cover. Once the date has a line-up (`lineup`: who's
 * scheduled on which part), a part is short of what's scheduled on it.
 */
export function partCoverage(parts: EventPart[], members: (PartMember & { answer: AvailabilityAnswer | null })[], lineup: { partKey: string; status: AssignmentStatus }[] = []): PartCoverage[] {
  const live = lineup.filter((one) => one.status !== "DECLINED");
  return parts.map((part) => {
    const key = partKey(part);
    const covering = members.filter((member) => coversPart(member, part));
    const available = covering.filter((member) => member.answer === "AVAILABLE").length;
    const ifNeeded = covering.filter((member) => member.answer === "IF_NEEDED").length;
    const scheduled = live.filter((one) => one.partKey === key).length;
    const filled = live.length > 0 ? scheduled : available;
    return { key, part: part.part ?? null, position: part.position ?? null, name: part.part ? null : (part.name ?? null), count: part.count, available, ifNeeded, scheduled, missing: Math.max(0, part.count - filled) };
  });
}

/**
 * A kind of event a team holds (issue #523): its name, usual timing, the
 * parts it needs and whether its dates get a set. A new event picked from
 * it starts as a copy.
 */
export interface EventTypeTemplate {
  /** Its name's key under teamCalendar.typeSuggestion, for a suggestion; the name itself once saved. */
  key: string;
  startTime: string | null;
  durationMinutes: number | null;
  parts: EventPart[];
  /** The teams it needs (issue #605), with their leaders and people: a team's own type has one, the team using it (OWN_TEAM). */
  teams: EventTypeTeam[];
  withSet: boolean;
}

/** A team an event type needs (issue #605): which (OWN_TEAM for the team using a team's own type), and what of it. */
export interface EventTypeTeam extends EventTeam {
  teamId: string;
  /** The teams of the event one person can't serve in as well that day (issue #949); left out: none. */
  clashesWith?: string[];
}

/** Whether two teams of an event clash (issue #949): one person can't serve in both the same day. Said by either, it holds for both. */
export function teamsClash(a: { teamId: string; clashesWith?: readonly string[] }, b: { teamId: string; clashesWith?: readonly string[] }): boolean {
  return a.teamId !== b.teamId && (!!a.clashesWith?.includes(b.teamId) || !!b.clashesWith?.includes(a.teamId));
}

/** An event's teams with two of them clashing, or no longer (issue #949): said on both sides. */
export function withTeamsClash<T extends { teamId: string; clashesWith?: readonly string[] }>(teams: readonly T[], a: string, b: string, clash: boolean): T[] {
  return teams.map((team) => {
    const other = team.teamId === a ? b : team.teamId === b ? a : null;
    if (!other) return team;
    const rest = (team.clashesWith ?? []).filter((id) => id !== other);
    return { ...team, clashesWith: clash ? [...rest, other] : rest };
  });
}

/** The most types a team keeps. */
export const EVENT_TYPES_LIMIT = 30;

/**
 * In openTo (issue #528), for a suggestion or an organisation's event type:
 * the group the event is made in, swapped for its ID by partsForTeam().
 */
export const OWN_TEAM = "own";

/** What an organisation's event asks one of its teams for (issues #241, #605): that team's parts, and its leaders and people. */
export interface TeamNeed extends Partial<EventTeam> {
  teamId: string;
  parts: EventPart[];
  /** The other teams one person can't serve in as well that day (issue #949). */
  clashesWith?: string[];
}

/**
 * An organisation's event from one of its event types (issues #559, #605):
 * each team the type needs, with its leaders and people, and each position
 * going to the team it comes from (its first openTo), in the type's order.
 * A position from no team, or from the group using the type (OWN_TEAM), has
 * no team to go to and is left out: the admins add it to a team.
 */
export function needsFromParts(parts: readonly EventPart[], teams: readonly EventTypeTeam[] = []): TeamNeed[] {
  const needs: TeamNeed[] = teams.filter((team) => team.teamId !== OWN_TEAM).map(({ teamId, ...team }) => ({ teamId, ...team, parts: [] }));
  for (const part of parts) {
    const teamId = part.openTo?.[0];
    if (!teamId || teamId === OWN_TEAM) continue;
    const need = needs.find((one) => one.teamId === teamId);
    if (need) need.parts.push(part);
    else needs.push({ teamId, parts: [part] });
  }
  return needs;
}

/**
 * An event type's positions from what an organisation's event needs (issue
 * #559, needsFromParts() the other way): each part, from the team asked for
 * it unless it already says which. A team asked for nothing gives none.
 */
export function partsFromNeeds(needs: readonly { teamId: string; parts?: readonly EventPart[] }[]): EventPart[] {
  return needs.flatMap((need) => (need.parts ?? []).map((part) => (part.openTo?.length ? { ...part } : { ...part, openTo: [need.teamId] })));
}

/** An event type's teams from what an organisation's event needs (issue #605): each team, with its leaders and people. */
export function teamsFromNeeds(needs: readonly (Partial<EventTeam> & { teamId: string; clashesWith?: string[] })[]): EventTypeTeam[] {
  return needs.map((need) => ({
    teamId: need.teamId,
    leaders: need.leaders ?? EVENT_TEAM_DEFAULTS.leaders,
    leadSupervised: need.leadSupervised ?? false,
    joinSupervised: need.joinSupervised ?? false,
    peopleMin: need.peopleMin === undefined ? EVENT_TEAM_DEFAULTS.peopleMin : need.peopleMin,
    peopleMax: need.peopleMax ?? null,
    required: need.required ?? false,
    takesGuests: need.takesGuests ?? false,
    ...(need.clashesWith?.length ? { clashesWith: need.clashesWith } : {}),
  }));
}

/**
 * Types a team with none is offered (issues #523, #605): a service its
 * team leads and is needed at, a worship night it leads, a meeting with no
 * set and nobody leading.
 */
export const EVENT_TYPE_SUGGESTIONS: readonly EventTypeTemplate[] = [
  { key: "service", startTime: "10:00", durationMinutes: 120, parts: [], teams: [{ teamId: OWN_TEAM, ...EVENT_TEAM_DEFAULTS, required: true }], withSet: true },
  { key: "worshipNight", startTime: "19:30", durationMinutes: 120, parts: [], teams: [{ teamId: OWN_TEAM, ...EVENT_TEAM_DEFAULTS }], withSet: true },
  { key: "meeting", startTime: "19:00", durationMinutes: 60, parts: [], teams: [{ teamId: OWN_TEAM, ...EVENT_TEAM_DEFAULTS, leaders: 0, peopleMin: null }], withSet: false },
];

/** Parts for a team (issue #528): places open to "the group the event is in" (OWN_TEAM) open to that team. */
export function partsForTeam(parts: readonly EventPart[], teamId: string): EventPart[] {
  return parts.map((part) => (part.openTo ? { ...part, openTo: [...new Set(part.openTo.map((id) => (id === OWN_TEAM ? teamId : id)))] } : part));
}
