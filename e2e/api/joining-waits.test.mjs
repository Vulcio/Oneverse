// Joining that waits for confirmation (issue #788). On an event that says so,
// a member who joins or offers to take a place has asked: not signed up, not
// counted, until one of the team's admins or the date's leaders confirms.
// Leading waits for an admin alone, so nobody lets themselves in by leading;
// an admin is in at once, and so is whoever an admin puts on the line-up.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Joining admin");
const [leader, pianist, drummer, singer, outsider] = [await user("Joining leader"), await user("Joining pianist"), await user("Joining drummer"), await user("Joining singer"), await user("Joining outsider")];
sql(`update "User" set instruments='{PIANO}' where id='${pianist.id}'`);
sql(`update "User" set instruments='{DRUMS}' where id in ('${drummer.id}','${leader.id}')`);
const team = (await call(admin, "POST", "/teams", { name: `Joining ${stamp}` })).body;
[leader, pianist, drummer, singer].forEach((who, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmjw${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`));
const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

let r = await call(admin, "POST", `/teams/${team.id}/events`, { title: `Recording ${stamp}`, date, startTime: "10:00", timeZone: "UTC", leaders: 2, joinSupervised: true, peopleMax: 3, parts: [{ part: "PIANO", count: 1, openTo: [team.id] }, { part: "DRUMS", count: 1, openTo: [team.id] }] });
check("an event whose joining waits", r.status === 201 && r.body.joinSupervised === true, JSON.stringify(r.body));
const event = r.body;
const at = `/teams/${team.id}/events/${event.id}/dates/${date}`;
const dateOf = async (who) => (await call(who, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === event.id);
const mineOf = async (who) => (await call(who, "GET", `/users/me/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === event.id);
const inSidebar = async (who) => (await call(who, "GET", "/setlists")).body.find((set) => set.id === setlistId)?.signedUp;
const answer = (who, value, rest = {}) => call(who, "PUT", `${at}/answer`, { answer: value, ...rest });
const take = (who, part) => call(who, "POST", "/users/me/open-places", { teamId: team.id, eventId: event.id, date, part });
const confirm = (who, whom) => call(who, "POST", `${at}/joins/${whom.id}/confirm`);
const decline = (who, whom) => call(who, "DELETE", `${at}/joins/${whom.id}`);
const setlistId = (await dateOf(admin)).setlistId;

// --- asking
r = await answer(pianist, "AVAILABLE");
check("a member who joins has asked", r.status === 200 && r.body.waiting === true, JSON.stringify(r.body));
check("…the admin is told, once", (await notes(admin, "JOIN_TO_CONFIRM")).length === 1);
r = await take(pianist, "PIANO");
check("…the place they'd take waits too", r.status === 201 && r.body.status === "PENDING", JSON.stringify(r.body));
await answer(pianist, "AVAILABLE", { note: "Late" });
check("…a place or a note tells nobody again", (await notes(admin, "JOIN_TO_CONFIRM")).length === 1 && (await notes(admin, "OFFER_TO_CONFIRM")).length === 0);
let seen = await dateOf(admin);
check("not counted while they wait", seen.team.on === 0, JSON.stringify(seen.team));
check("…listed to the admin, with what they'd play", seen.asking.length === 1 && seen.asking[0].userId === pianist.id && seen.asking[0].parts.join() === "PIANO" && seen.asking[0].leading === false, JSON.stringify(seen.asking));
check("…not to a member", (await dateOf(singer)).asking.length === 0 && (await mineOf(singer)).asking.length === 0);
check("their set isn't in their sidebar, but opens", (await inSidebar(pianist)) === false && (await call(pianist, "GET", `/setlists/${setlistId}`)).status === 200, String(await inSidebar(pianist)));
r = await confirm(pianist, pianist);
check("nobody confirms themselves", r.status === 403, String(r.status));
r = await confirm(singer, pianist);
check("nor does another member", r.status === 403, String(r.status));

// --- the first leader
r = await take(leader, "LEAD");
check("a member asks to lead: waits", r.status === 201 && r.body.status === "PENDING", JSON.stringify(r.body));
const leading = r.body.id;
check("…the admin is told of the leading", (await notes(admin, "OFFER_TO_CONFIRM")).length === 1 && (await notes(admin, "JOIN_TO_CONFIRM")).length === 1);
r = await confirm(leader, pianist);
check("…and confirms nobody until then", r.status === 403, String(r.status));
check("…nor edits the set", (await call(leader, "POST", `/setlists/${setlistId}/items`, { text: { title: "Welcome", body: "Hello" } })).status === 403);
r = await call(leader, "PUT", `${at}/lineup/${leading}/response`, { status: "DECLINED" });
r = await call(leader, "PUT", `${at}/lineup/${leading}/response`, { status: "ACCEPTED" });
check("…not by declining then accepting it either", r.status === 403, String(r.status));
await answer(leader, "UNAVAILABLE");
check("asking taken back: the place goes with it", !(await dateOf(admin)).lineup.some((one) => one.userId === leader.id) && (await dateOf(admin)).asking.length === 1);
r = await take(leader, "LEAD");
r = await confirm(admin, leader);
check("the admin confirms them", r.status === 204, JSON.stringify(r.body));
seen = await dateOf(leader);
check("…leading, on the date, told", seen.lineup.some((one) => one.mine && one.partKey === "LEAD" && one.status === "ACCEPTED") && seen.myAnswer.waiting === false && (await notes(leader, "JOIN_CONFIRMED")).length === 1, JSON.stringify(seen.lineup));

// --- the date's leader confirms
check("the leader sees who asked, on both calendars", seen.asking.map((one) => one.userId).join() === pianist.id && (await mineOf(leader)).asking.length === 1, JSON.stringify(seen.asking));
await answer(drummer, "AVAILABLE");
check("…and is told from then on", (await notes(leader, "JOIN_TO_CONFIRM")).length === 1);
r = await confirm(leader, pianist);
check("the leader confirms the pianist", r.status === 204, JSON.stringify(r.body));
seen = await dateOf(pianist);
check("…on the piano, in, told", seen.lineup.some((one) => one.mine && one.partKey === "PIANO" && one.status === "ACCEPTED") && seen.myAnswer.waiting === false && seen.team.on === 2 && (await notes(pianist, "JOIN_CONFIRMED")).length === 1, JSON.stringify(seen));
check("…the set in their sidebar", (await inSidebar(pianist)) === true);
r = await confirm(admin, pianist);
check("answered already: settled", r.status === 409, String(r.status));
r = await decline(leader, drummer);
seen = await dateOf(drummer);
check("the leader declines the drummer: no answer again, told", r.status === 204 && seen.myAnswer.answer === null && (await notes(drummer, "JOIN_DECLINED")).length === 1, JSON.stringify(seen.myAnswer));
await take(singer, "LEAD");
check("someone asking to lead: the admin's to answer, not the leader's", (await dateOf(leader)).asking.length === 0 && (await dateOf(admin)).asking[0]?.leading === true && (await confirm(leader, singer)).status === 403 && (await decline(leader, singer)).status === 403);

// --- taking the asking back, by any answer
await call(singer, "DELETE", `${at}/answer`);
check("the answer cleared: the leading asked for goes", !(await dateOf(admin)).lineup.some((one) => one.userId === singer.id) && (await dateOf(admin)).asking.length === 0);
await take(drummer, "DRUMS");
check("a place taken straight away is asking to join", (await dateOf(drummer)).myAnswer.waiting === true && (await inSidebar(drummer)) === false, JSON.stringify([(await dateOf(drummer)).myAnswer, await inSidebar(drummer)]));
await answer(drummer, "IF_NEEDED");
check("…If needed instead: the place goes", !(await dateOf(admin)).lineup.some((one) => one.userId === drummer.id) && (await dateOf(admin)).asking.length === 0);

// --- the most people, checked when confirmed
await answer(drummer, "AVAILABLE");
await answer(singer, "AVAILABLE");
check("two wait for the last place", (await confirm(admin, drummer)).status === 204 && (await dateOf(admin)).team.full === true);
r = await confirm(admin, singer);
check("…the second can't be confirmed: full", r.status === 409 && (await dateOf(singer)).myAnswer.waiting === true, JSON.stringify(r.body));

// --- admins
r = await call(admin, "PATCH", `/teams/${team.id}/events/${event.id}`, { peopleMax: null });
check("the option stays when something else changes", r.body.joinSupervised === true, JSON.stringify(r.body));
r = await take(admin, "LEAD");
check("an admin leads at once", r.status === 201 && r.body.status === "ACCEPTED", JSON.stringify(r.body));
r = await call(admin, "POST", `${at}/lineup`, { userId: singer.id, part: "DRUMS" });
check("put on the line-up by an admin: confirmed", r.status === 201 && (await dateOf(singer)).myAnswer.waiting === false && (await inSidebar(singer)) === true, JSON.stringify([r.body, (await dateOf(singer)).myAnswer, await inSidebar(singer)]));
await answer(singer, "UNAVAILABLE");
await call(singer, "DELETE", `${at}/answer`);
await answer(singer, "AVAILABLE");
r = await call(admin, "PUT", `${at}/answers/${singer.id}`, { answer: "AVAILABLE" });
check("an admin answering for them confirms them", r.status === 200 && r.body.waiting === false, JSON.stringify(r.body));

// --- a swap doesn't get round it
const piano = (await dateOf(admin)).lineup.find((one) => one.userId === pianist.id && one.partKey === "PIANO");
sql(`update "User" set instruments='{DRUMS,PIANO}' where id='${outsider.id}'`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmjw9${stamp}', '${team.id}', '${outsider.id}', 'MEMBER', now(), now())`);
await call(pianist, "POST", `${at}/lineup/${piano.id}/swap`, {});
r = await call(outsider, "POST", `${at}/lineup/${piano.id}/take`);
check("someone not on the date takes a place offered: confirmed first", r.status === 201 && r.body.status === "PENDING" && (await dateOf(outsider)).myAnswer.waiting === true, JSON.stringify(r.body));
r = await call(admin, "POST", `${at}/lineup/${r.body.id}/confirm`);
check("…confirming the place from the line-up lets them in", r.status === 201 && r.body.status === "ACCEPTED" && (await dateOf(outsider)).myAnswer.waiting === false, JSON.stringify(r.body));

// --- turned off
await answer(drummer, "UNAVAILABLE");
await answer(drummer, "AVAILABLE");
await call(admin, "PATCH", `/teams/${team.id}/events/${event.id}`, { joinSupervised: false });
check("turned off: whoever asked still waits for an answer", (await dateOf(admin)).asking.map((one) => one.userId).join() === drummer.id);
await call(singer, "DELETE", `${at}/answer`);
r = await answer(singer, "AVAILABLE");
check("…and joining is at once again", r.body.waiting === false, JSON.stringify(r.body));

// --- a type keeps it; one from before the option, without it
r = await call(admin, "POST", `/teams/${team.id}/event-types`, { name: `Recording ${stamp}`, parts: [], teams: [{ teamId: "own", leaders: 1, leadSupervised: false, joinSupervised: true, peopleMin: 1, peopleMax: null, required: false, takesGuests: false }] });
check("an event type keeps it", r.status === 201 && r.body.teams[0].joinSupervised === true, JSON.stringify(r.body));
r = await call(admin, "POST", `/teams/${team.id}/event-types`, { name: `Before ${stamp}`, parts: [], teams: [{ teamId: "own", leaders: 1, leadSupervised: false, peopleMin: 1, peopleMax: null, required: false, takesGuests: false }] });
check("…left out: joining doesn't wait", r.status === 201 && r.body.teams[0].joinSupervised === false, JSON.stringify(r.body));

// --- someone from another team, on a place open to theirs
const org = `orgjw${stamp}`;
sql(`insert into "Organization" (id, name, slug, "createdAt", "updatedAt") values ('${org}', 'Joining ${stamp}', '${org}', now(), now())`);
const guest = await user("Joining guest");
const youth = (await call(guest, "POST", "/teams", { name: `Joining youth ${stamp}` })).body;
sql(`update "Team" set "organizationId"='${org}' where id in ('${team.id}','${youth.id}')`);
r = await call(admin, "PATCH", `/teams/${team.id}/events/${event.id}`, { joinSupervised: true, parts: [{ name: "Slides", count: 1, openTo: [youth.id] }] });
check("a place open to another team", r.status === 200, JSON.stringify(r.body));
r = await take(guest, "name:slides");
check("…a guest asks too, without its set yet", r.status === 201 && r.body.status === "PENDING" && !(await call(guest, "GET", "/setlists")).body.some((set) => set.id === setlistId && set.signedUp), JSON.stringify(r.body));
check("…listed to the admin", (await dateOf(admin)).asking.some((one) => one.userId === guest.id));
r = await confirm(admin, guest);
check("…confirmed: on it, with its set", r.status === 204 && (await dateOf(admin)).lineup.some((one) => one.userId === guest.id && one.status === "ACCEPTED") && (await inSidebar(guest)) === true, JSON.stringify(r.body));
sql(`update "Team" set "organizationId"=null where id in ('${team.id}','${youth.id}')`);
sql(`delete from "Organization" where id='${org}'`);
finish();
