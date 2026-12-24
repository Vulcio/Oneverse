import { deckCalendarDays, deckCalendarToday, localTime, type DeckCalendar, type DeckCalendarDay, type DeckCalendarEvent } from "@oneverse/core";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { calendarDayLabel, calendarEventEnd, calendarTime } from "../lib/calendar-words.js";

/** A list's text is never bigger than this share of its box's height, however few its events. */
const LIST_MOST = 11;
const WEEK_MOST = 7;

/**
 * A calendar on a slide (issue #650): the days it shows now, as a list or a
 * week's seven columns, its text as big as its box takes them unless it has a
 * size. `sample`: in the editor, where one with nothing to show says why.
 */
export function CalendarBody({ calendar, events, now, label, hour12, size, align, sample }: { calendar: DeckCalendar; events: readonly DeckCalendarEvent[] | undefined; now: number; label: string; hour12: boolean; size: number | undefined; align: "left" | "center" | "right"; sample: boolean }) {
  const { t, i18n } = useTranslation();
  const minute = Math.floor(now / 60_000);
  const days = useMemo(() => {
    const at = new Date(minute * 60_000);
    return deckCalendarDays(calendar, events ?? [], at, deckCalendarToday(at));
  }, [calendar, events, minute]);
  const today = deckCalendarToday(new Date(minute * 60_000));
  const chosen = !!(calendar.teamId || calendar.organizationId);
  // On a screen, one that isn't set up, or not read, shows nothing.
  if (!sample && (!chosen || !events)) return null;
  const week = calendar.layout === "week";
  const none = !chosen ? t("slidesApp.calendar.choose") : days.every((day) => day.events.length === 0) ? t("slidesApp.calendar.none") : null;
  const details = (event: DeckCalendarEvent) => [calendar.hidePlaces ? null : event.place, calendar.showTeams ? event.team : null].filter(Boolean).join(" · ");
  const time = (event: DeckCalendarEvent) => {
    if (calendar.hideTimes) return null;
    const end = calendarEventEnd(event, i18n.language);
    return `${calendarTime(localTime(event.startsAt, event.timeZone), hour12)}${end ? ` – ${end}` : ""}`;
  };
  const fontSize = size !== undefined ? size : week ? weekFit(days, details, !calendar.hideTimes, !!label) : listFit(days, details, !!label);
  const heading = label ? (
    <p className="mb-[0.9em] shrink-0 text-[0.8em] leading-none font-semibold tracking-wide uppercase opacity-70" data-testid="widget-label">
      {label}
    </p>
  ) : null;

  if (none && (!week || !chosen))
    return (
      <div className="absolute inset-0 flex flex-col justify-center p-[3cqmin]" style={{ textAlign: align, fontSize: "min(12cqh, 5cqw)" }} data-testid="widget-calendar" data-empty="">
        {heading}
        <p className="leading-tight opacity-70">{none}</p>
      </div>
    );
  if (week)
    return (
      <div className="absolute inset-0 flex flex-col p-[1cqw] text-left" style={{ fontSize }} data-testid="widget-calendar" data-layout="week">
        {heading}
        <div className="grid min-h-0 flex-1 grid-cols-7 gap-[1cqw]">
          {days.map((day) => (
            <div key={day.date} className="flex min-w-0 flex-col gap-[0.5em] overflow-hidden" data-date={day.date}>
              <p className="flex shrink-0 items-baseline justify-between gap-[0.3em] border-b-[0.08em] border-current pb-[0.25em] leading-none font-semibold" style={{ opacity: day.date === today ? 1 : 0.65 }}>
                <span className="truncate capitalize">{calendarDayLabel(day.date, "weekday", i18n.language)}</span>
                <span className="text-[1.3em]">{Number(day.date.slice(8))}</span>
              </p>
              {day.events.map((event) => (
                <div key={event.id} className="shrink-0 leading-[1.15]" style={{ opacity: event.over ? 0.45 : 1 }} data-testid="calendar-event">
                  {time(event) ? <p className="text-[0.85em] tabular-nums opacity-75">{time(event)}</p> : null}
                  <p className="line-clamp-3 font-semibold break-words">{event.title}</p>
                  {details(event) ? <p className="line-clamp-2 text-[0.8em] opacity-75">{details(event)}</p> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className="absolute inset-0 flex flex-col justify-center p-[1.5cqmin] text-left" style={{ fontSize }} data-testid="widget-calendar" data-layout="list">
      {heading}
      <div className="flex flex-col gap-[0.6em]">
        {days.map((day) => (
          <div key={day.date} className="grid grid-cols-[6.2em_minmax(0,1fr)] gap-x-[1em]" data-date={day.date}>
            <p className="leading-[1.2] font-semibold whitespace-nowrap opacity-75 first-letter:uppercase">{calendarDayLabel(day.date, "short", i18n.language)}</p>
            <div className="flex min-w-0 flex-col gap-[0.4em]">
              {day.events.map((event) => (
                <div key={event.id} className="leading-[1.2]" data-testid="calendar-event">
                  <p className="flex gap-[0.6em]">
                    {time(event) ? <span className="shrink-0 tabular-nums opacity-75">{time(event)}</span> : null}
                    <span className="truncate font-semibold">{event.title}</span>
                  </p>
                  {details(event) ? <p className="truncate text-[0.75em] opacity-75">{details(event)}</p> : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A list's text size: its lines' heights against its box's, and a line's width. */
function listFit(days: DeckCalendarDay[], details: (event: DeckCalendarEvent) => string, label: boolean): string {
  let height = label ? 1.6 : 0.1;
  let longest = 0;
  for (const day of days) {
    height += 0.6;
    for (const event of day.events) {
      height += 1.25 + (details(event) ? 0.95 : 0);
      longest = Math.max(longest, event.title.length);
    }
  }
  // The day and the time take about 10.5em, a letter a little over half of one; a very long title is cut short.
  return `min(${(95 / height).toFixed(2)}cqh, ${LIST_MOST}cqh, ${(97 / (10.5 + Math.min(longest, 34) * 0.58)).toFixed(2)}cqw)`;
}

/** A week's: its fullest column, its titles going over two or three lines. */
function weekFit(days: DeckCalendarDay[], details: (event: DeckCalendarEvent) => string, times: boolean, label: boolean): string {
  const letters = 11;
  const column = (day: DeckCalendarDay) => day.events.reduce((sum, event) => sum + 0.5 + (times ? 1 : 0) + Math.min(3, Math.ceil(event.title.length / letters)) * 1.15 + (details(event) ? Math.min(2, Math.ceil(details(event).length / 16)) * 0.95 : 0), 2.2);
  const height = Math.max(6, ...days.map(column)) + (label ? 1.6 : 0) + 0.4;
  return `min(${(100 / height).toFixed(2)}cqh, ${WEEK_MOST}cqh, 2.05cqw)`;
}
