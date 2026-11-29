// Required parts and open places (issue #528). A part an event needs can be
// required - a date whose line-up lacks it says it's missing - and opened to
// teams: the event's own team, or groups of its organisation, whose members
// put themselves on it while places are left, and may give it up again. The
// team's admins are told. Since issue #605 a team leads its events: its
// leading place (LEAD) is any member's, supervised or not, and it takes as
// many people as the event says.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Open places admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Open places planner");
const singer = await user("Open places singer");
const youth = await user("Open places youth");
const stranger = await user("Open places stranger");
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Open places church ${stamp}` })).body;
  const music = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true })).body;
  const youthGroup = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Youth ${stamp}` })).body;
  const elsewhere = (await call(stranger, "POST", "/teams", { name: `Elsewhere ${stamp}` })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omop${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmop${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(singer, music.id, 1);
  join(youth, youthGroup.id, 2);

  // --- what a part may say
  const date = plus(3);
  const make = (parts, team = {}) => call(planner, "POST", `/teams/${music.id}/events`, { title: "Sunday", date, startTime: "10:00", timeZone: "UTC", parts, ...team });
  let r = await make([{ part: "HOST", count: 1, openTo: [music.id] }]);
  check("the old roles aren't asked for any more: a team leads (issue #605)", r.status === 400 && r.body.message.join().includes("HOST"), JSON.stringify(r.body));
  r = await make([{ part: "LEAD", count: 1 }]);
  check("…nor its leading place, which is its leaders", r.status === 400 && r.body.message.join().includes("leaders"), JSON.stringify(r.body));
  r = await make([{ part: "DRUMS", count: 1, openTo: [elsewhere.id] }]);
  check("open only to the team or groups of its organisation", r.status === 400 && r.body.message.join().includes(elsewhere.id), JSON.stringify(r.body));
  r = await make(
    [
      { name: "Slides", count: 1, required: true, openTo: [music.id, youthGroup.id] },
      { name: "Media", count: 2, openTo: [youthGroup.id] },
    ],
    { leaders: 1, required: true },
  );
  check("required parts and open places kept", r.status === 201 && r.body.parts[0].required === true && r.body.parts[0].openTo.join() === `${music.id},${youthGroup.id}` && r.body.parts[1].required === undefined, JSON.stringify(r.body.parts));
  check("…and the team's leaders", r.body.leaders === 1 && r.body.required === true && r.body.leadSupervised === false, JSON.stringify(r.body));
  const event = r.body;

  // An event type keeps them too.
  r = await call(planner, "POST", `/teams/${music.id}/event-types`, { name: `Service ${stamp}`, parts: [{ name: "Slides", count: 1, required: true, openTo: [music.id] }] });
  check("an event type keeps them", r.status === 201 && r.body.parts[0].required === true && r.body.parts[0].openTo[0] === music.id, JSON.stringify(r.body));

  const dateOf = async (who) => (await call(who, "GET", `/teams/${music.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === event.id);
  let seen = await dateOf(singer);
  check("the date says what's missing: its leader, then the slides", seen.missing.join() === "LEAD,name:slides", JSON.stringify(seen.missing));
  check("…and what a member may take", seen.volunteerOptions.join() === "LEAD,name:slides", JSON.stringify(seen.volunteerOptions));

  // --- My calendar's open places
  let open = (await call(youth, "GET", `/users/me/open-places?from=${date}&to=${date}`)).body;
  check("another group's member: the places open to their group, not the team's leading place", open.map((one) => one.partKey).join() === "name:slides,name:media" && open.every((one) => one.guest && one.teamId === music.id), JSON.stringify(open));
  open = (await call(stranger, "GET", `/users/me/open-places?from=${date}&to=${date}`)).body;
  check("someone outside: none", open.length === 0, JSON.stringify(open));

  // --- taking one
  const take = (who, part) => call(who, "POST", "/users/me/open-places", { teamId: music.id, eventId: event.id, date, part });
  r = await take(youth, "LEAD");
  check("not a place that isn't open: another team's leading place", r.status === 400, JSON.stringify(r.body));
  r = await take(singer, "name:media");
  check("not one open to another group", r.status === 400, JSON.stringify(r.body));
  r = await take(stranger, "name:slides");
  check("not someone outside", r.status === 400, JSON.stringify(r.body));
  r = await take(singer, "name:slides");
  check("a member takes the slides: accepted", r.status === 201 && r.body.status === "ACCEPTED" && r.body.guest === null, JSON.stringify(r.body));
  const singerPlace = r.body.id;
  r = await take(youth, "name:slides");
  check("…no place left for another", r.status === 409, JSON.stringify(r.body));
  const told = await notes(planner, "VOLUNTEERED");
  check("the team's admins are told", told.length === 1 && told[0].data.by === "Open places singer", JSON.stringify(told));
  seen = await dateOf(singer);
  check("…no longer missing, and they may give it up", seen.missing.join() === "LEAD" && seen.lineup.find((one) => one.id === singerPlace)?.volunteered === true && seen.myAnswer.answer === "AVAILABLE", JSON.stringify(seen));

  r = await take(youth, "name:media");
  check("another group's member takes a media place: a guest of the date", r.status === 201 && r.body.guest === "account", JSON.stringify(r.body));
  const youthPlace = r.body.id;
  const mine = (await call(youth, "GET", `/users/me/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === event.id);
  check("…on their calendar, with the date's set", !!mine && mine.guest === true && !!mine.setlistId, JSON.stringify(mine));
  const set = await call(youth, "GET", `/setlists/${mine.setlistId}`);
  check("…which they see", set.status === 200, String(set.status));
  open = (await call(youth, "GET", `/users/me/open-places?from=${date}&to=${date}`)).body;
  check("…none left for them: they're on the media part, the slides are taken", open.length === 0, JSON.stringify(open));

  // --- giving it up
  r = await call(youth, "DELETE", `/users/me/open-places/${singerPlace}`);
  check("not someone else's place", r.status === 404, String(r.status));
  r = await call(youth, "DELETE", `/users/me/open-places/${youthPlace}`);
  check("one gives up a place one took", r.status === 204, String(r.status));
  check("…the admins are told", (await notes(planner, "VOLUNTEER_WITHDREW")).length === 1);
  check("…and no longer sees the set", (await call(youth, "GET", `/setlists/${mine.setlistId}`)).status !== 200);
  const placed = (await call(planner, "POST", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup`, { userId: singer.id, part: "name:media" })).body;
  r = await call(singer, "DELETE", `/users/me/open-places/${placed.id}`);
  check("a place the admins gave: not given up this way", r.status === 404, String(r.status));

  // --- a team that has its members' offers confirmed (issue #559)
  r = await call(planner, "PATCH", `/teams/${youthGroup.id}/group`, { confirmOffers: true });
  check("a team has its members' offers confirmed", r.status === 200, JSON.stringify(r.body));
  check("…its organisation shows it", (await call(planner, "GET", `/organizations/${org.id}`)).body.teams.find((one) => one.id === youthGroup.id)?.confirmOffers === true);
  r = await take(youth, "name:media");
  check("an offer through it waits for an admin", r.status === 201 && r.body.status === "PENDING", JSON.stringify(r.body));
  const offer = r.body.id;
  check("…the admins are asked to confirm it", (await notes(planner, "OFFER_TO_CONFIRM")).length === 1);
  r = await call(youth, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup/${offer}/response`, { status: "ACCEPTED" });
  check("…not by the one who offered", r.status === 403, String(r.status));
  r = await call(singer, "POST", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup/${offer}/confirm`);
  check("…nor by a member", r.status === 403, String(r.status));
  r = await call(planner, "POST", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup/${offer}/confirm`);
  check("an admin confirms it", r.status === 201 && r.body.status === "ACCEPTED", JSON.stringify(r.body));
  check("…and they're told", (await notes(youth, "OFFER_CONFIRMED")).length === 1);
  r = await call(planner, "POST", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup/${offer}/confirm`);
  check("…once", r.status === 404, String(r.status));

  // --- the team's leading place (issue #605): any member leads, supervised waits for an admin
  r = await take(singer, "LEAD");
  check("a member leads the date: accepted, the team's admins told", r.status === 201 && r.body.status === "ACCEPTED", JSON.stringify(r.body));
  const leading = r.body.id;
  seen = await dateOf(singer);
  check("…nothing missing any more", seen.missing.length === 0 && seen.team.leaders === 1, JSON.stringify(seen));
  const second = await user("Open places second");
  join(second, music.id, 3);
  r = await call(planner, "PATCH", `/teams/${music.id}/events/${event.id}`, { leaders: 2, leadSupervised: true });
  check("two leaders, supervised", r.status === 200 && r.body.leaders === 2 && r.body.leadSupervised === true, JSON.stringify(r.body));
  r = await take(second, "LEAD");
  check("…asking to lead waits for an admin", r.status === 201 && r.body.status === "PENDING", JSON.stringify(r.body));
  r = await call(planner, "POST", `/teams/${music.id}/events/${event.id}/dates/${date}/lineup/${r.body.id}/confirm`);
  check("…who confirms it", r.status === 201 && r.body.status === "ACCEPTED", JSON.stringify(r.body));

  // --- the people a team takes (issue #605)
  r = await call(planner, "PATCH", `/teams/${music.id}/events/${event.id}`, { peopleMin: 2, peopleMax: 3 });
  seen = await dateOf(singer);
  check("the date counts the team's people: on its line-up and joined, each once", r.status === 200 && seen.team.on === 3 && seen.team.full === true && seen.team.short === 0, JSON.stringify(seen.team));
  const late = await user("Open places late");
  join(late, music.id, 4);
  r = await call(late, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/answer`, { answer: "AVAILABLE" });
  check("a full team: nobody else joins", r.status === 409, JSON.stringify(r.body));
  r = await call(late, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/answer`, { answer: "IF_NEEDED" });
  check("…they can be there if needed", r.status === 200, JSON.stringify(r.body));
  r = await call(planner, "PATCH", `/teams/${music.id}/events/${event.id}`, { peopleMin: 4, peopleMax: 2 });
  check("a max below the min: refused", r.status === 400, JSON.stringify(r.body));

  // --- one date's own numbers ("Change for this date")
  r = await call(planner, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/team`, { leaders: 1, peopleMax: 5 });
  check("one date's own leaders and people", r.status === 200 && r.body.team.leaders === 1 && r.body.team.peopleMax === 5 && r.body.team.own.leaders === 1, JSON.stringify(r.body.team));
  r = await call(singer, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/team`, { leaders: 3 });
  check("…the team's admins only", r.status === 403, String(r.status));
  r = await call(late, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/answer`, { answer: "AVAILABLE" });
  check("…room for one more that date", r.status === 200, JSON.stringify(r.body));

  // --- Can't (issue #605): one's own places go, those given are declined
  r = await call(singer, "PUT", `/teams/${music.id}/events/${event.id}/dates/${date}/answer`, { answer: "UNAVAILABLE" });
  seen = await dateOf(planner);
  const singerOn = seen.lineup.filter((one) => one.userId === singer.id);
  check("Can't: the singer leaves the places they took, declines the one given", r.status === 200 && !singerOn.some((one) => one.id === leading) && singerOn.length === 1 && singerOn[0].status === "DECLINED", JSON.stringify(singerOn));

  // An event stored as #605's migration left one that asked for nothing:
  // [null] for its parts. Open places and the calendar read past it.
  const bare = (await make([], { leaders: 1 })).body;
  sql(`update "TeamEvent" set parts='[null]' where id='${bare.id}'`);
  r = await call(singer, "GET", `/users/me/open-places?from=${date}&to=${date}`);
  check("a stored [null] for parts: open places still answer, the leading place offered", r.status === 200 && r.body.some((one) => one.eventId === bare.id && one.partKey === "LEAD"), `${r.status} ${JSON.stringify(r.body)}`);
  r = await call(singer, "GET", `/teams/${music.id}/event-dates?from=${date}&to=${date}`);
  check("…and the team's calendar", r.status === 200 && r.body.find((one) => one.eventId === bare.id)?.parts.map((part) => part.part).join() === "LEAD", `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);

  await call(admin, "DELETE", `/admin/organizations/${org.id}`);
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
await finish();
