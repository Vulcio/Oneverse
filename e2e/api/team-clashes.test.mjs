// Teams that clash (issue #949): an organisation's event says which of its
// teams one person can't serve in the same day. Someone on one of them
// can't join, lead, take or be offered a place in the other that day; an
// admin is warned, and may put them on both anyway. An event type keeps
// the clashes for the events made from it.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Clash admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Clash planner");
const kidsAdmin = await user("Clash kids admin");
const anna = await user("Clash anna");
const ben = await user("Clash ben");
const carl = await user("Clash carl");
for (const who of [anna, ben, carl]) sql(`update "User" set instruments='{DRUMS}' where id='${who.id}'`);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Clash church ${stamp}` })).body;
  const group = async (name) => (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}` })).body;
  const [worship, kids, welcome] = [await group("Worship"), await group("Kids"), await group("Welcome")];
  let n = 0;
  const join = (who, team, role = "MEMBER") => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omc${++n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmc${n}${stamp}', '${team.id}', '${who.id}', '${role}', now(), now())`);
  };
  for (const team of [worship, kids, welcome]) for (const who of [anna, ben, carl]) join(who, team);
  join(kidsAdmin, kids, "ADMIN");

  // A week apart, twice: only the same day clashes.
  const date = plus(5);
  const next = plus(12);
  const drums = [{ part: "DRUMS", count: 2, openTo: [] }];
  const needs = [
    { teamId: worship.id, parts: drums.map((part) => ({ ...part, openTo: [worship.id] })), clashesWith: [kids.id, "gone"] },
    { teamId: kids.id, parts: [{ part: "DRUMS", count: 2, openTo: [kids.id] }] },
    { teamId: welcome.id, parts: [] },
  ];
  let r = await call(planner, "POST", `/organizations/${org.id}/events`, { title: "Sunday", date, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1, until: plus(20) }, hostUserId: planner.id, needs });
  const made = r.body;
  const need = (event, team) => event.needs.find((one) => one.teamId === team.id);
  check("said on one team, it holds for both; a team it doesn't need is dropped", r.status === 201 && need(made, worship).clashesWith.join() === kids.id && need(made, kids).clashesWith.join() === worship.id && need(made, welcome).clashesWith.length === 0, JSON.stringify(r.body));
  r = await call(planner, "PATCH", `/organizations/${org.id}/events/${made.id}`, { title: "Sunday service" });
  check("…kept when something else changes", need(r.body, kids).clashesWith.join() === worship.id, JSON.stringify(r.body.needs));

  const base = (team, day = date) => `/teams/${team.id}/events/${need(made, team).teamEventId}/dates/${day}`;
  const dateAs = async (who, team, day = date) => (await call(who, "GET", `/teams/${team.id}/event-dates?from=${day}&to=${day}`)).body.find((one) => one.eventId === need(made, team).teamEventId);
  const mineAs = async (who, team, day = date) => (await call(who, "GET", `/users/me/event-dates?from=${day}&to=${day}`)).body.find((one) => one.eventId === need(made, team).teamEventId);
  const openAs = async (who, team, day = date) => (await call(who, "GET", `/users/me/open-places?from=${day}&to=${day}`)).body.filter((one) => one.eventId === need(made, team).teamEventId);
  const place = (team, day = date) => ({ teamId: team.id, eventId: need(made, team).teamEventId, date: day, part: "DRUMS" });

  // --- the person themselves
  check("before: Kids is open to Anna", (await mineAs(anna, kids)).clash === null && (await openAs(anna, kids)).length > 0, JSON.stringify(await openAs(anna, kids)));
  r = await call(anna, "PUT", `${base(worship)}/answer`, { answer: "AVAILABLE" });
  check("Anna joins Worship", r.status === 200, JSON.stringify(r.body));
  let seen = await mineAs(anna, kids);
  check("…Kids says why she can't, on her calendar", seen.clash === worship.name && seen.volunteerOptions.length === 0, JSON.stringify([seen.clash, seen.volunteerOptions]));
  seen = await dateAs(anna, kids);
  check("…and on the team's", seen.clash === worship.name && seen.volunteerOptions.length === 0, JSON.stringify([seen.clash, seen.volunteerOptions]));
  check("…its places aren't among her open places", (await openAs(anna, kids)).length === 0);
  r = await call(anna, "PUT", `${base(kids)}/answer`, { answer: "AVAILABLE", anyway: true });
  check("…joining is refused, whatever she sends", r.status === 409 && r.body.code === "TEAMS_CLASH" && r.body.team === worship.name, JSON.stringify(r.body));
  r = await call(anna, "POST", "/users/me/open-places", place(kids));
  check("…taking a place too", r.status === 409 && r.body.code === "TEAMS_CLASH", JSON.stringify(r.body));
  r = await call(anna, "PUT", `${base(kids)}/answer`, { answer: "UNAVAILABLE" });
  check("…saying she can't isn't", r.status === 200, JSON.stringify(r.body));
  await call(anna, "DELETE", `${base(kids)}/answer`);
  r = await call(anna, "PUT", `${base(welcome)}/answer`, { answer: "AVAILABLE" });
  check("a team that doesn't clash: both", r.status === 200, JSON.stringify(r.body));
  r = await call(anna, "PUT", `${base(kids, next)}/answer`, { answer: "AVAILABLE" });
  check("another day: no clash", r.status === 200 && (await mineAs(anna, worship, next)).clash === kids.name, JSON.stringify(r.body));

  // --- the admins
  const members = (await call(kidsAdmin, "GET", `${base(kids)}/answers`)).body;
  check("Kids' admin sees who's on Worship", members.find((one) => one.userId === anna.id).clash === worship.name && members.find((one) => one.userId === ben.id).clash === undefined, JSON.stringify(members));
  r = await call(kidsAdmin, "POST", `${base(kids)}/lineup`, { userId: anna.id, part: "DRUMS" });
  check("putting Anna on Kids: warned first", r.status === 409 && r.body.code === "TEAMS_CLASH" && r.body.team === worship.name, JSON.stringify(r.body));
  r = await call(kidsAdmin, "PUT", `${base(kids)}/answers/${anna.id}`, { answer: "AVAILABLE" });
  check("…answering for her too", r.status === 409 && r.body.code === "TEAMS_CLASH", JSON.stringify(r.body));

  // --- a replacement isn't offered to someone on the other team
  const bens = (await call(kidsAdmin, "POST", `${base(kids)}/lineup`, { userId: ben.id, part: "DRUMS" })).body;
  await call(ben, "PUT", `${base(kids)}/lineup/${bens.id}/response`, { status: "ACCEPTED" });
  await call(ben, "POST", `${base(kids)}/lineup/${bens.id}/swap`, {});
  const offered = async (who) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === "SWAP_OFFERED").length;
  check("a replacement: offered to Carl, not to Anna", (await offered(carl)) === 1 && (await offered(anna)) === 0, JSON.stringify([await offered(carl), await offered(anna)]));
  check("…nor shown to her", !(await mineAs(anna, kids)).lineup.some((one) => one.canTake) && (await mineAs(carl, kids)).lineup.some((one) => one.canTake));
  r = await call(anna, "POST", `${base(kids)}/lineup/${bens.id}/take`);
  check("…nor hers to take", r.status === 409 && r.body.code === "TEAMS_CLASH", JSON.stringify(r.body));

  // --- anyway
  r = await call(kidsAdmin, "POST", `${base(kids)}/lineup`, { userId: anna.id, part: "DRUMS", anyway: true });
  const annas = r.body;
  check("anyway: she's asked", r.status === 201 && annas.status === "PENDING", JSON.stringify(r.body));
  r = await call(anna, "PUT", `${base(kids)}/lineup/${annas.id}/response`, { status: "ACCEPTED" });
  check("…and may accept", r.status === 200, JSON.stringify(r.body));
  const onIt = (await dateAs(kidsAdmin, kids)).lineup.find((one) => one.userId === anna.id);
  check("the line-up says she's on both", onIt.conflicts.includes("CLASH") && !onIt.conflicts.includes("ELSEWHERE") && onIt.clash === worship.name, JSON.stringify(onIt));
  check("…to the admins only", (await dateAs(ben, kids)).lineup.every((one) => one.conflicts.length === 0 && one.clash === undefined));
  const orgDate = (await call(planner, "GET", `/organizations/${org.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === made.id);
  check("…and on the organisation's calendar", orgDate.groups.find((one) => one.teamId === kids.id).lineup.some((one) => one.clash === worship.name), JSON.stringify(orgDate.groups));
  await call(anna, "PUT", `${base(kids)}/lineup/${annas.id}/response`, { status: "DECLINED" });
  r = await call(anna, "PUT", `${base(kids)}/lineup/${annas.id}/response`, { status: "ACCEPTED" });
  check("declined since: she can't take it back while on Worship", r.status === 409 && r.body.code === "TEAMS_CLASH", JSON.stringify(r.body));

  // --- a hidden team isn't named to who doesn't see it
  sql(`update "Team" set joining='HIDDEN' where id='${worship.id}'`);
  r = await call(kidsAdmin, "POST", `${base(kids)}/lineup`, { userId: anna.id, part: "LEAD" });
  check("a hidden team isn't named to Kids' admin", r.status === 409 && r.body.team === "" && !JSON.stringify(r.body).includes(worship.name), JSON.stringify(r.body));
  sql(`update "Team" set joining='REQUEST' where id='${worship.id}'`);

  // --- no longer
  r = await call(planner, "PATCH", `/organizations/${org.id}/events/${made.id}`, { needs: [{ teamId: worship.id, clashesWith: [] }, { teamId: kids.id, clashesWith: [] }, { teamId: welcome.id }] });
  check("the clash taken off: Kids is open again", need(r.body, worship).clashesWith.length === 0 && (await mineAs(anna, kids)).clash === null, JSON.stringify(r.body.needs));

  // --- an event type keeps it
  const team = (id, clashesWith) => ({ teamId: id, leaders: 1, leadSupervised: false, peopleMin: 1, peopleMax: null, required: false, takesGuests: false, ...(clashesWith && { clashesWith }) });
  r = await call(planner, "POST", `/organizations/${org.id}/event-types`, { name: `Service ${stamp}`, parts: [], teams: [team(worship.id, [kids.id, welcome.id]), team(kids.id)] });
  check("a type: the clashes among its teams", r.status === 201 && r.body.teams[0].clashesWith.join() === kids.id, JSON.stringify(r.body));
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();
