// Rehearsals planned date by date (issue #635): a team's choice, off by
// default. The date's leaders and the team's admins plan, change and cancel a
// date's rehearsals, where (a venue or a place) and a note; the people on its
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

// --- the date's people: a leader and a drummer on its line-up; the team's hall
r = await call(leader, "POST", "/users/me/open-places", { teamId: team.id, eventId: event.id, date, part: "LEAD" });
check("a member leads the date", r.body?.partKey === "LEAD", JSON.stringify(r.body));
r = await call(admin, "POST", `${dates}/lineup`, { userId: drummer.id, part: "DRUMS" });
check("the admin puts the drummer on the drums", r.body?.partKey === "DRUMS", JSON.stringify(r.body));
const setlistId = (await call(admin, "POST", `${dates}/set`)).body.setlistId;
const hall = await api(admin, "POST", "/locations", { name: "Church hall", timeZone: "UTC", teamId: team.id });

r = await call(leader, "GET", view);
check("the date's leader plans its rehearsals", r.status === 200 && r.body.canPlan === true && r.body.rehearsals.length === 0, JSON.stringify(r.body));
r = await call(member, "GET", view);
check("a member not on the line-up sees them, doesn't plan or reply", r.status === 200 && r.body.canPlan === false && r.body.invited === false, JSON.stringify(r.body));
r = await call(outsider, "GET", view);
check("someone outside the team doesn't see them", r.status === 404, String(r.status));

// --- planned by the leader
r = await call(member, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30" });
check("a member who doesn't lead the date can't plan one", r.status === 403, String(r.status));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(11), startTime: "19:30" });
check("a rehearsal after the date: refused", r.status === 400, JSON.stringify(r.body));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30", locationId: "nope" });
check("a venue that isn't the team's: refused", r.status === 400 || r.status === 404, JSON.stringify(r.body));
r = await call(leader, "POST", `${dates}/rehearsals`, { date: plus(8), startTime: "19:30", locationId: hall.id, note: "New song first" });
const planned = r.body?.rehearsals?.[0];
check(
  "the leader plans one: day, time, the team's hall and a note",
  r.status === 201 && r.body.rehearsals.length === 1 && planned.date === plus(8) && planned.startTime === "19:30" && planned.locationId === hall.id && planned.place === "Church hall" && planned.note === "New song first" && planned.usual === false,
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
r = await call(leader, "PATCH", `${dates}/rehearsals/${planned.id}`, { startTime: "20:00", locationId: null, place: "Chapel" });
check("the leader moves it to 20:00, in the chapel", r.status === 200 && r.body.rehearsals[0].startTime === "20:00" && r.body.rehearsals[0].place === "Chapel" && r.body.rehearsals[0].locationId === null, JSON.stringify(r.body));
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
r = await call(leader, "PATCH", `${dates}/rehearsals/${usual.id}`, { note: "Bring a capo" });
const own = r.body?.rehearsals?.[0];
check("changed for this date: it becomes the date's own, same day and time", r.status === 200 && r.body.rehearsals.length === 1 && own.usual === false && own.date === plus(7) && own.startTime === "19:00" && own.note === "Bring a capo", JSON.stringify(r.body));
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

// --- a room of the venue booked, and a private address
const later = plus(24);
const laterDates = `${base}/${event.id}/dates/${later}`;
const room = (await api(admin, "POST", `/locations/${hall.id}/rooms`, { name: "Main hall" })).rooms.find((one) => one.name === "Main hall");
const youth = await call(admin, "POST", base, { title: "Youth night", date: plus(22), startTime: "19:00", durationMinutes: 120, timeZone: "UTC", locationId: hall.id, roomIds: [room.id] });
check("another event takes the main hall two days before", youth.status === 201, JSON.stringify(youth.body));
r = await call(admin, "POST", `${laterDates}/rehearsals`, { date: plus(22), startTime: "19:30", locationId: hall.id, roomIds: [room.id] });
check("a rehearsal in the main hall then is refused, naming what holds it", r.status === 409 && r.body.code === "BOOKING_CLASH" && JSON.stringify(r.body.message).includes("Youth night"), JSON.stringify(r.body));
r = await call(admin, "POST", `${laterDates}/rehearsals`, { date: plus(23), startTime: "19:30", locationId: hall.id, roomIds: [room.id], address: "12 Rose Street" });
const booked = r.body?.rehearsals?.find((one) => !one.usual);
check("the day after, the hall is free: booked", r.status === 201 && booked?.rooms.map((one) => one.name).join() === "Main hall" && booked.address === "12 Rose Street", JSON.stringify(r.body));
r = await call(admin, "POST", base, { title: "Choir", date: plus(23), startTime: "20:00", timeZone: "UTC", locationId: hall.id, roomIds: [room.id] });
check("…and now holds it against another event", r.status === 409, JSON.stringify(r.body));
r = await call(admin, "PATCH", `${laterDates}/rehearsals/${booked.id}`, { locationId: null });
check("off the venue: its rooms go with it", r.status === 200 && r.body.rehearsals.find((one) => one.id === booked.id).rooms.length === 0, JSON.stringify(r.body));
r = await call(admin, "POST", base, { title: "Choir", date: plus(23), startTime: "20:00", timeZone: "UTC", locationId: hall.id, roomIds: [room.id] });
check("…and the hall is free again", r.status === 201, JSON.stringify(r.body));
await call(admin, "PATCH", `${base}/${usual.id}`, { locationId: hall.id, roomIds: [room.id] });
r = await call(leader, "GET", `/users/me/event-dates/${event.id}/${plus(9)}/rehearsals`);
check("the usual one changed in the team calendar keeps where it was replaced or cancelled", r.body.rehearsals.length === 1 && r.body.rehearsals[0].id === own.id, JSON.stringify(r.body));
r = await call(admin, "PATCH", `${laterDates}/rehearsals/${usual.id}`, { note: "Upstairs" });
const ownLater = r.body?.rehearsals?.find((one) => !one.usual && one.id !== booked.id);
check("the usual one, in the hall, changed for a date: its own keeps the hall, no clash with the usual one it replaces", r.status === 200 && ownLater?.rooms.map((one) => one.name).join() === "Main hall", JSON.stringify(r.body));
r = await call(member, "GET", `/users/me/event-dates/${event.id}/${later}/rehearsals`);
check("a member of the team sees the private address", r.status === 200 && r.body.rehearsals.some((one) => one.address === "12 Rose Street"), JSON.stringify(r.body));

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
