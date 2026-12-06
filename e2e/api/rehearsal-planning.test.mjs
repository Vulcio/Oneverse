// Rehearsals planned date by date (issue #635): a team's choice, off by
// default. The date's leaders and the team's admins plan, change and cancel a
// date's rehearsals, with songs of its set to work on; the people on its
// line-up are told and say whether they come. The usual rehearsal (#235) is a
// date's starting point: changed for one date, it becomes that date's own.
// Off, a team's rehearsals are kept but not shown.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);
const admin = await user("Rehearsal admin");
const leader = await user("Rehearsal leader");
const drummer = await user("Rehearsal drummer");
const member = await user("Rehearsal member");
const outsider = await user("Rehearsal outsider");
sql(`update "User" set instruments='{DRUMS}' where id='${drummer.id}'`);
const team = (await call(admin, "POST", "/teams", { name: `Rehearsing band ${stamp}` })).body;
[leader, drummer, member].forEach((who, n) =>
  sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmrh${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`),
);

const date = plus(10);
const base = `/teams/${team.id}/events`;
const event = (await call(admin, "POST", base, { title: "Sunday", date, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1 }, leaders: 1, parts: [{ part: "DRUMS", count: 1 }] })).body;
const dates = `${base}/${event.id}/dates/${date}`;
const view = `/users/me/event-dates/${event.id}/${date}/rehearsals`;

// --- off by default
let r = await call(admin, "GET", `/teams/${team.id}/calendar-settings`);
check("a new team doesn't rehearse", r.status === 200 && r.body.rehearsals === false, JSON.stringify(r.body));
r = await call(admin, "GET", view);
check("…so its dates have no rehearsals to show", r.status === 404, JSON.stringify(r.body));
r = await call(member, "PUT", `/teams/${team.id}/calendar-settings`, { rehearsals: true });
check("a member can't turn rehearsals on", r.status === 403, String(r.status));
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { rehearsals: true });
check("an admin turns them on, the other settings kept", r.status === 200 && r.body.rehearsals === true && r.body.setsAheadWeeks === 4, JSON.stringify(r.body));

// --- the date's people: a leader and a drummer on its line-up, with a set of two songs
r = await call(leader, "POST", "/users/me/open-places", { teamId: team.id, eventId: event.id, date, part: "LEAD" });
check("a member leads the date", r.body?.partKey === "LEAD", JSON.stringify(r.body));
r = await call(admin, "POST", `${dates}/lineup`, { userId: drummer.id, part: "DRUMS" });
check("the admin puts the drummer on the drums", r.body?.partKey === "DRUMS", JSON.stringify(r.body));
const setlistId = (await call(admin, "POST", `${dates}/set`)).body.setlistId;
const songA = await api(admin, "POST", "/song-versions", { title: `Rehearsed A ${stamp}`, language: "en", artists: ["Band"], teamId: team.id });
const songB = await api(admin, "POST", "/song-versions", { title: `Rehearsed B ${stamp}`, language: "en", artists: ["Band"], teamId: team.id });
await call(admin, "POST", `/setlists/${setlistId}/items`, { songVersionId: songA.id });
await call(admin, "POST", `/setlists/${setlistId}/items`, { songVersionId: songB.id });
const items = (await call(admin, "GET", `/setlists/${setlistId}`)).body.items;
const itemB = items.find((item) => item.songVersionId === songB.id)?.id ?? items[1]?.id;

r = await call(leader, "GET", view);
check("the date's leader plans its rehearsals, and picks from its set", r.status === 200 && r.body.canPlan === true && r.body.rehearsals.length === 0 && r.body.setSongs.length === 2, JSON.stringify(r.body));
r = await call(member, "GET", view);
check("a member not on the line-up sees them, doesn't plan or reply", r.status === 200 && r.body.canPlan === false && r.body.invited === false && r.body.setSongs.length === 0, JSON.stringify(r.body));
r = await call(outsider, "GET", view);
check("someone outside the team doesn't see them", r.status === 404, String(r.status));

// --- planned by the leader
r = await call(member, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30" });
check("a member who doesn't lead the date can't plan one", r.status === 403, String(r.status));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(11), startTime: "19:30" });
check("a rehearsal after the date: refused", r.status === 400, JSON.stringify(r.body));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30", songs: ["nope"] });
check("songs not in the date's set: refused", r.status === 400, JSON.stringify(r.body));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30", place: "Hall B", note: "New song first", songs: [itemB] });
const planned = r.body?.rehearsals?.[0];
check(
  "the leader plans one: day, time, place, note and the song to work on",
  r.status === 201 && r.body.rehearsals.length === 1 && planned.date === plus(8) && planned.startTime === "19:30" && planned.place === "Hall B" && planned.note === "New song first" && planned.songs.map((song) => song.title).join() === `Rehearsed B ${stamp}` && planned.usual === false,
  JSON.stringify(r.body),
);
check("the drummer on the line-up is told", (await notes(drummer, "REHEARSAL_PLANNED")).length === 1);
check("the leader who planned it isn't", (await notes(leader, "REHEARSAL_PLANNED")).length === 0);
check("a member not on the line-up isn't", (await notes(member, "REHEARSAL_PLANNED")).length === 0);

// --- on the calendars
let shown = (await call(admin, "GET", `/teams/${team.id}/event-dates?from=${plus(7)}&to=${plus(10)}`)).body;
check("the team's calendar shows it, for its date", shown.some((one) => one.eventId === planned.id && one.date === plus(8) && one.rehearsalFor?.date === date), JSON.stringify(shown.filter((one) => one.rehearsalFor)));
r = await call(admin, "GET", `${base}`);
check("it isn't one of the team's events", !r.body.some((one) => one.id === planned.id), JSON.stringify(r.body.map((one) => one.id)));
shown = (await call(drummer, "GET", `/users/me/event-dates?from=${plus(7)}&to=${plus(10)}`)).body;
check("the drummer's calendar shows it", shown.some((one) => one.eventId === planned.id), JSON.stringify(shown.map((one) => [one.eventId, one.date])));
r = await call(drummer, "GET", `/users/me/event-dates/${planned.id}/${plus(8)}`);
check("…with its own page", r.status === 200 && r.body.rehearsalFor?.eventId === event.id, JSON.stringify(r.body));

// --- replies
r = await call(member, "PUT", `${dates}/rehearsals/${planned.id}/reply`, { coming: true });
check("someone not on the line-up can't reply", r.status === 403, String(r.status));
r = await call(drummer, "PUT", `${dates}/rehearsals/${planned.id}/reply`, { coming: false });
check("the drummer can't come", r.status === 200 && r.body.rehearsals[0].myReply === false && r.body.invited === true, JSON.stringify(r.body));
r = await call(leader, "PUT", `${dates}/rehearsals/${planned.id}/reply`, { coming: true });
check(
  "the leader is coming; everyone sees who replied",
  r.status === 200 && r.body.rehearsals[0].coming.length === 1 && r.body.rehearsals[0].notComing.length === 1 && r.body.noReply.length === 0 && r.body.invitedCount === 2,
  JSON.stringify(r.body),
);
r = await call(admin, "GET", `${dates}/answers`);
check("replying doesn't change the line-up or the answers", r.status === 200 && JSON.stringify((await call(admin, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).body).includes(drummer.id));

// --- changed: those who can't come aren't told
r = await call(leader, "PATCH", `${dates}/rehearsals/${planned.id}`, { startTime: "20:00", place: "" });
check("the leader moves it to 20:00, no place", r.status === 200 && r.body.rehearsals[0].startTime === "20:00" && r.body.rehearsals[0].place === null, JSON.stringify(r.body));
check("…its replies start over, as its time changed", r.body.rehearsals[0].coming.length === 0 && r.body.rehearsals[0].notComing.length === 0, JSON.stringify(r.body.rehearsals[0]));
check("the drummer is told it changed", (await notes(drummer, "REHEARSAL_CHANGED")).length === 1);
r = await call(leader, "PATCH", `${dates}/rehearsals/${planned.id}`, { note: "Bring a capo" });
check("only its note: nobody told again", r.status === 200 && (await notes(drummer, "REHEARSAL_CHANGED")).length === 1, JSON.stringify(r.body));

// --- cancelled
r = await call(admin, "DELETE", `${dates}/rehearsals/${planned.id}`);
check("an admin cancels it: gone", r.status === 200 && r.body.rehearsals.length === 0, JSON.stringify(r.body));
check("the people invited are told", (await notes(drummer, "REHEARSAL_CANCELLED")).length === 1 && (await notes(leader, "REHEARSAL_CANCELLED")).length === 1);

// --- the usual rehearsal: every date's, changed for one date only
const usual = (await call(admin, "POST", base, { title: "Practice", date: plus(5), startTime: "19:00", timeZone: "UTC", rehearsalFor: { eventId: event.id, daysBefore: 3 } })).body;
r = await call(leader, "GET", view);
const fromUsual = r.body.rehearsals[0];
check("the date has the usual rehearsal, three days before", r.body.rehearsals.length === 1 && fromUsual.usual === true && fromUsual.date === plus(7) && r.body.usual?.daysBefore === 3, JSON.stringify(r.body));
await call(drummer, "PUT", `${dates}/rehearsals/${usual.id}/reply`, { coming: true });
r = await call(leader, "PATCH", `${dates}/rehearsals/${usual.id}`, { songs: [itemB] });
const own = r.body?.rehearsals?.[0];
check("changed for this date: it becomes the date's own, same day and time", r.status === 200 && r.body.rehearsals.length === 1 && own.usual === false && own.date === plus(7) && own.startTime === "19:00" && own.songs.length === 1, JSON.stringify(r.body));
check("…the drummer's reply stays with it", own.coming.length === 1, JSON.stringify(own));
const next = plus(17);
r = await call(leader, "GET", `/users/me/event-dates/${event.id}/${next}/rehearsals`);
check("the next Sunday keeps the usual one", r.status === 200 && r.body.rehearsals.length === 1 && r.body.rehearsals[0].usual === true && r.body.rehearsals[0].date === plus(14), JSON.stringify(r.body));
shown = (await call(admin, "GET", `/teams/${team.id}/event-dates?from=${plus(6)}&to=${plus(8)}`)).body.filter((one) => one.rehearsalFor);
check("the calendar shows the date's own, not the usual one too", shown.length === 1 && shown[0].eventId === own.id, JSON.stringify(shown));
r = await call(admin, "DELETE", `/teams/${team.id}/events/${event.id}/dates/${next}/rehearsals/${usual.id}`);
check("the usual one cancelled for one date shows cancelled there", r.status === 200 && r.body.rehearsals.length === 1 && r.body.rehearsals[0].cancelled === true, JSON.stringify(r.body));

// --- the date moves: its rehearsals follow
r = await call(admin, "POST", `${dates}/move`, { to: plus(9) });
check("the admin moves the Sunday a day earlier", r.status === 200 || r.status === 201, JSON.stringify(r.body));
r = await call(leader, "GET", `/users/me/event-dates/${event.id}/${plus(9)}/rehearsals`);
check("its own rehearsal moved a day earlier too", r.status === 200 && r.body.rehearsals.length === 1 && r.body.rehearsals[0].id === own.id && r.body.rehearsals[0].date === plus(6), JSON.stringify(r.body));

// --- the set's page
r = await call(drummer, "GET", `/setlists/${setlistId}/rehearsals`);
check("the set shows its date's rehearsals", r.status === 200 && r.body.length === 1 && r.body[0].rehearsals[0]?.id === own.id, JSON.stringify(r.body));

// --- off: kept, not shown
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { rehearsals: false });
check("an admin turns rehearsals off", r.status === 200 && r.body.rehearsals === false, JSON.stringify(r.body));
shown = (await call(admin, "GET", `/teams/${team.id}/event-dates?from=${plus(1)}&to=${plus(20)}`)).body.filter((one) => one.rehearsalFor);
check("the calendar shows no rehearsals", shown.length === 0, JSON.stringify(shown));
r = await call(leader, "POST", `/teams/${team.id}/events/${event.id}/dates/${next}/rehearsals`, { date: plus(15), startTime: "19:00" });
check("none can be planned", r.status === 404, String(r.status));
r = await call(admin, "PUT", `/teams/${team.id}/calendar-settings`, { rehearsals: true });
r = await call(leader, "GET", `/users/me/event-dates/${event.id}/${plus(9)}/rehearsals`);
check("back on, they're all there", r.status === 200 && r.body.rehearsals[0]?.id === own.id, JSON.stringify(r.body));

finish();
