// Empty places looked after ahead of time (issue #950): a team's admins turn
// it on and say from how many weeks before. The hourly job (run now here) then
// asks one person at a time who could take a place - never someone away,
// answering Can't, or on a team that clashes - and everyone who could in the
// last days; and sends the admins one list a week of what's still empty.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

// A zone where it's day now: people are asked from 9:00 to 20:00 there.
const zone = (() => {
  const hour = new Date().getUTCHours();
  for (let offset = 0; offset <= 12; offset++) for (const signed of [offset, -offset]) {
    const local = (hour + signed + 24) % 24;
    if (local >= 10 && local <= 18) return signed === 0 ? "UTC" : signed > 0 ? `Etc/GMT-${signed}` : `Etc/GMT+${-signed}`;
  }
  throw new Error("no zone");
})();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const plus = (days) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

const admin = await user("empty admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const people = {};
for (const name of ["ana", "ben", "cyd", "dan", "eve"]) people[name] = await user(`empty ${name}`);
const { ana, ben, cyd, dan, eve } = people;
for (const who of [ana, ben, cyd, eve]) sql(`update "User" set instruments='{DRUMS}' where id='${who.id}'`);
sql(`update "User" set instruments='{PIANO}' where id='${dan.id}'`);
const memberOf = (teamId, who, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmep${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
const team = (await call(admin, "POST", "/teams", { name: `Empty ${stamp}` })).body;
Object.values(people).forEach((who, n) => memberOf(team.id, who, n));

const notes = async (who, kind, title) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind && (!title || item.data.event === title));
const asked = async (title) => {
  const names = [];
  for (const [name, who] of Object.entries({ admin, ...people })) for (const _ of await notes(who, "PLACE_ASKED", title)) names.push(name);
  return names.join();
};
// The job's runs, one after the other: over once the one just queued is.
const run = async () => {
  await call(admin, "POST", "/admin/jobs/run/event-reminders");
  await new Promise((resolve) => setTimeout(resolve, 1800));
};
const makeEvent = async (title, date) => (await call(admin, "POST", `/teams/${team.id}/events`, { title, date, startTime: "23:30", timeZone: zone, leaders: 0, peopleMin: null, parts: [{ part: "DRUMS", count: 1 }] })).body;
const far = plus(14);
const event = await makeEvent("Far", far);
const base = `/teams/${team.id}/events/${event.id}/dates/${far}`;
await call(ana, "POST", "/users/me/away", { from: far, to: far });
await call(eve, "PUT", `${base}/answer`, { answer: "UNAVAILABLE" });
await call(ben, "PUT", `${base}/answer`, { answer: "IF_NEEDED" });

// --- off until an admin turns it on
await run();
check("off: nobody's asked, no list", (await asked()) === "" && (await notes(admin, "PLACES_EMPTY")).length === 0);
let r = await call(ben, "PUT", `/teams/${team.id}/calendar-settings`, { askAheadWeeks: 3 });
check("only its admins turn it on", r.status === 403, String(r.status));
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { askAheadWeeks: 0 });
check("from 1 week before at least", r.status === 400, JSON.stringify(r.body));
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { askAheadWeeks: 1 });
check("on, from a week before", r.status === 200 && r.body.askAheadWeeks === 1 && typeof r.body.setsAheadWeeks === "number", JSON.stringify(r.body));
await run();
check("…two weeks before: not yet", (await asked()) === "" && (await notes(admin, "PLACES_EMPTY")).length === 0);

// --- one person at a time
await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { askAheadWeeks: 3 });
await run();
check("who answered If needed is asked first, alone", (await asked("Far")) === "ben", await asked("Far"));
const note = (await notes(ben, "PLACE_ASKED"))[0];
check("…told what for, and where to answer", note?.data.date === far && note.data.parts[0]?.part === "DRUMS" && note.url === `/events/${event.id}/${far}`, JSON.stringify(note));
const list = (await notes(admin, "PLACES_EMPTY"))[0];
check("the admin gets the list of what's empty", list?.data.count === 1 && list.data.dates[0]?.date === far && list.data.dates[0].parts[0]?.part === "DRUMS", JSON.stringify(list));
await run();
check("an hour later: Ben has his time, and no other list", (await asked("Far")) === "ben" && (await notes(admin, "PLACES_EMPTY")).length === 1, await asked("Far"));
sql(`update "PlaceAsk" set "askedAt" = now() - interval '49 hours' where "eventId"='${event.id}'`);
await run();
check("two days on: the next one, not those away, unavailable, or who don't play it", (await asked("Far")) === "ben,cyd", await asked("Far"));

// --- filled, then empty again
r = await call(admin, "POST", `${base}/lineup`, { userId: cyd.id, part: "DRUMS", accepted: true });
await run();
check("filled: nothing left to ask about", Number(sql(`select count(*) from "PlaceAsk" where "eventId"='${event.id}'`)) === 0 && (await asked("Far")) === "ben,cyd");
await call(admin, "DELETE", `${base}/lineup/${r.body.id}`);
await run();
check("empty again: asked afresh, If needed first", (await asked("Far")) === "ben,ben,cyd", await asked("Far"));

// --- the last days: everyone who could
const near = await makeEvent("Near", plus(4));
await run();
check("four days before: everyone who plays it", (await asked("Near")) === "ana,ben,cyd,eve", await asked("Near"));
await run();
check("…once", (await asked("Near")) === "ana,ben,cyd,eve", await asked("Near"));

// --- the week after
sql(`update "Team" set "emptyPlacesListAt" = now() - interval '8 days' where id='${team.id}'`);
await run();
const lists = await notes(admin, "PLACES_EMPTY");
check("a week later: one list, for both dates", lists.length === 2 && lists[0].data.count === 2 && lists[0].data.dates.map((one) => one.event).join() === "Near,Far", JSON.stringify(lists[0]?.data));

// --- people the team is short of, with no position; and off again
const helpers = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Helpers", date: plus(4), startTime: "23:30", timeZone: zone, leaders: 0, peopleMin: 2, parts: [] })).body;
await call(dan, "PUT", `/teams/${team.id}/events/${helpers.id}/dates/${plus(4)}/answer`, { answer: "AVAILABLE" });
await run();
check("short of people: those not on the date yet", (await asked("Helpers")) === "admin,ana,ben,cyd,eve" && (await notes(ana, "PLACE_ASKED", "Helpers"))[0].data.parts.length === 0, await asked("Helpers"));
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { askAheadWeeks: null });
await makeEvent("After", plus(3));
await run();
check("turned off: nobody", r.body.askAheadWeeks === null && (await asked("After")) === "", JSON.stringify(r.body));

// --- on a team that clashes that day (issue #949)
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(admin, "POST", "/organizations", { name: `Empty church ${stamp}` })).body;
const group = async (name) => (await call(admin, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, adminUserId: admin.id })).body;
const [worship, kids] = [await group("Worship"), await group("Kids")];
const link = (await call(admin, "POST", `/organizations/${org.id}/invite-links`, {})).body.token;
for (const [n, who] of [ana, ben].entries()) {
  await call(who, "POST", `/organizations/join/${link}`);
  memberOf(kids.id, who, `k${n}`);
}
memberOf(worship.id, ana, "w0");
const service = (await call(admin, "POST", `/organizations/${org.id}/events`, { title: "Service", date: plus(4), startTime: "10:00", timeZone: zone, hostUserId: admin.id, needs: [{ teamId: worship.id, clashesWith: [kids.id] }, { teamId: kids.id }] })).body;
await call(ana, "PUT", `/teams/${worship.id}/events/${service.needs.find((need) => need.teamId === worship.id).teamEventId}/dates/${plus(4)}/answer`, { answer: "AVAILABLE" });
await call(admin, "PUT", `/teams/${kids.id}/calendar-settings`, { askAheadWeeks: 3 });
await run();
check("on a team that clashes: not asked", (await asked("Service")) === "admin,ben" && (await notes(ben, "PLACE_ASKED", "Service"))[0].data.parts[0]?.part === "LEAD", await asked("Service"));
await call(admin, "DELETE", "/admin/organizations/settings");

finish();
