import { deckCalendarRefs, type DeckCalendars, type DeckDocument } from "@oneverse/core";
import { CALENDARS_EVERY_MS, useCalendars } from "@oneverse/planning/calendars";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiClient } from "#/lib/api-client";

/** The calendars on a deck's slides as it's edited (issue #650). */
export function useDeckCalendars(document: DeckDocument | null, editable: boolean) {
  const refs = useMemo(() => (document ? deckCalendarRefs(document) : []), [document]);
  const choosing = document?.slides.some((slide) => slide.elements.some((element) => element.kind === "widget" && element.widget === "calendar")) ?? false;
  return useCalendars(apiClient, refs, { editable, choosing });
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
