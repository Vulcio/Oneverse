import { addDays } from "@oneverse/core";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("@oneverse/db", () => ({ prisma: {}, Prisma: {} }));
const { calendarsSeen, DeckCalendarsService } = await import("./deck-calendars.service.js");

const today = new Date().toISOString().slice(0, 10);
const day = (days: number) => new Date(`${addDays(today, days)}T00:00:00Z`);

/** A team's event as the database gives it, with what the calendar reads. */
function event(id: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    teamId: "team_youth",
    title: `Event ${id}`,
    date: day(3),
    startTime: "18:00",
    durationMinutes: 60,
    timeZone: "UTC",
    repeatEveryWeeks: null,
    repeatUntil: null,
    onScreens: true,
    place: "Main hall",
    rooms: [],
    dates: [],
    team: { id: "team_youth", name: "Youth" },
    type: null,
    typeId: null,
    location: null,
    organizationEvent: null,
    pictureStorageKey: null,
    pictureUse: null,
    ...fields,
  };
}

const orgEvent = (shown: boolean) => ({ id: "orgev_1", onScreens: shown, typeId: "type_big", type: { id: "type_big", name: "Celebration", color: "blue", pictureStorageKey: null, pictureUse: null }, pictureStorageKey: null, pictureUse: null, hostUserId: "user_host", organization: { id: "org_1", name: "Church" } });

/** A fake database: the events a calendar finds, who's in which team and organisation. */
function service(rows: ReturnType<typeof event>[], memberships: { teams?: { teamId: string; role: string }[]; organizations?: { organizationId: string; role: string }[]; teamOrg?: Record<string, string> } = { teams: [{ teamId: "team_youth", role: "MEMBER" }] }) {
  const findMany = vi.fn(async () => rows);
  const client = {
    teamEvent: { findMany },
    teamMembership: { findMany: async () => memberships.teams ?? [] },
    organizationMembership: { findMany: async () => memberships.organizations ?? [] },
    team: {
      findMany: async ({ where }: { where: { parentId?: { in: string[] } } }) => (where.parentId?.in.includes("team_youth") ? [{ id: "team_kids" }] : (memberships.teams ?? []).map((one) => ({ id: one.teamId }))),
      findUnique: async ({ where }: { where: { id: string } }) => ({ organizationId: memberships.teamOrg?.[where.id] ?? null }),
    },
  };
  return { calendars: new DeckCalendarsService({ client } as never), findMany };
}

const viewer = { id: "user_1", isGlobalAdmin: false };

describe("calendars on slides and screens (issues #650, #291)", () => {
  it("shows only coming events marked for screens, their place unless it's a home, the team's name", async () => {
    const { calendars } = service([event("a"), event("b", { onScreens: false }), event("c", { date: day(-30) }), event("d", { location: { home: true }, title: "At Ana's" })]);
    const { events } = await calendars.preview(viewer, { teamId: "team_youth" });
    expect(events.map((one) => one.title)).toEqual(["Event a", "At Ana's"]);
    expect(events[0]).toMatchObject({ id: `a-${addDays(today, 3)}`, place: "Main hall", team: "Youth", timeZone: "UTC" });
    expect(events[1]!.place).toBeNull();
  });

  it("names an organisation's event once, whatever teams it needs, as the organisation's, with its type", async () => {
    const parts = ["team_youth", "team_kids"].map((teamId, n) => event(`part${n}`, { teamId, organizationEvent: orgEvent(true), onScreens: false }));
    const { calendars } = service(parts, { organizations: [{ organizationId: "org_1", role: "MEMBER" }] });
    const { events } = await calendars.preview(viewer, { organizationId: "org_1" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: `orgev_1-${addDays(today, 3)}`, team: null, type: { id: "type_big", name: "Celebration", color: "blue" } });
  });

  it("leaves out a cancelled date, and gives a date its own title", async () => {
    const weekly = { repeatEveryWeeks: 1, repeatUntil: null };
    const dates = [
      { date: day(3), cancelled: true, startTime: null, title: null, movedFrom: null, series: null, pictureStorageKey: null, pictureUse: null, id: "d1" },
      { date: day(10), cancelled: false, startTime: null, title: "Easter", movedFrom: null, series: null, pictureStorageKey: null, pictureUse: null, id: "d2" },
    ];
    const { calendars } = service([event("w", { ...weekly, dates })]);
    const { events } = await calendars.preview(viewer, { teamId: "team_youth" });
    expect(events.slice(0, 2).map((one) => [one.date, one.title])).toEqual([
      [addDays(today, 10), "Easter"],
      [addDays(today, 17), "Event w"],
    ]);
  });

  it("filters by type: an organisation's event by its own type, a team's by its", async () => {
    const { calendars } = service([event("t1", { typeId: "type_night" }), event("t2", { typeId: "type_other" }), event("t3", { typeId: null, organizationEvent: orgEvent(true) })]);
    const { events } = await calendars.preview(viewer, { teamId: "team_youth", typeIds: ["type_night", "type_big"] });
    expect(events.map((one) => one.id.split("-")[0])).toEqual(["t1", "orgev_1"]);
  });

  it("reads a team with the teams under it, never a rehearsal", async () => {
    const { calendars, findMany } = service([], { teams: [{ teamId: "team_youth", role: "MEMBER" }] });
    await calendars.preview(viewer, { teamId: "team_youth", subTeams: true });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [{ teamId: { in: ["team_youth", "team_kids"] } }, { rehearsalForId: null }] } }));
  });

  it("tells who sets it up what's left out, and whether they may mark it", async () => {
    const rows = [event("hidden", { onScreens: false }), event("orgpart", { onScreens: false, organizationEvent: orgEvent(false) })];
    const member = service(rows, { teams: [{ teamId: "team_youth", role: "MEMBER" }] });
    expect((await member.calendars.preview(viewer, { teamId: "team_youth" })).leftOut).toEqual([
      { kind: "team", ownerId: "team_youth", eventId: "hidden", title: "Event hidden", owner: "Youth", canShow: false },
      { kind: "organization", ownerId: "org_1", eventId: "orgev_1", title: "Event orgpart", owner: "Church", canShow: false },
    ]);
    // The organisation's admins may mark both.
    const admin = service(rows, { teams: [{ teamId: "team_youth", role: "MEMBER" }], organizations: [{ organizationId: "org_1", role: "ADMIN" }], teamOrg: { team_youth: "org_1" } });
    expect((await admin.calendars.preview(viewer, { teamId: "team_youth" })).leftOut.map((one) => one.canShow)).toEqual([true, true]);
  });

  it("refuses a calendar that isn't theirs, and has nothing without an owner", async () => {
    const { calendars } = service([event("a")], { teams: [{ teamId: "team_youth", role: "MEMBER" }] });
    await expect(calendars.preview(viewer, { teamId: "team_other" })).rejects.toThrow("Calendar not found");
    expect(await calendars.preview(viewer, {})).toEqual({ events: [], leftOut: [] });
  });
});

describe("calendarsSeen", () => {
  const db = { team: { findMany: async () => [{ id: "team_youth" }] }, organizationMembership: { findMany: async () => [{ organizationId: "org_1" }] } };
  it("lets someone use their teams' and organisations' calendars, a global admin any", async () => {
    const seen = await calendarsSeen(db as never, viewer);
    expect([seen({ teamId: "team_youth" }), seen({ organizationId: "org_1" }), seen({ teamId: "team_x" }), seen({})]).toEqual([true, true, false, true]);
    expect((await calendarsSeen(db as never, { id: "user_2", isGlobalAdmin: true }))({ teamId: "team_x" })).toBe(true);
  });
});
