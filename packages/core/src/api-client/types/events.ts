import type { AssignmentStatus, AvailabilityAnswer, EventDate, EventPart, EventRepeat, EventTeam, EventTypeTeam, PartCoverage } from "../../calendar/index.js";
import type { EntityColor } from "../../constants/index.js";
import type { UsualSegment } from "../../requests/sets.js";
import type { DeckDocument, DeckFileView, DeckLeftOut } from "../../slides/index.js";
import type { EventPicture } from "../../slides/calendar.js";
import type { EventResourceUse, EventRoom } from "./places.js";
import type { SeriesTag } from "./series.js";
import type { TeamRole } from "./teams.js";
import { ApiError } from "../error.js";

/** A team's event (issue #235). */
export interface TeamEvent {
  id: string;
  teamId: string;
  title: string;
  /** Its first date, YYYY-MM-DD. */
  date: string;
  startTime: string;
  durationMinutes: number;
  /** Its call time (issue #240): minutes before the start to be there. */
  callMinutes: number | null;
  timeZone: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  /** The rooms of its location it takes (issue #563). */
  rooms?: EventRoom[];
  /** The resources it takes, and how many (issue #564). */
  resources?: EventResourceUse[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval?: string[];
  note: string | null;
  repeat: EventRepeat | null;
  /** The parts it needs (issue #235, phase 7). */
  parts: EventPart[];
  /** A rehearsal tied to another event: its dates are that event's, days before. */
  rehearsalFor: { eventId: string; daysBefore: number } | null;
  /** A group's part of an organisation's event (issue #241): its timing is set there. */
  organizationEventId?: string | null;
  planned?: { organizationEventId: string; organizationId: string; organizationName: string; hostName: string | null } | null;
  /** The team's event type it was made from (issue #523); null: none. */
  typeId?: string | null;
  /** A calendar on a slide may show it (issue #650); left out by an older API. */
  onScreens?: boolean;
  /** Whether its dates get a set (issue #523). */
  withSet?: boolean;
  /** Whether its leaders that date edit the date's set (issues #578, #605); its admins always do. */
  editsSet?: boolean;
  /** Asked to become its organisation's (issue #549), waiting for its admins; null: not asked. */
  transferRequestedAt?: string | null;
  /** How many lead the team that date (issue #605); left out by older servers. */
  leaders?: number;
  leadSupervised?: boolean;
  /** Joining waits to be confirmed (issue #788). */
  joinSupervised?: boolean;
  peopleMin?: number | null;
  peopleMax?: number | null;
  required?: boolean;
  takesGuests?: boolean;
}

/**
 * A team on one date (issue #605): its numbers that day - the date's own
 * where it changed them (`own`), else the event's - how many people it has
 * (on its line-up or joined), whether it takes more, and how many it's short.
 */
export interface EventTeamOnDateSummary extends EventTeam {
  own: { leaders: number | null; peopleMin: number | null; peopleMax: number | null } | null;
  on: number;
  full: boolean;
  short: number;
}

/** A group's event asking to become its organisation's (issue #549). */
export interface OrganizationEventTransfer {
  teamEventId: string;
  teamId: string;
  teamName: string;
  color: string | null;
  avatarUrl: string | null;
  title: string;
  date: string;
  startTime: string;
  timeZone: string;
  repeat: EventRepeat | null;
  requestedBy: string | null;
  requestedAt: string;
}

/** A kind of event a team holds (issue #523): what a new event of it starts with. */
export interface TeamEventType {
  id: string;
  /** A team's own type; null for an organisation's (issue #528). */
  teamId: string | null;
  /** An organisation's type, offered to all its groups (issue #528): only its admins change it. */
  organizationId: string | null;
  organizationName?: string | null;
  name: string;
  startTime: string | null;
  durationMinutes: number | null;
  callMinutes: number | null;
  parts: EventPart[];
  /** The teams it needs (issue #605), with their leaders and people; left out by older servers. */
  teams?: EventTypeTeam[];
  /** Whether its events start shown on screens (issue #650); left out by an older API. */
  onScreens?: boolean;
  /** Its events' colour on a calendar shown on a screen or a slide (issue #291); null: none. Left out by an older API. */
  color?: EntityColor | null;
  /** The picture of its events without one (issue #947). Left out by an older API. */
  picture?: EventPicture | null;
  withSet: boolean;
  /** The segments each date's set starts with (issue #887); left out by an older API. */
  segments?: UsualSegment[];
  /** An organisation's type (issue #578): the groups that edit its events' sets; empty: every group that uses Songverse. */
  editingTeamIds?: string[];
  /** Where its events usually are (issue #559). */
  locationId?: string | null;
  /** Its usual rooms (issue #563), its location's. */
  roomIds?: string[];
  /** Its usual resources (issue #564). */
  resources?: EventResourceUse[];
  /** How many of the team's events were made from it. */
  eventCount: number;
}

/** What an organisation's event needs from one of its groups (issues #241, #605): its leaders and people too. */
export interface OrganizationEventNeed extends Partial<EventTeam> {
  teamId: string;
  teamName: string;
  color: string | null;
  avatarUrl: string | null;
  /** The group's part: one of its events. */
  teamEventId: string;
  parts: EventPart[];
  /** When the group is to be there (issue #240): minutes before the start. */
  callMinutes: number | null;
  /** Whether the group edits each date's set (issues #578, #605): its admins and its leaders that date. Every group views it. */
  editsSet: boolean;
  /** The other teams one person can't serve in as well that day (issue #949); left out by older servers. */
  clashesWith?: string[];
}

/** An organisation's event (issue #241): its host, its timing, the groups it needs. */
export interface OrganizationEvent {
  id: string;
  organizationId: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  timeZone: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  /** The rooms of its location it takes (issue #563). */
  rooms?: EventRoom[];
  /** The resources it takes, and how many (issue #564). */
  resources?: EventResourceUse[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval?: string[];
  note: string | null;
  repeat: EventRepeat | null;
  host: { id: string; displayName: string } | null;
  /** Whether each date has a set (issue #578): one for all its groups. */
  /** A calendar on a slide may show it (issue #650), and the type it was made from; left out by an older API. */
  onScreens?: boolean;
  typeId?: string | null;
  withSet: boolean;
  needs: OrganizationEventNeed[];
  /** The viewer is one of its admins, or its host. */
  canManage: boolean;
}

/** A date of an organisation's event, with each group's part. */
export interface OrganizationEventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  date: string;
  startsAt: string;
  endsAt: string;
  title: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  timeZone: string;
  host: { id: string; displayName: string } | null;
  canManage: boolean;
  /** Cancelled for every group. */
  cancelled: boolean;
  groups: {
    teamId: string;
    teamName: string;
    color: string | null;
    avatarUrl: string | null;
    teamEventId: string;
    /** The viewer is in it. */
    mine: boolean;
    cancelled: boolean;
    /** When the group is to be there (issue #240). */
    callAt: string | null;
    setlistId: string | null;
    songCount: number;
    /** Whether it edits this date's set (issue #578); `dateEditsSet` is this date's exception (null: as usual). */
    editsSet: boolean;
    dateEditsSet: boolean | null;
    parts: EventPart[];
    /** For its admins and the event's host. */
    coverage: PartCoverage[] | null;
    /** `clash`: a team that clashes with the group they're on as well (issue #949), "" for one the viewer doesn't see. */
    lineup: { displayName: string; partKey: string; status: AssignmentStatus; clash?: string }[];
  }[];
}

/** A date of a team's event, with its set. */
export interface TeamEventDateSummary extends EventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  /** A group's part of an organisation's event (issue #241). Left out by older servers. */
  organizationEventId?: string | null;
  /** The date's own title, or the event's. */
  title: string;
  ownTitle: string | null;
  eventTitle: string;
  /** What the date asks for besides its event's parts (issue #549), included in `parts`. */
  asks?: EventPart[];
  place: string | null;
  /** The venue's rooms it takes (issue #563), by name. */
  rooms?: string[];
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  timeZone: string;
  /** When to be there (issue #240), ISO 8601; null without a call time. */
  callAt: string | null;
  repeats: boolean;
  /** Whether its event's dates get a set (issue #523). */
  withSet?: boolean;
  setlistId: string | null;
  songCount: number;
  /** When an admin said its set is ready. */
  setReadyAt: string | null;
  /** The viewer's answer (issue #235). */
  myAnswer: MyEventAnswer;
  /** For the team's admins: how its members answered (NONE: no answer yet). */
  counts: Record<AvailabilityAnswer | "NONE", number> | null;
  /** For the team's admins: how its parts are covered by the answers. */
  coverage: PartCoverage[] | null;
  parts: EventPart[];
  /** The parts the viewer may say they'd like to play (issue #520): wishOptions(). */
  wishOptions?: EventPart[];
  /** The required parts (issue #528) its line-up doesn't fill yet, by key. */
  missing?: string[];
  /** The open places (issue #528) the viewer may take, by part key. */
  volunteerOptions?: string[];
  /** The team the viewer is on that day that clashes with this one (issue #949), by name: they can't join it too. Null or left out: none. */
  clash?: string | null;
  /** Who's on which part (issue #235, phase 7). */
  lineup: LineupPlace[];
  /** Who else is there (issue #1079): joined without a place, or if needed. Left out by older servers, for a rehearsal, and for a guest. */
  others?: DateOthers;
  /** Who asked to join and waits (issue #788), when the viewer may confirm them; left out by older servers. */
  asking?: EventJoinRequest[];
  /** The team that date (issue #605): its leaders and people; left out by older servers and for a rehearsal. */
  team?: EventTeamOnDateSummary | null;
  /** A rehearsal's date: the event's date it's for. */
  rehearsalFor: RehearsalFor | null;
}

/** An open place someone may take (issue #528): a part open to one of their teams, with places left. */
export interface OpenPlace {
  teamId: string;
  teamName: string;
  teamColor: string | null;
  eventId: string;
  title: string;
  date: string;
  startsAt: string;
  timeZone: string;
  partKey: string;
  part: EventPart;
  placesLeft: number;
  /** Another team's event: taking it makes one a guest of the date. */
  guest: boolean;
}

/** Someone's answer for a date: their own, or Not available on a day they're away (`away`); null when not answered. */
export interface MyEventAnswer {
  answer: AvailabilityAnswer | null;
  away: boolean;
  note: string | null;
  /** Given by one of the team's admins for them. */
  byAdmin: boolean;
  /** The parts they'd like to play (issue #520), by partKey(); left out by older servers. */
  wishes?: string[];
  /** Asked to join (issue #788): Available, but not on it until a team admin or one of the date's leaders confirms. */
  waiting?: boolean;
}

/** Someone who answered a date without a place on its line-up (issue #1079): their name only. */
export interface DateOther {
  userId: string;
  displayName: string;
  mine: boolean;
}

/** Who else is there on a date besides its line-up (issue #1079), by name: peopleWithoutPlace(). */
export interface DateOthers {
  joined: DateOther[];
  ifNeeded: DateOther[];
}

/** Someone who asked to join a date (issue #788), as those who confirm it see them. */
export interface EventJoinRequest {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** The parts they offered to take or would like to play, by partKey(). */
  parts: string[];
  /** They asked to lead: only an admin confirms. */
  leading: boolean;
}

/** A member's answer for a date, as the team's admins see it. */
export interface MemberEventAnswer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  instruments: string[];
  techRoles: string[];
  /** The group's own positions they cover (issue #241). */
  positionIds?: string[];
  role: TeamRole;
  answer: AvailabilityAnswer | null;
  away: boolean;
  note: string | null;
  /** The admin who answered for them. */
  answeredBy: string | null;
  /** The parts they'd like to play (issue #520), by partKey(). */
  wishes?: string[];
  /** Asked to join (issue #788), waiting to be confirmed. */
  waiting?: boolean;
  /** On a team that clashes with this one that day (issue #949): its name, "" for one the viewer doesn't see. Left out: none. */
  clash?: string;
}

/** A date of one of someone's teams, on their own calendar. */
/** Someone on a part for a date (issue #235, phase 7). Notes and clashes are shown to the team's admins and the person. */
export interface LineupPlace {
  id: string;
  /** Null for a guest without an account. */
  userId: string | null;
  displayName: string;
  partKey: string;
  status: AssignmentStatus;
  /** A guest: one of an admin's People ("account"), or someone without an account ("external"). */
  guest: "account" | "external" | null;
  /** A speaker without an account's email (issue #523): for the team's admins only, else null. */
  guestEmail?: string | null;
  /** When they were last sent the link to send files with (issue #526): for the admins only, null for never. */
  speakerLinkSentAt?: string | null;
  mine: boolean;
  /** A place they took themselves (issue #528): they may give it up. */
  volunteered?: boolean;
  note: string | null;
  /** CLASH: on a team that clashes with this one that day too (issue #949), named by `clash` ("" for one the viewer doesn't see). */
  conflicts: ("AWAY" | "UNAVAILABLE" | "ELSEWHERE" | "CLASH")[];
  clash?: string;
  /** A replacement looked for (a swap), and whether the viewer could take the place. */
  swap: { requestedAt: string; note: string | null } | null;
  canTake: boolean;
  /** Offered to one person (issue #950), shown to the two of them only. Left out: it isn't, or the viewer isn't one of them. */
  switch?: PlaceSwitch;
}

/** One's place offered to one person (issue #950), for theirs on another date or for nothing in return. */
export interface PlaceSwitch {
  to: { userId: string; displayName: string };
  /** Their place taken in return; null: none. */
  for: SwitchPlace | null;
  note: string | null;
  /** The viewer is the one asked: they accept or decline. */
  toMe: boolean;
}

/** A place on a coming date, as someone offering a switch picks it (issue #950). */
export interface SwitchPlace {
  assignmentId: string;
  eventId: string;
  date: string;
  startsAt: string;
  timeZone: string;
  title: string;
  partKey: string;
  part: EventPart;
}

/** Someone who could take one's place (issue #950), and their own places one could take in return. */
export interface SwitchOption {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  places: SwitchPlace[];
}

export interface MyEventDate extends EventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  /** A group's part of an organisation's event (issue #241): the organisation's event, the same for each group's; null otherwise. Left out by older servers. */
  organizationEventId?: string | null;
  title: string;
  place: string | null;
  /** The venue's rooms it takes (issue #563), by name. */
  rooms?: string[];
  timeZone: string;
  /** When to be there (issue #240), ISO 8601; null without a call time. */
  callAt: string | null;
  repeats: boolean;
  teamId: string;
  teamName: string;
  teamColor: string | null;
  teamAvatarUrl: string | null;
  isAdmin: boolean;
  setlistId: string | null;
  songCount: number;
  myAnswer: MyEventAnswer;
  parts: EventPart[];
  /** The parts they may say they'd like to play (issue #520): wishOptions(). */
  wishOptions?: EventPart[];
  /** The required parts (issue #528) its line-up doesn't fill yet, by key. */
  missing?: string[];
  /** The open places (issue #528) the viewer may take, by part key. */
  volunteerOptions?: string[];
  lineup: LineupPlace[];
  /** Who else is there (issue #1079): joined without a place, or if needed. Left out by older servers, for a rehearsal, and for a guest. */
  others?: DateOthers;
  /** Who asked to join and waits (issue #788), when the viewer may confirm them; left out by older servers. */
  asking?: EventJoinRequest[];
  /** The team that date (issue #605): its leaders and people; left out by older servers and for a rehearsal. */
  team?: EventTeamOnDateSummary | null;
  /** The team they're on that day that clashes with this one (issue #949), by name: they can't join it too. Null or left out: none. */
  clash?: string | null;
  /** On another team's line-up, as a guest. */
  guest: boolean;
  rehearsalFor: RehearsalFor | null;
}

/** One date's page (issue #575): as on one's calendar, with the event's note and its rehearsals for that date. */
export interface MyEventDateDetail extends MyEventDate {
  locationId: string | null;
  note: string | null;
  rehearsals: { eventId: string; date: string; startsAt: string; endsAt: string; title: string }[];
  /**
   * The event it comes from (issue #599): the team's, or for a group's part
   * of an organisation's event the organisation's (`organization` set, `id`
   * the organisation's event). How it repeats, from its first date, and
   * whether the viewer may change it. Null for a rehearsal.
   */
  event: {
    id: string;
    firstDate: string;
    startTime: string;
    repeat: { everyWeeks: number; until: string | null } | null;
    organization: { id: string; name: string } | null;
    canEdit: boolean;
  } | null;
}

/** What a rehearsal's date is for (issue #235, phase 7): its event, that date, and its title. */
export interface RehearsalFor {
  eventId: string;
  date: string;
  title: string;
}

/** A team admin asking for answers for some dates, by a deadline (issue #235). */
export interface TeamAnswerRequest {
  id: string;
  from: string;
  to: string;
  deadline: string;
  timeZone: string;
  createdBy: string | null;
  createdAt: string;
  remindedAt: string | null;
}

/** Days someone is away, across all their teams. */
export interface AwayDays {
  id: string;
  from: string;
  to: string;
  note: string | null;
}

export interface TeamCalendarSettings {
  setsAheadWeeks: number;
  /** Whether the team rehearses (issue #635): its dates' leaders plan rehearsals. */
  rehearsals: boolean;
  /** How many weeks before a date people are asked about its empty places (issue #950); null: they aren't. Left out by older servers. */
  askAheadWeeks?: number | null;
}

/** One rehearsal of an event date (issue #635), as its date's Rehearsals card shows it. */
export interface RehearsalOnDate {
  /** The rehearsal's own ID (a team event): the usual one's, or this date's own. */
  id: string;
  /** The team's usual rehearsal, not changed for this date. */
  usual: boolean;
  /** Its day and time, in `timeZone`. */
  date: string;
  startTime: string;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  place: string | null;
  locationId: string | null;
  /** The rooms of its location it books, by name. */
  rooms: { id: string; name: string }[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval: string[];
  /** A private address (someone's home): only for the people who see the date. */
  address: string | null;
  note: string | null;
  cancelled: boolean;
  /** One's reply: true coming, false can't come, null none yet. */
  myReply: boolean | null;
  /** Who replied, by name. */
  coming: string[];
  notComing: string[];
}

/** An event date's rehearsals (issue #635): who plans them and who's invited. */
export interface DateRehearsals {
  teamId: string;
  teamName: string;
  /** The event's date they're for. */
  eventId: string;
  date: string;
  title: string;
  timeZone: string;
  /** The date's leaders and the team's admins plan them. */
  canPlan: boolean;
  /** One is on the date's line-up (or signed up): one replies. */
  invited: boolean;
  /** How many are invited, and those who haven't replied, by name. */
  invitedCount: number;
  noReply: string[];
  setlistId: string | null;
  /** The usual rehearsal's timing, to start a new one from. */
  usual: { daysBefore: number; startTime: string; durationMinutes: number } | null;
  rehearsals: RehearsalOnDate[];
}

/** A speaker's link (issue #526): emailed to them (`emailed` false: no email went out), and to pass on another way. Shown once. */
export interface SpeakerLink {
  url: string;
  emailed: boolean;
  sentAt: string;
}

/** What a speaker's link opens: their date, and the files they sent. */
export interface SpeakerUploadPage {
  name: string;
  title: string;
  team: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  files: SpeakerFile[];
}

/** One of the files a speaker sent, on their page. */
export interface SpeakerFile {
  id: string;
  filename: string;
  sizeBytes: number;
  /** A presentation made into slides (issue #835), to look at once ready. Left out for another kind, or a team without Oneverse Slides. */
  slides?: "making" | "ready" | "failed";
  /** When they said its slides look right. */
  checkedAt: string | null;
}

/** The slides made from a speaker's file (issue #835), as they came in: what the team changes since isn't in them. */
export interface SpeakerSlides {
  document: DeckDocument;
  files: DeckFileView[];
  /** The file's fonts screens draw with another. */
  fonts: string[];
  leftOut: DeckLeftOut;
}

/** A file a speaker sent for a date (issue #526). */
export interface EventFile {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sentBy: string;
  createdAt: string;
  /** Where it opens or downloads, for an hour at least. */
  url: string;
  canRemove: boolean;
  /** A PDF, a PowerPoint or an HTML presentation they can make a deck of their team's from (issue #829), not made yet. */
  canMakeDeck: boolean;
  /** The deck made from it, for those who can open it. */
  deckId?: string;
  /** The deck made from it, ready to go in the set these files were asked for (issue #886), by whoever edits it. */
  forSet?: string;
  /** When its speaker said the slides made from it look right (issue #835). */
  checkedAt: string | null;
}

export interface EventFiles {
  files: EventFile[];
}

/**
 * Someone refused on a date because they're on a team that clashes with it
 * that day (issue #949): that team's name ("" when the viewer doesn't see
 * it); null for any other error. An admin may put them on `anyway`.
 */
export function teamsClashError(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "TEAMS_CLASH") return null;
  const team = error.details?.team;
  return typeof team === "string" ? team : "";
}
