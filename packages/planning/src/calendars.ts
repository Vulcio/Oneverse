import { deckCalendarKey, type ApiClient, type DeckCalendar, type DeckCalendarLeftOut, type DeckCalendars, type DeckCalendarSources } from "@oneverse/core";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

/** How often what's left open reads its calendars again. */
export const CALENDARS_EVERY_MS = 5 * 60_000;

export interface CalendarsHere {
  /** The calendars one may show; null until they're read. */
  sources: DeckCalendarSources | null;
  /** The events a calendar leaves out, for want of being shown on screens; undefined until it's read, or not one's to set up. */
  leftOut: (calendar: DeckCalendar) => DeckCalendarLeftOut[] | undefined;
  /** Marks an event shown on screens, and reads the calendars again. */
  showEvent: (event: DeckCalendarLeftOut) => Promise<void>;
}

/** The calendars of what's being edited, for the panel that sets one up (issue #650). */
export const CalendarsContext = createContext<CalendarsHere>({ sources: null, leftOut: () => undefined, showEvent: async () => {} });

/** Whose something is: a deck, a template. */
export interface CalendarOwner {
  ownerTeamId?: string | null;
  ownerOrganizationId?: string | null;
}

/** A new calendar's: its owner's team's or organisation's, or the only one there is; else, nobody's yet. */
export function firstCalendar({ organizations, teams }: DeckCalendarSources, { ownerTeamId, ownerOrganizationId }: CalendarOwner): DeckCalendar {
  if (ownerTeamId && teams.some((team) => team.id === ownerTeamId)) return { teamId: ownerTeamId };
  if (ownerOrganizationId && organizations.some((one) => one.id === ownerOrganizationId)) return { organizationId: ownerOrganizationId };
  if (organizations.length === 1) return { organizationId: organizations[0]!.id };
  return organizations.length === 0 && teams.length === 1 ? { teamId: teams[0]!.id } : {};
}

/**
 * The calendars of what's being edited - a deck's slides, a template (issue
 * #291): each filter's events, read as it's chosen. `refs` change only when
 * they do (memoized); `choosing`: one is set up, or may be, so whose there
 * are is read; not `editable`, nothing is.
 */
export function useCalendars(api: ApiClient, refs: readonly { key: string; calendar: DeckCalendar }[], { editable, choosing }: { editable: boolean; choosing: boolean }) {
  const [calendars, setCalendars] = useState<DeckCalendars>({});
  const [leftOut, setLeftOut] = useState<Record<string, DeckCalendarLeftOut[]>>({});
  const [sources, setSources] = useState<DeckCalendarSources | null>(null);
  const reading = useRef<Promise<DeckCalendarSources> | null>(null);
  const asked = useRef(new Set<string>());

  const readSources = useCallback(() => {
    reading.current ??= api.getDeckCalendarSources().then(
      (found) => {
        setSources(found);
        return found;
      },
      (err: unknown) => {
        reading.current = null;
        throw err;
      },
    );
    return reading.current;
  }, [api]);

  const read = useCallback(async (key: string, calendar: DeckCalendar) => {
    asked.current.add(key);
    try {
      const found = await api.previewDeckCalendar(calendar);
      setCalendars((current) => ({ ...current, [key]: found.events }));
      setLeftOut((current) => ({ ...current, [key]: found.leftOut }));
    } catch {
      // Someone else's calendar, not one's to set up: its events as they came with the deck.
    }
  }, [api]);

  useEffect(() => {
    if (!editable) return;
    if (choosing) readSources().catch(() => {});
    for (const { key, calendar } of refs) if (!asked.current.has(key)) void read(key, calendar);
  }, [editable, choosing, refs, read, readSources]);

  const latest = useRef(refs);
  latest.current = refs;
  // Played for hours, they keep up.
  useEffect(() => {
    if (!editable) return;
    const timer = setInterval(() => latest.current.forEach(({ key, calendar }) => void read(key, calendar)), CALENDARS_EVERY_MS);
    return () => clearInterval(timer);
  }, [editable, read]);
  const showEvent = useCallback(
    async (event: DeckCalendarLeftOut) => {
      await (event.kind === "organization" ? api.updateOrganizationEvent(event.ownerId, event.eventId, { onScreens: true }) : api.updateTeamEvent(event.ownerId, event.eventId, { onScreens: true }));
      asked.current.clear();
      await Promise.all(latest.current.map(({ key, calendar }) => read(key, calendar)));
    },
    [api, read],
  );
  const here = useMemo<CalendarsHere>(() => ({ sources, leftOut: (calendar) => leftOut[deckCalendarKey(calendar) ?? ""], showEvent }), [sources, leftOut, showEvent]);
  /** What's opened, or saved by someone else: its calendars as they came with it, over those read before. */
  const opened = useCallback((next: DeckCalendars | undefined) => next && setCalendars((current) => ({ ...current, ...next })), []);
  /** Whose a new one is, once they're read. */
  const startWith = useCallback(async (owner: CalendarOwner): Promise<DeckCalendar> => readSources().then((found) => firstCalendar(found, owner), () => ({})), [readSources]);
  return { calendars, here, opened, startWith };
}
