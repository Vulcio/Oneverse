// Switching with one person (issue #950): someone on a line-up offers one
// member their place, for that member's own on another date or for nothing in
// return; only the two of them see it. Accepted, both line-ups and answers
// change and the admins are told; declined or taken back, nothing does. Only
// to someone who could take it, and only while both places are there.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("switch admin");
const [ana, ben, cyd, dan] = [await user("switch ana"), await user("switch ben"), await user("switch cyd"), await user("switch dan")];
for (const who of [ana, ben, cyd]) sql(`update "User" set instruments='{DRUMS}' where id='${who.id}'`);
sql(`update "User" set instruments='{PIANO}' where id='${dan.id}'`);
const team = (await call(admin, "POST", "/teams", { name: `Switches ${stamp}` })).body;
[ana, ben, cyd, dan].forEach((who, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsx${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`));
const [first, second, third] = [plus(3), plus(10), plus(17)];
const event = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Sunday", date: first, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1, until: plus(30) }, leaders: 0, parts: [{ part: "DRUMS", count: 1 }] })).body;
const base = (date) => `/teams/${team.id}/events/${event.id}/dates/${date}`;
const on = async (date, who) => {
  const place = (await call(admin, "POST", `${base(date)}/lineup`, { userId: who.id, part: "DRUMS" })).body;
  await call(who, "PUT", `${base(date)}/lineup/${place.id}/response`, { status: "ACCEPTED" });
  return place.id;
};
const lineupAs = async (who, date) => (await call(who, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).body[0];
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

const anas = await on(first, ana);
const bens = await on(second, ben);
const switchOf = (date, id) => `${base(date)}/lineup/${id}/switch`;

// --- who one can switch with
let r = await call(ana, "GET", `${switchOf(first, anas)}-options`);
check("those who play it, with their dates one could take", r.status === 200 && r.body.map((one) => one.displayName).join() === "switch ben,switch cyd" && r.body[0].places.length === 1 && r.body[0].places[0].date === second && r.body[1].places.length === 0, JSON.stringify(r.body));
r = await call(ben, "GET", `${switchOf(first, anas)}-options`);
check("…not for someone else's place", r.status === 404, String(r.status));
r = await call(ana, "POST", switchOf(first, anas), { userId: dan.id });
check("someone who doesn't play it: refused", r.status === 400, JSON.stringify(r.body));
r = await call(ana, "POST", switchOf(first, anas), { userId: cyd.id, forAssignmentId: bens });
check("a place that isn't that person's: refused", r.status === 400, JSON.stringify(r.body));

// --- offered, seen by the two of them only
r = await call(ana, "POST", switchOf(first, anas), { userId: ben.id, forAssignmentId: bens, note: "I'm at a wedding" });
check("offered to Ben for his date", r.status === 201, JSON.stringify(r.body));
const told = (await notes(ben, "SWITCH_OFFERED"))[0];
check("…he's told what and in return for what", told?.data.by === "switch ana" && told.data.part === "DRUMS" && told.data.date === first && told.data.to === second && told.url === `/events/${event.id}/${first}`, JSON.stringify(told));
let seen = (await lineupAs(ben, first)).lineup[0];
check("Ben sees the offer", seen.switch?.toMe === true && seen.switch.for?.date === second && seen.switch.note === "I'm at a wedding", JSON.stringify(seen));
seen = (await lineupAs(ana, first)).lineup[0];
check("…Ana sees she offered it", seen.switch?.toMe === false && seen.switch.to.displayName === "switch ben", JSON.stringify(seen));
check("…nobody else, not even the admin", !("switch" in (await lineupAs(cyd, first)).lineup[0]) && !("switch" in (await lineupAs(admin, first)).lineup[0]) && (await notes(admin, "SWITCH_OFFERED")).length === 0);
const mine = (await call(ben, "GET", `/users/me/event-dates?from=${first}&to=${first}`)).body[0];
check("…on Ben's own calendar too", mine.lineup[0]?.switch?.toMe === true, JSON.stringify(mine.lineup));
r = await call(cyd, "PUT", switchOf(first, anas), { accept: true });
check("only Ben answers it", r.status === 404, String(r.status));

// --- declined, taken back
r = await call(ben, "PUT", switchOf(first, anas), { accept: false });
check("declined: Ana keeps her place, and is told", r.status === 204 && (await lineupAs(ana, first)).lineup[0].userId === ana.id && !("switch" in (await lineupAs(ana, first)).lineup[0]) && (await notes(ana, "SWITCH_DECLINED")).length === 1);
await call(ana, "POST", switchOf(first, anas), { userId: ben.id, forAssignmentId: bens });
r = await call(ana, "DELETE", switchOf(first, anas));
check("taken back: nothing to answer", r.status === 204 && (await call(ben, "PUT", switchOf(first, anas), { accept: true })).status === 404);

// --- accepted
await call(ana, "POST", switchOf(first, anas), { userId: ben.id, forAssignmentId: bens });
const both = await Promise.all([call(ben, "PUT", switchOf(first, anas), { accept: true }), call(ben, "PUT", switchOf(first, anas), { accept: true })]);
check("accepted twice at once: done once", both.filter((one) => one.status === 204).length === 1, both.map((one) => one.status).join());
const [one, two] = [await lineupAs(admin, first), await lineupAs(admin, second)];
check("both line-ups changed", one.lineup.length === 1 && one.lineup[0].userId === ben.id && one.lineup[0].status === "ACCEPTED" && two.lineup.length === 1 && two.lineup[0].userId === ana.id && two.lineup[0].status === "ACCEPTED", JSON.stringify([one.lineup, two.lineup]));
check("…and their answers", (await lineupAs(ana, first)).myAnswer.answer === "UNAVAILABLE" && (await lineupAs(ana, second)).myAnswer.answer === "AVAILABLE" && (await lineupAs(ben, first)).myAnswer.answer === "AVAILABLE" && (await lineupAs(ben, second)).myAnswer.answer === "UNAVAILABLE");
const made = (await notes(admin, "SWITCH_MADE"))[0];
check("the admin is told who switched with whom", made?.data.by === "switch ben" && made.data.with === "switch ana" && made.data.date === first && made.data.to === second, JSON.stringify(made));
check("…and Ana", (await notes(ana, "SWITCH_ACCEPTED")).length === 1);

// --- nothing in return
const anas2 = (await lineupAs(ana, second)).lineup[0].id;
await call(ana, "POST", switchOf(second, anas2), { userId: cyd.id });
r = await call(cyd, "PUT", switchOf(second, anas2), { accept: true });
check("just taking it", r.status === 204 && (await lineupAs(admin, second)).lineup[0].userId === cyd.id, JSON.stringify(r.body));

// --- things that changed meanwhile
const bens3 = await on(third, ben);
const cyds = (await lineupAs(cyd, second)).lineup[0].id;
await call(ben, "POST", switchOf(third, bens3), { userId: cyd.id });
await call(cyd, "POST", "/users/me/away", { from: third, to: third });
r = await call(cyd, "PUT", switchOf(third, bens3), { accept: true });
check("away since: refused", r.status === 409, JSON.stringify(r.body));
check("…and no longer someone to offer it to", !(await call(ben, "GET", `${switchOf(third, bens3)}-options`)).body.some((person) => person.userId === cyd.id));
r = await call(ben, "GET", `${switchOf(third, bens3)}-options`);
const anaOption = r.body.find((person) => person.userId === ana.id);
check("Ana, with no place now, can just take it", anaOption?.places.length === 0, JSON.stringify(r.body));
await call(cyd, "POST", switchOf(second, cyds), { userId: ana.id });
await call(cyd, "PUT", `${base(second)}/lineup/${cyds}/response`, { status: "DECLINED" });
r = await call(ana, "PUT", switchOf(second, cyds), { accept: true });
check("the place declined: the offer is gone", r.status === 404, String(r.status));

finish();
