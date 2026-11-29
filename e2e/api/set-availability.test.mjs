// Who can play, on the set's page (issue #520): answering Available or If
// needed also says which parts one would like to play - the date's parts,
// or one's own instruments when it lists none. Those who edit the set made
// for the date see everyone's answers and wishes there, the admins' notes
// only for admins. Since issue #605 the team's leaders that date (its
// leading place, LEAD) edit its set - not delete it or give it away.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("set availability admin");
const leader = await user("set availability leader");
const drummer = await user("set availability drummer");
const quiet = await user("set availability quiet");
const host = await user("set availability host");
sql(`update "User" set instruments='{DRUMS,PIANO}' where id='${drummer.id}'`);
sql(`update "User" set instruments='{LEAD_VOCALS}' where id='${leader.id}'`);
const team = (await call(admin, "POST", "/teams", { name: `Set availability ${stamp}` })).body;
[leader, drummer, quiet, host].forEach((who, n) =>
  sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsa${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`),
);

const date = plus(4);
const event = (await call(admin, "POST", `/teams/${team.id}/events`, {
  title: "Sunday",
  date,
  startTime: "10:00",
  timeZone: "UTC",
  leaders: 2,
  parts: [
    { name: "Welcome", count: 1 },
    { part: "DRUMS", count: 1 },
  ],
})).body;
const base = `/teams/${team.id}/events/${event.id}/dates/${date}`;

// --- wishes
let r = await call(drummer, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["DRUMS", "name:welcome"] });
check("Available, with the parts one would like", r.status === 200 && r.body.wishes.join() === "DRUMS,name:welcome", JSON.stringify(r.body));
r = await call(drummer, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["LEAD"] });
check("leading isn't a wish: one takes the place (issue #605)", r.status === 400, JSON.stringify(r.body));
r = await call(drummer, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["BASS_GUITAR"] });
check("a part the date doesn't list, that one doesn't play: refused", r.status === 400 && r.body.message.join().includes("BASS_GUITAR"), JSON.stringify(r.body));
r = await call(drummer, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["DRUMS", "PIANO"] });
check("…one one plays: an extra, kept as a wish (issue #605)", r.status === 200 && r.body.wishes.join() === "DRUMS,PIANO", JSON.stringify(r.body));
r = await call(drummer, "PUT", `${base}/answer`, { answer: "IF_NEEDED", note: "Late" });
check("wishes left out: kept", r.body.wishes.join() === "DRUMS,PIANO", JSON.stringify(r.body));
await call(leader, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["name:welcome"], note: "Can lead" });
r = await call(host, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["name:welcome"] });
r = await call(host, "PUT", `${base}/answer`, { answer: "UNAVAILABLE" });
check("Not available: no wishes", r.body.wishes.length === 0, JSON.stringify(r.body));
const mine = (await call(drummer, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === event.id);
check("the calendar: one's wishes, and what one may wish for", mine.myAnswer.wishes.join() === "DRUMS,PIANO" && mine.wishOptions.map((part) => part.part ?? part.name).join() === "Welcome,DRUMS,PIANO", JSON.stringify(mine));

// Without parts: one's own instruments.
const rehearsal = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Practice", date: plus(5), startTime: "19:00", timeZone: "UTC" })).body;
const loose = `/teams/${team.id}/events/${rehearsal.id}/dates/${plus(5)}`;
r = await call(drummer, "PUT", `${loose}/answer`, { answer: "AVAILABLE", wishes: ["PIANO"] });
check("no parts: what one plays", r.status === 200 && r.body.wishes.join() === "PIANO", JSON.stringify(r.body));
r = await call(drummer, "PUT", `${loose}/answer`, { answer: "AVAILABLE", wishes: ["HOST", "PIANO"] });
check("…not hosting: that role is gone (issue #605)", r.status === 400, JSON.stringify(r.body));
r = await call(drummer, "PUT", `${loose}/answer`, { answer: "AVAILABLE", wishes: ["BASS_GUITAR"] });
check("…not what one doesn't", r.status === 400, JSON.stringify(r.body));
const mineThere = (await call(drummer, "GET", `/users/me/event-dates?from=${plus(5)}&to=${plus(5)}`)).body.find((one) => one.eventId === rehearsal.id);
check("My calendar: what one may wish for", mineThere.wishOptions.map((part) => part.part).join() === "DRUMS,PIANO" && mineThere.myAnswer.wishes.join() === "PIANO", JSON.stringify(mineThere));
r = await call(admin, "GET", `${base}/answers`);
check("the admins' answers: everyone's wishes", r.body.find((one) => one.userId === drummer.id).wishes.join() === "DRUMS,PIANO", JSON.stringify(r.body));

// --- the set's page
const { setlistId } = (await call(admin, "POST", `${base}/set`)).body;
r = await call(admin, "GET", `/setlists/${setlistId}/availability`);
const of = (who) => r.body.members.find((one) => one.userId === who.id);
check(
  "the set: everyone's answer and wishes, notes for the admins",
  r.status === 200 && r.body.date === date && r.body.title === "Sunday" && of(drummer).answer === "IF_NEEDED" && of(drummer).note === "Late" && of(leader).wishes.join() === "name:welcome" && of(host).answer === "UNAVAILABLE" && of(quiet).answer === null && r.body.leaders.length === 0,
  JSON.stringify(r.body),
);
r = await call(leader, "GET", `/setlists/${setlistId}/availability`);
check("members who don't edit the set: not shown", r.status === 403, String(r.status));
const byHand = (await call(admin, "POST", "/setlists", { name: `By hand ${stamp}`, teamId: team.id })).body;
r = await call(admin, "GET", `/setlists/${byHand.id}/availability`);
check("a set not made for a date: nothing", r.status === 404, String(r.status));
r = await call(leader, "POST", `/setlists/${setlistId}/items`, { text: { title: "Welcome", body: "Hello" } });
check("a member doesn't edit the set", r.status === 403, String(r.status));

// --- the team's leaders that date (issue #605)
const place = (await call(leader, "POST", "/users/me/open-places", { teamId: team.id, eventId: event.id, date, part: "LEAD" })).body;
check("a member leads the date", place.partKey === "LEAD" && place.status === "ACCEPTED", JSON.stringify(place));
await call(admin, "POST", `${base}/lineup`, { userId: quiet.id, part: "DRUMS" });
let set = (await call(leader, "GET", `/setlists/${setlistId}`)).body;
check("…edits the set, without deleting it or giving it away", set.canEdit === true && set.canManage === false, JSON.stringify({ canEdit: set.canEdit, canManage: set.canManage }));
check("…the set list says so too", (await call(leader, "GET", "/setlists")).body.find((one) => one.id === setlistId)?.canEdit === true);
r = await call(leader, "POST", `/setlists/${setlistId}/items`, { text: { title: "Welcome", body: "Hello" } });
check("…adds to it", r.status === 201 || r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
r = await call(leader, "GET", `/setlists/${setlistId}/availability`);
check("…sees who can play, not the notes", r.status === 200 && r.body.members.every((one) => one.note === null) && r.body.leaders.map((one) => one.partKey).join() === "LEAD" && r.body.leadingParts.join() === "LEAD", JSON.stringify(r.body));
r = await call(leader, "DELETE", `/setlists/${setlistId}`);
check("…doesn't delete it", r.status === 403, String(r.status));
r = await call(leader, "PATCH", `/setlists/${setlistId}`, { teamId: null });
check("…or give it away", r.status === 403, String(r.status));
set = (await call(quiet, "GET", `/setlists/${setlistId}`)).body;
check("the drummer on the line-up views it, doesn't edit it", set.canEdit === false, JSON.stringify({ canEdit: set.canEdit }));
await call(leader, "DELETE", `/users/me/open-places/${place.id}`);
set = (await call(leader, "GET", `/setlists/${setlistId}`)).body;
check("giving the lead up: no longer edits it", set.canEdit === false, JSON.stringify({ canEdit: set.canEdit }));

// --- a team whose leaders don't edit its sets (issue #578): only its admins do
await call(leader, "POST", "/users/me/open-places", { teamId: team.id, eventId: event.id, date, part: "LEAD" });
r = await call(admin, "PATCH", `/teams/${team.id}/events/${event.id}`, { editsSet: false });
check("the event's leaders no longer edit the set", r.status === 200 && r.body.editsSet === false && (await call(leader, "GET", `/setlists/${setlistId}`)).body.canEdit === false, JSON.stringify(r.body.editsSet));
check("…its admins still do", (await call(admin, "GET", `/setlists/${setlistId}`)).body.canEdit === true);

await finish();
