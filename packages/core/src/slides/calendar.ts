import { z } from "zod";
import type { EntityColor } from "../constants/index.js";
import { addDays, localDate, weekdayOf } from "../calendar/index.js";
import type { DeckDocument, DeckElement } from "./index.js";
import type { MediaFocus } from "./media-use.js";

/**
 * The calendar a slide shows (issue #650), or a screen's template (issue
 * #291): the coming events of an organisation or a team, filtered. It keeps the filter only; the
 * events are read with it, those marked "Shown on screens" alone, and each
 * device picks the ones to show by its own clock, so "next week" is right
 * whenever it's looked at.
 */

/** Which days: the next ones however far, today, this week, next week, this month, or the next so many days. */
export const DECK_CALENDAR_WHEN = ["upcoming", "today", "week", "next-week", "month", "days"] as const;
export type DeckCalendarWhen = (typeof DECK_CALENDAR_WHEN)[number];

/** How it's laid out: the events under each day, a week's seven columns, one line going by (issue #291), or one event at a time, its picture large (issue #947). */
export const DECK_CALENDAR_LAYOUTS = ["list", "week", "ticker", "one"] as const;
/** How long each event stays, one at a time, when it isn't said. */
export const DECK_CALENDAR_SECONDS = 10;

/** How far ahead events are read. */
export const DECK_CALENDAR_DAYS_AHEAD = 120;
export const DECK_CALENDAR_LIMITS = { count: 20, days: 60, types: 30, seconds: 120 } as const;

const id = z.string().trim().min(1).max(64);

export const DeckCalendarSchema = z.strictObject({
  /** Whose: an organisation's, or a team's (the team, when both are said); neither yet, nothing. */
  organizationId: id.optional(),
  teamId: id.optional(),
  /** With the events of the teams under it: a team's sub-teams, or every team of the organisation. */
  subTeams: z.boolean().optional(),
  /** Only events of these types; left out or empty, all. */
  typeIds: z.array(id).max(DECK_CALENDAR_LIMITS.types).optional(),
  /** "upcoming" when left out. A week layout shows this week, or the next one. */
  when: z.enum(DECK_CALENDAR_WHEN).optional(),
  /** "days": how many, today included; 7 when left out. */
  days: z.number().int().min(1).max(DECK_CALENDAR_LIMITS.days).optional(),
  /** At most this many events; 5 when left out. A week layout shows them all. */
  count: z.number().int().min(1).max(DECK_CALENDAR_LIMITS.count).optional(),
  layout: z.enum(DECK_CALENDAR_LAYOUTS).optional(),
  /** The day a week starts on, 0 Sunday; Monday when left out. */
  weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]).optional(),
  hideTimes: z.boolean().optional(),
  hidePlaces: z.boolean().optional(),
  /** A list's events under their types' names (issue #291), instead of day by day. */
  byType: z.boolean().optional(),
  /** A small picture beside each of a list's events (issue #947). One at a time, they always have theirs. */
  pictures: z.boolean().optional(),
  /** One at a time: how long each stays; DECK_CALENDAR_SECONDS when left out. */
  seconds: z.number().int().min(3).max(DECK_CALENDAR_LIMITS.seconds).optional(),
  /** Whose each event is, beside it. */
  showTeams: z.boolean().optional(),
});
export type DeckCalendar = z.infer<typeof DeckCalendarSchema>;

/** An event's picture (issue #947), at two sizes; `focus`, what stays in view when its edges are cut. */
export interface EventPicture {
  small: string;
  large: string;
  focus?: MediaFocus;
}

/** One date of an event, as a slide may show it: never its note, line-up or a private address. */
export interface DeckCalendarEvent {
  id: string;
  /** The day it's on, in its own time zone. */
  date: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  title: string;
  place: string | null;
  /** The team whose event it is; null for the organisation's. */
  team: string | null;
  /** Its type, with the colour its owner gave it (issue #291); null without one. Left out by an older API. */
  type?: { id: string; name: string; color: EntityColor | null } | null;
  /** Its picture (issue #947): the date's own, its event's, its series' or its type's; null without any. Left out by an older API. */
  picture?: EventPicture | null;
}

/** The events read with a deck, by `deckCalendarKey`. */
export type DeckCalendars = Record<string, DeckCalendarEvent[]>;

/** An event a calendar leaves out for want of "Shown on screens", for whoever sets the calendar up. */
export interface DeckCalendarLeftOut {
  /** The team's event, or the organisation's. */
  kind: "team" | "organization";
  ownerId: string;
  eventId: string;
  title: string;
  /** Whose it is, by name. */
  owner: string;
  /** Whether the viewer may mark it. */
  canShow: boolean;
}

/** The calendars someone may put on a slide: their organisations and teams, with their event types. */
export interface DeckCalendarSources {
  organizations: { id: string; name: string }[];
  /** `parentId`: the team it's under; `hasSubTeams`: some are under it. */
  teams: { id: string; name: string; organizationId: string | null; hasSubTeams: boolean }[];
  types: { id: string; name: string; teamId: string | null; organizationId: string | null }[];
}

/** What decides which events are read: whose, and of which types. The rest only picks among them. */
export function deckCalendarKey(calendar: DeckCalendar): string | null {
  const owner = calendar.teamId ? `team:${calendar.teamId}` : calendar.organizationId ? `organization:${calendar.organizationId}` : null;
  return owner && [owner, calendar.subTeams ? "all" : "own", ...[...new Set(calendar.typeIds ?? [])].sort()].join("|");
}

/** What's read of a template, as it's kept or as it's sent. */
interface ThemeGrid {
  grid?: { widgets?: readonly { kind: string; options?: { calendar?: DeckCalendar } }[] } | null;
}

/** The calendars widgets of screens' templates show (issue #291), each filter once. */
export function screenCalendarRefs(themes: readonly (ThemeGrid | null | undefined)[]): { key: string; calendar: DeckCalendar }[] {
  return eachOnce(themes.flatMap((theme) => theme?.grid?.widgets?.flatMap((widget) => (widget.kind === "calendar" && widget.options?.calendar) || []) ?? []));
}

function eachOnce(calendars: readonly DeckCalendar[]): { key: string; calendar: DeckCalendar }[] {
  const refs = new Map<string, DeckCalendar>();
  for (const calendar of calendars) {
    const key = deckCalendarKey(calendar);
    if (key && !refs.has(key)) refs.set(key, calendar);
  }
  return [...refs].map(([key, calendar]) => ({ key, calendar }));
}

/** The calendar of a slide's element, if it is one. */
export function deckCalendarOf(element: DeckElement): DeckCalendar | null {
  return element.kind === "widget" && element.widget === "calendar" ? (element.options.calendar ?? {}) : null;
}

/** The calendars a deck's slides show, each filter once. */
export function deckCalendarRefs(document: Pick<DeckDocument, "slides">): { key: string; calendar: DeckCalendar }[] {
  return eachOnce(document.slides.flatMap((slide) => slide.elements.flatMap((element) => deckCalendarOf(element) ?? [])));
}

export interface DeckCalendarDay {
  date: string;
  /** `over`: it has ended (a week's column keeps it). */
  events: (DeckCalendarEvent & { over: boolean })[];
}

/**
 * The days a calendar shows now, with their events in order. A list has only
 * days with events that haven't ended; a week, its seven days. `today` is the
 * device's own.
 */
export function deckCalendarDays(calendar: DeckCalendar, events: readonly DeckCalendarEvent[], now: Date, today: string): DeckCalendarDay[] {
  const { when = "upcoming", days = 7, count = 5, weekStart = 1 } = calendar;
  const week = calendar.layout === "week";
  const monday = addDays(today, -((weekdayOf(today) - weekStart + 7) % 7));
  const start = when === "next-week" ? addDays(monday, 7) : monday;
  const [from, to] = week || when === "week" || when === "next-week" ? [start, addDays(start, 6)] : when === "today" ? [today, today] : when === "month" ? [today, monthEnd(today)] : when === "days" ? [today, addDays(today, days - 1)] : [null, null];
  const at = now.toISOString();
  const sorted = events.map((event) => ({ ...event, over: event.endsAt <= at })).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.title.localeCompare(b.title));
  if (week) return Array.from({ length: 7 }, (_, index) => addDays(start, index)).map((date) => ({ date, events: sorted.filter((event) => event.date === date) }));
  // One that started before the first day and isn't over is still on.
  const shown = sorted.filter((event) => !event.over && (to === null || event.date <= to) && (from === null || when !== "next-week" || event.date >= from)).slice(0, count);
  return [...new Set(shown.map((event) => event.date))].map((date) => ({ date, events: shown.filter((event) => event.date === date) }));
}

/** The event shown now, one at a time (issue #947), and the one after it: by the clock, so every screen shows the same. */
export function deckCalendarTurn<T>(events: readonly T[], seconds: number | undefined, now: number): { event: T; next: T } | null {
  if (events.length === 0) return null;
  const at = Math.floor(now / 1000 / (seconds ?? DECK_CALENDAR_SECONDS)) % events.length;
  return { event: events[at]!, next: events[(at + 1) % events.length]! };
}

/** A list's days under each type of event (issue #291), the type of the soonest event first; events without one last. */
export function deckCalendarByType(days: readonly DeckCalendarDay[]): { type: NonNullable<DeckCalendarEvent["type"]> | null; days: DeckCalendarDay[] }[] {
  const types = new Map<string, NonNullable<DeckCalendarEvent["type"]>>();
  for (const day of days) for (const event of day.events) if (event.type && !types.has(event.type.id)) types.set(event.type.id, event.type);
  return [...types.values(), null]
    .map((type) => ({ type, days: days.map((day) => ({ ...day, events: day.events.filter((event) => (event.type?.id ?? null) === (type?.id ?? null)) })).filter((day) => day.events.length > 0) }))
    .filter((group) => group.days.length > 0);
}

function monthEnd(date: string): string {
  const [year, month] = date.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** The device's own day. */
export function deckCalendarToday(now: Date): string {
  return localDate(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** A deck with the calendars someone may not show emptied of whose they are (a file or an archive from elsewhere): they're chosen again. */
export function deckKeepCalendars(document: DeckDocument, may: (calendar: DeckCalendar) => boolean): DeckDocument {
  const kept = (element: DeckElement): DeckElement => {
    const calendar = deckCalendarOf(element);
    if (!calendar || element.kind !== "widget" || may(calendar)) return element;
    const rest = { ...calendar };
    delete rest.organizationId;
    delete rest.teamId;
    delete rest.typeIds;
    return { ...element, options: { ...element.options, calendar: rest } };
  };
  return { ...document, slides: document.slides.map((slide) => ({ ...slide, elements: slide.elements.map(kept) })) };
}
