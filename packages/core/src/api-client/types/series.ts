import type { EventPicture } from "../../slides/calendar.js";

/** A date's series (issue #612), as calendars show it: which, its look, and the date's own part of it ("Week 2: Peace"). */
export interface SeriesTag {
  id: string;
  name: string;
  /** A key of ENTITY_COLORS, or none. */
  color: string | null;
  avatarUrl: string | null;
  part: string | null;
}

/** A series (issue #612): a theme some events share, an organisation's or a team's. */
export interface EventSeriesSummary {
  id: string;
  organizationId: string | null;
  teamId: string | null;
  /** The organisation's or the team's name. */
  ownerName: string;
  name: string;
  description: string | null;
  color: string | null;
  avatarUrl: string | null;
  /** Its first and last events (YYYY-MM-DD); null with none. */
  firstDate: string | null;
  lastDate: string | null;
  /** How many events it has: an organisation's event once. */
  dateCount: number;
  /** Its last event is past. */
  over: boolean;
  /** The viewer is one of its owner's admins. */
  canManage: boolean;
}

/** A new series someone asked for (issue #612), for the admins to make or decline. */
export interface EventSeriesRequestSummary {
  id: string;
  name: string;
  description: string | null;
  eventId: string;
  date: string;
  eventTitle: string;
  requestedBy: string;
  createdAt: string;
}

/** An organisation's or a team's series (a team's: its own and its organisation's), and for its admins the ones asked for. */
export interface EventSeriesList {
  canManage: boolean;
  series: EventSeriesSummary[];
  requests: EventSeriesRequestSummary[];
}

/** One of a series' events, as its page lists it. */
export interface EventSeriesDate {
  /** Its date's page, where the viewer can open it; null for one they only see as the series' admin. */
  eventId: string | null;
  date: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  title: string;
  part: string | null;
  cancelled: boolean;
  /** The organisation's or the team's name. */
  heldBy: string | null;
}

export interface EventSeriesPage extends EventSeriesSummary {
  dates: EventSeriesDate[];
}

/** A date the series' admins may put in it. */
export interface EventSeriesCandidate {
  eventId: string;
  date: string;
  startsAt: string;
  timeZone: string;
  title: string;
  heldBy: string;
  series: SeriesTag | null;
}

/** A date's picture (issue #947): the one that shows, where it comes from, and what the viewer may change. */
export interface EventDatePicture {
  picture: EventPicture | null;
  from: "date" | "event" | "series" | "type" | null;
  /** This date's own, and its event's. */
  date: EventPicture | null;
  event: EventPicture | null;
  /** It has several dates: one may have its own. */
  repeats: boolean;
  canSet: boolean;
  /** Whose Media is looked in first. */
  teamId: string | null;
  organizationId: string | null;
}

/** A date's series and what the viewer may do with it (issue #612). */
export interface EventDateSeries {
  series: SeriesTag | null;
  /** Put the date in a series, or take it out: the event's admins and its set leaders. */
  canSet: boolean;
  canAsk: boolean;
  /** Whose admins a request goes to. */
  askedOf: "organization" | "team";
  /** The series it may be in, for those who may set it. */
  options: { id: string; name: string; color: string | null; avatarUrl: string | null; ownerName: string; organizationId: string | null; teamId: string | null }[];
  /** The viewer's own requests for this date, waiting. */
  asked: { id: string; name: string }[];
}
