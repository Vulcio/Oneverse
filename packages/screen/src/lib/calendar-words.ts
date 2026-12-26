import { deckCalendarDays, deckCalendarToday, localDate, localTime, type DeckCalendar, type DeckCalendarEvent } from "@oneverse/core";

/** A day as a calendar on a slide writes it (issue #650): "Sun 3 Jan", a week's column, "Sun", or one event at a time, "Sunday 3 January". */
export function calendarDayLabel(date: string, form: "short" | "weekday" | "long", language: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(language, { timeZone: "UTC", weekday: form === "long" ? "long" : "short", ...(form !== "weekday" && { day: "numeric", month: form }) });
}

/** "18:30", or "6:30 PM". */
export function calendarTime(time: string, hour12: boolean): string {
  if (!hour12) return time;
  const [hours, minutes] = time.split(":") as [string, string];
  return `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) < 12 ? "AM" : "PM"}`;
}

/** The day an event of several days ends on; null for one over by the next morning. */
export function calendarEventEnd(event: DeckCalendarEvent, language: string): string | null {
  const end = localDate(event.endsAt, event.timeZone);
  return end !== event.date && Date.parse(event.endsAt) - Date.parse(event.startsAt) > 18 * 3_600_000 ? calendarDayLabel(end, "short", language) : null;
}

/** A calendar in words, a line an event: a PowerPoint's, as it is now. */
export function calendarLines(calendar: DeckCalendar, events: readonly DeckCalendarEvent[], now: Date, language: string, hour12: boolean): string[] {
  return deckCalendarDays(calendar, events, now, deckCalendarToday(now)).flatMap((day) =>
    day.events.map((event) => [calendarDayLabel(day.date, "short", language), calendar.hideTimes ? null : calendarTime(localTime(event.startsAt, event.timeZone), hour12), event.title, calendar.hidePlaces ? null : event.place, calendar.showTeams ? event.team : null].filter(Boolean).join(" · ")),
  );
}
