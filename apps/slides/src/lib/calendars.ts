import { deckCalendarKey, deckCalendarRefs, type DeckCalendar, type DeckCalendarLeftOut, type DeckCalendars, type DeckCalendarSources, type DeckDetail, type DeckDocument } from "@oneverse/core";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiClient } from "#/lib/api-client";

/** How often a deck left open reads its calendars again. */
const CALENDARS_EVERY_MS = 5 * 60_000;

export interface CalendarsHere {
  /** The calendars one may put on a slide; null until they're read. */
  sources: DeckCalendarSources | null;
  /** The events a calendar leaves out, for want of being shown on screens; undefined until it's read, or not one's to set up. */
  leftOut: (calendar: DeckCalendar) => DeckCalendarLeftOut[] | undefined;
  /** Marks an event shown on screens, and reads the calendars again. */
  showEvent: (event: DeckCalendarLeftOut) => Promise<void>;
}

/** The deck's calendars, for the panel that sets one up (issue #650). */
export const CalendarsContext = createContext<CalendarsHere>({ sources: null, leftOut: () => undefined, showEvent: async () => {} });

/** The calendars on a deck's slides as it's edited: each filter's events, read as it's chosen. */
export function useDeckCalendars(document: DeckDocument | null, editable: boolean) {
  const [calendars, setCalendars] = useState<DeckCalendars>({});
  const [leftOut, setLeftOut] = useState<Record<string, DeckCalendarLeftOut[]>>({});
  const [sources, setSources] = useState<DeckCalendarSources | null>(null);
  const reading = useRef<Promise<DeckCalendarSources> | null>(null);
  const asked = useRef(new Set<string>());

  const readSources = useCallback(() => {
    reading.current ??= apiClient.getDeckCalendarSources().then(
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
  }, []);

  const read = useCallback(async (key: string, calendar: DeckCalendar) => {
    asked.current.add(key);
    try {
      const found = await apiClient.previewDeckCalendar(calendar);
      setCalendars((current) => ({ ...current, [key]: found.events }));
      setLeftOut((current) => ({ ...current, [key]: found.leftOut }));
    } catch {
      // Someone else's calendar, not one's to set up: its events as they came with the deck.
    }
  }, []);

  const refs = useMemo(() => (document ? deckCalendarRefs(document) : []), [document]);
  const hasCalendar = document?.slides.some((slide) => slide.elements.some((element) => element.kind === "widget" && element.widget === "calendar")) ?? false;
  useEffect(() => {
    if (!editable) return;
    if (hasCalendar) readSources().catch(() => {});
    for (const { key, calendar } of refs) if (!asked.current.has(key)) void read(key, calendar);
  }, [editable, hasCalendar, refs, read, readSources]);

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
      await (event.kind === "organization" ? apiClient.updateOrganizationEvent(event.ownerId, event.eventId, { onScreens: true }) : apiClient.updateTeamEvent(event.ownerId, event.eventId, { onScreens: true }));
      asked.current.clear();
      await Promise.all(latest.current.map(({ key, calendar }) => read(key, calendar)));
    },
    [read],
  );
  const here = useMemo<CalendarsHere>(() => ({ sources, leftOut: (calendar) => leftOut[deckCalendarKey(calendar) ?? ""], showEvent }), [sources, leftOut, showEvent]);
  /** A deck opened, or saved by someone else: its calendars as they came with it, over those read before. */
  const opened = useCallback((next: DeckCalendars | undefined) => next && setCalendars((current) => ({ ...current, ...next })), []);
  /** A new calendar's: its deck's team's or organisation's, or the only one there is. */
  const startWith = useCallback(
    async (deck: Pick<DeckDetail, "ownerTeamId" | "ownerOrganizationId">): Promise<DeckCalendar> => {
      const found = await readSources().catch(() => null);
      if (!found) return {};
      const { ownerTeamId, ownerOrganizationId } = deck;
      if (ownerTeamId && found.teams.some((team) => team.id === ownerTeamId)) return { teamId: ownerTeamId };
      if (ownerOrganizationId && found.organizations.some((one) => one.id === ownerOrganizationId)) return { organizationId: ownerOrganizationId };
      if (found.organizations.length === 1) return { organizationId: found.organizations[0]!.id };
      return found.organizations.length === 0 && found.teams.length === 1 ? { teamId: found.teams[0]!.id } : {};
    },
    [readSources],
  );
  return { calendars, here, opened, startWith };
}

/** A deck only looked at, its calendars kept up to date while it's open: `read` gets it again. */
export function useCalendarsKept(deck: { calendars?: DeckCalendars }, read: () => Promise<{ calendars?: DeckCalendars }>): DeckCalendars | undefined {
  const [calendars, setCalendars] = useState(deck.calendars);
  const again = useRef(read);
  again.current = read;
  const some = Object.keys(deck.calendars ?? {}).length > 0;
  useEffect(() => {
    if (!some) return;
    // One that can't be read now is tried again the next time.
    const timer = setInterval(() => void again.current().then((next) => setCalendars(next.calendars), () => {}), CALENDARS_EVERY_MS);
    return () => clearInterval(timer);
  }, [some]);
  return calendars;
}
