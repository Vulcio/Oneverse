import { describe, expect, it } from "vite-plus/test";
import { emptyDeckDocument, type DeckDocument } from "../slides/index.js";
import { newScreenWidget } from "../screens/theme.js";
import { DeckCalendarSchema, deckCalendarByType, deckCalendarDays, deckCalendarKey, deckCalendarRefs, deckCalendarTurn, deckKeepCalendars, screenCalendarRefs, type DeckCalendar, type DeckCalendarEvent } from "../slides/calendar.js";

// Thursday 24 December 2026, 08:00 in UTC.
const now = new Date("2026-12-24T08:00:00Z");
const today = "2026-12-24";
const event = (title: string, date: string, hour = 10, days = 0): DeckCalendarEvent => {
  const startsAt = new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  return { id: `${title}-${date}`, date, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + days * 86_400_000 + 3_600_000).toISOString(), timeZone: "UTC", title, place: null, team: null };
};
const events = [
  event("January", "2027-01-10"),
  event("Monday", "2026-12-21"),
  event("Early", "2026-12-24", 6),
  event("Tonight", "2026-12-24", 18),
  event("Camp", "2026-12-23", 9, 3),
  event("Sunday", "2026-12-27"),
  event("New year", "2026-12-31"),
  event("Second", "2027-01-02"),
];
const shown = (calendar: DeckCalendar) => deckCalendarDays(calendar, events, now, today).map((day) => [day.date, ...day.events.map((one) => one.title)]);
const titles = (calendar: DeckCalendar) => shown(calendar).flatMap(([, ...rest]) => rest);

describe("the days a slide's calendar shows (issue #650)", () => {
  it("lists the next events, those over left out and one still on kept, five at most", () => {
    expect(shown({})).toEqual([["2026-12-23", "Camp"], ["2026-12-24", "Tonight"], ["2026-12-27", "Sunday"], ["2026-12-31", "New year"], ["2027-01-02", "Second"]]);
    expect(titles({ count: 2 })).toEqual(["Camp", "Tonight"]);
  });

  it("keeps to today, a week, the month or some days", () => {
    expect(titles({ when: "today" })).toEqual(["Camp", "Tonight"]);
    expect(titles({ when: "week" })).toEqual(["Camp", "Tonight", "Sunday"]);
    expect(titles({ when: "next-week" })).toEqual(["New year", "Second"]);
    expect(titles({ when: "month" })).toEqual(["Camp", "Tonight", "Sunday", "New year"]);
    expect(titles({ when: "days", days: 4 })).toEqual(["Camp", "Tonight", "Sunday"]);
    expect(titles({ when: "days", days: 3 })).toEqual(["Camp", "Tonight"]);
  });

  it("starts its weeks on the day chosen", () => {
    // From Sunday: this week ends on Saturday 26, the next has Sunday 27.
    expect(titles({ when: "week", weekStart: 0 })).toEqual(["Camp", "Tonight"]);
    expect(titles({ when: "next-week", weekStart: 0 })).toEqual(["Sunday", "New year", "Second"]);
  });

  it("lays a week out in seven days, those over told apart", () => {
    const week = deckCalendarDays({ layout: "week" }, events, now, today);
    expect(week.map((day) => day.date)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(week[0]!.events.map((one) => [one.title, one.over])).toEqual([["Monday", true]]);
    expect(week[3]!.events.map((one) => [one.title, one.over])).toEqual([["Early", true], ["Tonight", false]]);
    expect(deckCalendarDays({ layout: "week", when: "next-week" }, events, now, today)[0]!.date).toBe("2026-12-28");
  });
});

describe("a calendar by type of event (issue #291)", () => {
  it("puts each type's days under it, the soonest first and those without one last", () => {
    const youth = { id: "y", name: "Youth", color: "orange" as const };
    const service = { id: "s", name: "Service", color: null };
    const typed = [{ ...event("Quiz", "2026-12-26"), type: youth }, { ...event("Carols", "2026-12-24", 18), type: service }, { ...event("Sunday", "2026-12-27"), type: service }, event("Tea", "2026-12-25")];
    const groups = deckCalendarByType(deckCalendarDays({ byType: true }, typed, now, today));
    expect(groups.map((group) => [group.type?.name ?? null, ...group.days.map((day) => [day.date, ...day.events.map((one) => one.title)])])).toEqual([
      ["Service", ["2026-12-24", "Carols"], ["2026-12-27", "Sunday"]],
      ["Youth", ["2026-12-26", "Quiz"]],
      [null, ["2026-12-25", "Tea"]],
    ]);
  });
});

describe("whose events a calendar reads", () => {
  it("finds those of screens' templates, each once", () => {
    const place = { x: 0, y: 0, w: 4, h: 4 };
    const calendar = (id: string, calendar?: DeckCalendar) => newScreenWidget("calendar", place, id, { options: { calendar } });
    const grid = { widgets: [newScreenWidget("clock", place, "c"), calendar("a", { teamId: "t" }), calendar("b", { teamId: "t", layout: "ticker" }), calendar("d")] };
    expect(screenCalendarRefs([{ grid }, null, { grid: null }, { grid: { widgets: [calendar("e", { organizationId: "o" })] } }]).map((ref) => ref.key)).toEqual(["team:t|own", "organization:o|own"]);
  });

  it("reads once for calendars that differ only in what they pick", () => {
    expect(deckCalendarKey({})).toBeNull();
    expect(deckCalendarKey({ teamId: "a", when: "week" })).toBe(deckCalendarKey({ teamId: "a", organizationId: "o", count: 3 }));
    expect(deckCalendarKey({ teamId: "a", subTeams: true })).not.toBe(deckCalendarKey({ teamId: "a" }));
    expect(deckCalendarKey({ organizationId: "o", typeIds: ["y", "x", "x"] })).toBe(deckCalendarKey({ organizationId: "o", typeIds: ["x", "y"] }));
  });

  it("finds a deck's, and empties those that aren't one's to show", () => {
    const calendar = (id: string, calendar: DeckCalendar) => ({ id, kind: "widget" as const, widget: "calendar" as const, x: 0, y: 0, w: 100, h: 100, options: { calendar } });
    const deck = { ...emptyDeckDocument(), slides: [{ id: "sld_a", elements: [calendar("el_a", { teamId: "mine" }), calendar("el_b", { teamId: "theirs", typeIds: ["t"], when: "week" }), calendar("el_c", { teamId: "mine", count: 2 })] }] } as unknown as DeckDocument;
    expect(deckCalendarRefs(deck).map((ref) => ref.calendar.teamId)).toEqual(["mine", "theirs"]);
    const kept = deckKeepCalendars(deck, (one) => one.teamId === "mine");
    expect(kept.slides[0]!.elements.map((element) => element.kind === "widget" && element.options.calendar)).toEqual([{ teamId: "mine" }, { when: "week" }, { teamId: "mine", count: 2 }]);
  });

  it("goes through its events by the clock, one at a time", () => {
    const turn = (seconds: number | undefined, at: number) => deckCalendarTurn(["a", "b", "c"], seconds, at * 1000);
    expect(turn(5, 0)).toEqual({ event: "a", next: "b" });
    expect(turn(5, 14.9)).toEqual({ event: "c", next: "a" });
    expect(turn(5, 15)).toEqual({ event: "a", next: "b" });
    expect(turn(undefined, 10)).toEqual({ event: "b", next: "c" });
    expect(deckCalendarTurn([], 5, 0)).toBeNull();
    expect(DeckCalendarSchema.safeParse({ teamId: "a", layout: "one", seconds: 2 }).success).toBe(false);
  });

  it("refuses what it doesn't know", () => {
    expect(DeckCalendarSchema.safeParse({ teamId: "a", when: "someday" }).success).toBe(false);
    expect(DeckCalendarSchema.safeParse({ teamId: "a", rehearsals: true }).success).toBe(false);
    expect(DeckCalendarSchema.safeParse({ teamId: "a", days: 0 }).success).toBe(false);
  });
});
