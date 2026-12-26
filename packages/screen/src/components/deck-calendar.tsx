import { deckCalendarByType, deckCalendarDays, deckCalendarTurn, deckCalendarToday, ENTITY_COLOR_HEX, localTime, type DeckCalendar, type DeckCalendarDay, type DeckCalendarEvent, type EventPicture } from "@oneverse/core";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { calendarDayLabel, calendarEventEnd, calendarTime } from "../lib/calendar-words.js";

/** A list's text is never bigger than this share of its box's height, however few its events. */
const LIST_MOST = 11;
const WEEK_MOST = 7;
/** How far a line of coming events goes in a second, in widths of a letter M: read without hurry from the back of a room. */
const TICKER_EMS_PER_S = 2.6;

/**
 * A calendar on a slide (issue #650) or a screen (issue #291): the days it
 * shows now, as a list, a week's seven columns a line going by, or one event at a time, its text as
 * big as its box takes them unless it has a `size` (CSS). `sample`: in the
 * editor, where one with nothing to show says why. `still`: only looked at,
 * so its line stands.
 */
export function CalendarBody({ calendar, events, now, label, hour12, size, align, sample, still = false }: { calendar: DeckCalendar; events: readonly DeckCalendarEvent[] | undefined; now: number; label: string; hour12: boolean; size: string | undefined; align: "left" | "center" | "right"; sample: boolean; still?: boolean }) {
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
  const { layout = "list" } = calendar;
  const week = layout === "week";
  const groups = layout === "list" && calendar.byType ? deckCalendarByType(days) : null;
  const named = !!groups?.some((group) => group.type);
  // Its types' colours (issue #291): a bar beside each event, unless its type's name carries it.
  const coloured = !named && days.some((day) => day.events.some((event) => event.type?.color));
  const none = !chosen ? t("slidesApp.calendar.choose") : days.every((day) => day.events.length === 0) ? t("slidesApp.calendar.none") : null;
  const details = (event: DeckCalendarEvent) => [calendar.hidePlaces ? null : event.place, calendar.showTeams ? event.team : null].filter(Boolean).join(" · ");
  const time = (event: DeckCalendarEvent) => {
    if (calendar.hideTimes) return null;
    const end = calendarEventEnd(event, i18n.language);
    return `${calendarTime(localTime(event.startsAt, event.timeZone), hour12)}${end ? ` – ${end}` : ""}`;
  };
  // Small ones beside a list's events (issue #947).
  const pictures = layout === "list" && !!calendar.pictures;
  const fontSize = size ?? (layout === "one" ? "max(min(9cqh, 4cqw), min(4cqh, 7cqw))" : layout === "ticker" ? "min(46cqh, 12cqw)" : week ? weekFit(days, details, !calendar.hideTimes, !!label) : listFit(groups?.flatMap((group) => group.days) ?? days, details, !!label, named ? groups!.length : 0, pictures));
  const heading = label ? (
    <p className="mb-[0.9em] shrink-0 text-[0.8em] leading-none font-semibold tracking-wide uppercase opacity-70" data-testid="widget-label">
      {label}
    </p>
  ) : null;

  if (none && (!week || !chosen))
    // A band at the bottom of a screen isn't tall enough for two lines, and says nothing when nothing's coming.
    return layout === "ticker" && !sample ? null : (
      <div className="absolute inset-0 flex flex-col justify-center p-[3cqmin]" style={{ textAlign: align, fontSize: "min(12cqh, 5cqw)" }} data-testid="widget-calendar" data-empty="">
        {heading}
        <p className="leading-tight opacity-70">{none}</p>
      </div>
    );
  if (layout === "ticker")
    return (
      <Ticker label={label} fontSize={fontSize} still={still}>
        {days.flatMap((day) =>
          day.events.map((event) => (
            <span key={event.id} className="flex shrink-0 items-center gap-[0.45em]" data-testid="calendar-event">
              {coloured ? <span className="h-[0.8em] w-[0.2em] shrink-0 rounded-full" style={{ background: colorOf(event) }} data-color={event.type?.color ?? undefined} aria-hidden /> : null}
              <span className="opacity-75 first-letter:uppercase">{[calendarDayLabel(day.date, "short", i18n.language), time(event)].filter(Boolean).join(" ")}</span>
              <span className="font-semibold">{event.title}</span>
              {details(event) ? <span className="opacity-75">{details(event)}</span> : null}
            </span>
          )),
        )}
      </Ticker>
    );
  if (layout === "one") {
    const turn = deckCalendarTurn(days.flatMap((day) => day.events), calendar.seconds, still ? 0 : now);
    if (turn)
      return (
        <div className="absolute inset-0 flex flex-col p-[3cqmin]" style={{ fontSize }} data-testid="widget-calendar" data-layout="one">
          {heading}
          <OneEvent key={turn.event.id} event={turn.event} day={calendarDayLabel(turn.event.date, "long", i18n.language)} time={time(turn.event)} details={details(turn.event)} align={align} />
          {/* The next one's picture, there when its turn comes. */}
          {!still && turn.next.picture ? <img src={turn.next.picture.large} alt="" className="hidden" /> : null}
        </div>
      );
  }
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
                <div key={event.id} className={cn("shrink-0 leading-[1.15]", coloured && "border-l-[0.2em] pl-[0.4em]")} style={{ opacity: event.over ? 0.45 : 1, borderColor: colorOf(event) }} data-color={event.type?.color ?? undefined} data-testid="calendar-event">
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
  const dayRow = (day: DeckCalendarDay) => (
    <div key={day.date} className="grid grid-cols-[6.2em_minmax(0,1fr)] gap-x-[1em]" data-date={day.date}>
      <p className="leading-[1.2] font-semibold whitespace-nowrap opacity-75 first-letter:uppercase">{calendarDayLabel(day.date, "short", i18n.language)}</p>
      <div className="flex min-w-0 flex-col gap-[0.4em]">
        {day.events.map((event) => (
          <div key={event.id} className={cn("leading-[1.2]", pictures && "flex items-center gap-[0.6em]", coloured && "border-l-[0.25em] pl-[0.6em]")} style={{ borderColor: colorOf(event) }} data-color={event.type?.color ?? undefined} data-testid="calendar-event">
            {pictures ? <SmallPicture event={event} /> : null}
            <div className="min-w-0">
              <p className="flex gap-[0.6em]">
                {time(event) ? <span className="shrink-0 tabular-nums opacity-75">{time(event)}</span> : null}
                <span className="truncate font-semibold">{event.title}</span>
              </p>
              {details(event) ? <p className="truncate text-[0.75em] opacity-75">{details(event)}</p> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div className="absolute inset-0 flex flex-col justify-center p-[1.5cqmin] text-left" style={{ fontSize }} data-testid="widget-calendar" data-layout="list">
      {heading}
      <div className={cn("flex flex-col", named ? "gap-[1.05em]" : "gap-[0.6em]")}>
        {named
          ? groups!.map(({ type, days: under }) => (
              <div key={type?.id ?? ""} className="flex flex-col gap-[0.6em]" data-testid="calendar-type-group" data-type={type?.name ?? ""}>
                <p className="flex items-center gap-[0.5em] text-[0.85em] leading-none font-semibold" data-color={type?.color ?? undefined}>
                  <span className="h-[0.9em] w-[0.25em] shrink-0 rounded-full bg-current" style={{ background: type?.color ? ENTITY_COLOR_HEX[type.color] : undefined }} aria-hidden />
                  <span className="truncate">{type?.name ?? t("slidesApp.calendar.noType")}</span>
                </p>
                {under.map(dayRow)}
              </div>
            ))
          : days.map(dayRow)}
      </div>
    </div>
  );
}

const colorOf = (event: DeckCalendarEvent) => (event.type?.color ? ENTITY_COLOR_HEX[event.type.color] : "transparent");

/** An event's picture (issue #947) beside it in a list; without one, or without a network, a square of its type's colour keeps the words in line. */
function SmallPicture({ event }: { event: DeckCalendarEvent }) {
  const [failed, setFailed] = useState<string | null>(null);
  const { picture } = event;
  const box = "size-[2.3em] shrink-0 rounded-[0.3em]";
  if (!picture || failed === picture.small) return <span className={cn(box, "opacity-25")} style={{ background: event.type?.color ? ENTITY_COLOR_HEX[event.type.color] : "currentColor" }} aria-hidden />;
  return <img src={picture.small} alt="" className={cn(box, "object-cover")} style={{ objectPosition: focusOf(picture) }} onError={() => setFailed(picture.small)} data-testid="calendar-picture" />;
}

const focusOf = ({ focus }: EventPicture) => (focus ? `${focus.x * 100}% ${focus.y * 100}%` : undefined);

/** One event with its picture whole beside it (issue #947): a poster's own words stay readable. */
function OneEvent({ event, day, time, details, align }: { event: DeckCalendarEvent; day: string; time: string | null; details: string; align: "left" | "center" | "right" }) {
  const [failed, setFailed] = useState(false);
  const picture = failed ? null : event.picture;
  return (
    <div className="calendar-one flex min-h-0 flex-1 gap-[1.2em]" data-testid="calendar-event" data-color={event.type?.color ?? undefined}>
      {picture ? (
        <div className="relative min-h-0 min-w-0 flex-[1.2]">
          <img src={picture.large} alt="" className="absolute inset-0 size-full object-contain" style={{ objectPosition: "var(--picture-at, center)" }} onError={() => setFailed(true)} data-testid="calendar-picture" />
        </div>
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-center gap-[0.5em] leading-[1.15]" style={{ textAlign: picture ? "left" : align }}>
        <p className="flex flex-wrap gap-x-[0.6em] text-[0.9em] opacity-80">
          <span className="first-letter:uppercase">{day}</span>
          {time ? <span className="font-semibold whitespace-nowrap">{time}</span> : null}
        </p>
        <p className="line-clamp-4 text-[1.7em] leading-[1.1] font-semibold break-words">{event.title}</p>
        {details ? <p className="line-clamp-2 opacity-80">{details}</p> : null}
        {event.type?.color ? <span className="mt-[0.3em] h-[0.2em] w-[3em] shrink-0 rounded-full" style={{ background: colorOf(event), alignSelf: picture || align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center" }} aria-hidden /> : null}
      </div>
    </div>
  );
}

/**
 * The coming events on one line going by without end (issue #291), for a band
 * along the bottom of a screen: twice over, so the second takes the first's
 * place, at a speed read from its own length. With less movement asked of the
 * device, or only looked at, it stands.
 */
function Ticker({ label, fontSize, still, children }: { label: string; fontSize: string; still: boolean; children: ReactNode }) {
  const line = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = line.current;
    if (!element || still) return;
    const measure = () => setSeconds(Math.max(4, Math.round(element.offsetWidth / (parseFloat(getComputedStyle(element).fontSize) * TICKER_EMS_PER_S))));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [still]);
  return (
    <div className="absolute inset-0 flex items-center gap-[0.8em] px-[0.6em] text-left leading-none whitespace-nowrap" style={{ fontSize }} data-testid="widget-calendar" data-layout="ticker">
      {label ? (
        <p className="shrink-0 text-[0.8em] font-semibold tracking-wide uppercase opacity-70" data-testid="widget-label">
          {label}
        </p>
      ) : null}
      <div className="min-w-0 flex-1 overflow-hidden py-[0.2em]">
        <div className="calendar-ticker flex w-max min-w-[200%]" style={seconds && !still ? { animationDuration: `${seconds}s` } : { animation: "none" }} data-seconds={seconds ?? undefined}>
          <div ref={line} className="flex min-w-1/2 shrink-0 items-center gap-[1.8em] pr-[1.8em]">
            {children}
          </div>
          <div className="flex min-w-1/2 shrink-0 items-center gap-[1.8em] pr-[1.8em]" aria-hidden data-again="">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A list's text size, with so many types' names over its events: its lines' heights against its box's, and a line's width. */
function listFit(days: DeckCalendarDay[], details: (event: DeckCalendarEvent) => string, label: boolean, types: number, pictures: boolean): string {
  let height = (label ? 1.6 : 0.1) + types * 1.95;
  let longest = 0;
  for (const day of days) {
    height += 0.6;
    for (const event of day.events) {
      height += Math.max(1.25 + (details(event) ? 0.95 : 0), pictures ? 2.7 : 0);
      longest = Math.max(longest, event.title.length);
    }
  }
  // The day and the time take about 10.5em, a letter a little over half of one; a very long title is cut short.
  return `min(${(95 / height).toFixed(2)}cqh, ${LIST_MOST}cqh, ${(97 / ((pictures ? 13.4 : 10.5) + Math.min(longest, 34) * 0.58)).toFixed(2)}cqw)`;
}

/** A week's: its fullest column, its titles going over two or three lines. */
function weekFit(days: DeckCalendarDay[], details: (event: DeckCalendarEvent) => string, times: boolean, label: boolean): string {
  const letters = 11;
  const column = (day: DeckCalendarDay) => day.events.reduce((sum, event) => sum + 0.5 + (times ? 1 : 0) + Math.min(3, Math.ceil(event.title.length / letters)) * 1.15 + (details(event) ? Math.min(2, Math.ceil(details(event).length / 16)) * 0.95 : 0), 2.2);
  const height = Math.max(6, ...days.map(column)) + (label ? 1.6 : 0) + 0.4;
  return `min(${(100 / height).toFixed(2)}cqh, ${WEEK_MOST}cqh, 2.05cqw)`;
}
