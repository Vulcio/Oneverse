import { DECK_WIDGET_SECONDS, deckCalendarKey, deckCalendarOf, deckScreenWidget, deckTimerStill, type DeckCalendars, type DeckWidget } from "@oneverse/core";
import { createContext, useContext, useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { CalendarBody } from "./deck-calendar.js";
import { useNow, WidgetBody, type StageLive } from "./screen-widgets.js";

/**
 * What the slides drawn inside read of what's going on (issue #911): the
 * set's next item, the operator's timers, when each slide came up. Null, on
 * a slide that's only looked at (the editor, a thumbnail, an operator's
 * tile): its timers stand still. "print": on paper, so an hour counted to is
 * written instead.
 */
export const DeckLiveHere = createContext<StageLive | "print" | null>(null);

const WEIGHT = 600;

/**
 * A widget on a slide (issue #911), drawn as a screen template's
 * (`WidgetBody`) in the element's box and look. `sample`: in the editor, one
 * with nothing to show yet shows what it would look like.
 */
export function DeckWidgetElement({ element, slideId, place, text, color, sample, calendars }: { element: DeckWidget; slideId: string; place: CSSProperties; text: CSSProperties; color: (value: string | undefined) => string | undefined; sample: boolean; /** Its deck's calendars' events (issue #650). */ calendars?: DeckCalendars }) {
  const { t } = useTranslation();
  const here = useContext(DeckLiveHere);
  const now = useNow(here !== "print");
  // A calendar isn't one of the templates' widgets: a clock stands for it, not drawn.
  const calendar = useMemo(() => deckCalendarOf(element), [element]);
  const widget = useMemo(() => deckScreenWidget(calendar ? { ...element, widget: "clock" } : element), [element, calendar]);
  const timer = element.widget === "countdown" || element.widget === "count-up";
  const written = here === "print" && timer ? deckTimerStill(element) : null;
  const live = useMemo<StageLive>(() => {
    // One not come up yet (the next slide, in the presenter's view) hasn't started counting.
    if (here && here !== "print") return { ...here, itemStartedAt: here.slideStarts ? (here.slideStarts[slideId] ?? null) : here.itemStartedAt };
    return {
      preview: sample,
      operator: sample ? { kind: element.widget === "count-up" ? "count-up" : "countdown", duration: DECK_WIDGET_SECONDS, startedAt: null, elapsed: 0 } : null,
      nextItem: sample ? { title: t("screens.widgetSample.nextTitle") } : null,
    };
  }, [here, slideId, sample, element.widget, t]);
  // The operator's timer by its name isn't there to be sampled: the sample stands for it.
  const shown = useMemo(() => (sample && widget.options.timer ? { ...widget, options: { ...widget.options, timer: "" } } : widget), [sample, widget]);
  // Nothing to write on paper for the operator's timer.
  if (here === "print" && timer && written === null) return null;
  return (
    <div
      style={{ ...place, containerType: "size", overflow: "hidden", background: color(element.fill), borderRadius: element.radius, color: color(element.color), textAlign: element.align, ...text }}
      data-element="widget"
      data-widget={element.widget}
    >
      {calendar ? (
        now === null ? null : <CalendarBody calendar={calendar} events={calendars?.[deckCalendarKey(calendar) ?? ""]} now={now} label={element.options.label?.trim() ?? ""} hour12={element.options.format === "12h"} size={element.size === undefined ? undefined : `${element.size}px`} align={element.align ?? "left"} sample={sample} still={here === null || here === "print"} />
      ) : written !== null ? (
        <WidgetBody {...NOTHING} widget={{ ...shown, kind: "text", options: { ...shown.options, text: written } }} live={{}} now={now} />
      ) : (
        // Not come up, only looked at: a time counted from its slide coming up stands at its start.
        <WidgetBody {...NOTHING} theme={{ text: { weight: Number(text.fontWeight) || WEIGHT, upperCase: false } }} widget={shown} live={live.itemStartedAt == null ? { ...live, itemStartedAt: now } : live} now={now} />
      )}
    </div>
  );
}

/** What a template's widgets read of a song: not a slide's. */
const NOTHING = { theme: { text: { weight: WEIGHT, upperCase: false } }, slides: null, index: 0, words: null, deck: null };
