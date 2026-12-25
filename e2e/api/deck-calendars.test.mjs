// A calendar on a slide (issue #650): the coming events of an organisation or a
// team, with or without the teams under it, by type - only those marked "Shown
// on screens", never a rehearsal, a note or a home's address, whoever looks;
// who sets it up is told what's left out and what they may mark. It goes with
// the deck where it's read, in a set and on its public link, and nobody puts
// someone else's calendar on a slide.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("Deckcal global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const alice = await user("Deckcal alice");
const member = await user("Deckcal member");
const outsider = await user("Deckcal outsider");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = await api(alice, "POST", "/organizations", { name: `Calendar church ${stamp}` });
sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omdc${member.id}', '${org.id}', '${member.id}', 'MEMBER', now(), now())`);
const newTeam = (name) => api(alice, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, adminUserId: alice.id });
const youth = await newTeam("Youth");
const kids = await newTeam("Kids");
const secret = await newTeam("Secret");
sql(`update "Team" set "parentId"='${youth.id}' where id in ('${kids.id}', '${secret.id}')`);
sql(`update "Team" set joining='HIDDEN' where id='${secret.id}'`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmdc${member.id}', '${youth.id}', '${member.id}', 'MEMBER', now(), now())`);

const at = (title, days, fields = {}) => ({ title, date: plus(days), startTime: "18:00", durationMinutes: 60, timeZone: "UTC", ...fields });
const event = (team, title, days, fields) => api(alice, "POST", `/teams/${team.id}/events`, at(title, days, fields));
const type = await api(alice, "POST", `/teams/${youth.id}/event-types`, { name: "Youth night", onScreens: true });
check("a type says whether its events are shown on screens", type.onScreens === true, JSON.stringify(type));
const night = await event(youth, "Youth night", 2, { typeId: type.id, onScreens: true, place: "The hall", note: "Bring the keys", repeat: { everyWeeks: 1, until: plus(9) } });
const meeting = await event(youth, "Leaders' meeting", 3);
check("an event isn't shown on screens until it's said", night.onScreens === true && meeting.onScreens === false, JSON.stringify([night.onScreens, meeting.onScreens]));
await event(youth, "Practice", 0, { rehearsalFor: { eventId: night.id, daysBefore: 1 } });
await event(kids, "Kids' party", 4, { onScreens: true });
await event(secret, "Surprise", 5, { onScreens: true });
const orgEvent = await api(alice, "POST", `/organizations/${org.id}/events`, at("Christmas lunch", 6, { hostUserId: alice.id, onScreens: true, needs: [{ teamId: youth.id, parts: [] }, { teamId: kids.id, parts: [] }] }));
check("…an organisation's too", orgEvent.onScreens === true, JSON.stringify(orgEvent));

const preview = (who, calendar) => call(who, "POST", "/deck-calendars/preview", calendar);
const titles = (events) => events.map((one) => one.title);
const same = (is, wanted) => JSON.stringify(is) === JSON.stringify(wanted);

// --- which events
let r = await preview(alice, { teamId: youth.id });
check("a team's calendar has its events shown on screens, each date, and its part of the organisation's", r.status === 200 && same(titles(r.body.events), ["Youth night", "Christmas lunch", "Youth night"]), JSON.stringify(r.body));
check("…with when and where, and whose", same(Object.keys(r.body.events[0]).sort(), ["date", "endsAt", "id", "place", "startsAt", "team", "timeZone", "title"]) && r.body.events[0].place === "The hall" && r.body.events[0].team === youth.name && r.body.events[1].team === null, JSON.stringify(r.body.events));
check("…and what it leaves out, to mark; never a rehearsal", same(r.body.leftOut.map((one) => [one.title, one.canShow]), [["Leaders' meeting", true]]), JSON.stringify(r.body.leftOut));
r = await preview(member, { teamId: youth.id });
check("a member is told, but can't mark it", same(r.body.leftOut.map((one) => [one.title, one.canShow]), [["Leaders' meeting", false]]) && (await call(member, "PATCH", `/teams/${youth.id}/events/${meeting.id}`, { onScreens: true })).status === 403, JSON.stringify(r.body));
r = await preview(alice, { teamId: youth.id, subTeams: true });
check("with its sub-teams, theirs too, but a hidden one's; an organisation's event once", same(titles(r.body.events), ["Youth night", "Kids' party", "Christmas lunch", "Youth night"]), JSON.stringify(titles(r.body.events)));
r = await preview(alice, { teamId: youth.id, subTeams: true, typeIds: [type.id] });
check("only a type's", same(titles(r.body.events), ["Youth night", "Youth night"]), JSON.stringify(titles(r.body.events)));
r = await preview(member, { organizationId: org.id });
check("an organisation's own events", same(titles(r.body.events), ["Christmas lunch"]), JSON.stringify(r.body));
r = await preview(member, { organizationId: org.id, subTeams: true });
check("…with its teams'", same(titles(r.body.events), ["Youth night", "Kids' party", "Christmas lunch", "Youth night"]), JSON.stringify(titles(r.body.events)));
check("someone from outside doesn't read it", (await preview(outsider, { organizationId: org.id })).status === 404 && (await preview(outsider, { teamId: youth.id })).status === 404);
const sources = await api(member, "GET", "/deck-calendars");
check("who sets one up chooses among their organisations, the teams they see and the types", sources.organizations.some((one) => one.id === org.id) && sources.teams.some((one) => one.id === youth.id && one.hasSubTeams) && !sources.teams.some((one) => one.id === secret.id) && sources.types.some((one) => one.id === type.id), JSON.stringify(sources));
check("…nobody else's", !(await api(outsider, "GET", "/deck-calendars")).organizations.some((one) => one.id === org.id));

// --- marked, changed, cancelled
await call(alice, "PATCH", `/teams/${youth.id}/events/${meeting.id}`, { onScreens: true });
check("marked, it shows", titles((await preview(alice, { teamId: youth.id })).body.events).includes("Leaders' meeting"));
await call(alice, "PATCH", `/teams/${youth.id}/events/${meeting.id}`, { onScreens: false });
r = await call(alice, "PATCH", `/organizations/${org.id}/events/${orgEvent.id}`, { onScreens: false });
check("an organisation's, no longer marked, is left out", r.status === 200 && same((await preview(alice, { organizationId: org.id })).body.leftOut.map((one) => [one.kind, one.title, one.canShow]), [["organization", "Christmas lunch", true]]), JSON.stringify(r.body));
await call(alice, "PATCH", `/organizations/${org.id}/events/${orgEvent.id}`, { onScreens: true });

// --- somewhere that's a home
const home = await api(alice, "POST", "/locations", { organizationId: org.id, name: "12 Mill Lane", home: true, timeZone: "UTC" });
const group = await event(youth, "Home group", 1, { onScreens: true, locationId: home.id, place: "12 Mill Lane" });
r = await preview(alice, { teamId: youth.id });
check("an event at someone's home shows without its address", home.home === true && r.body.events[0]?.title === "Home group" && r.body.events[0].place === null, JSON.stringify([home, r.body.events[0]]));
await call(alice, "DELETE", `/teams/${youth.id}/events/${group.id}`);

// --- on a slide
const calendar = (id, calendar) => ({ id, kind: "widget", widget: "calendar", x: 100, y: 100, w: 900, h: 600, options: { calendar } });
const withCalendar = async (who, deck, filter) => call(who, "PATCH", `/decks/${deck.id}`, { document: { ...(await api(who, "GET", `/decks/${deck.id}`)).document, slides: [{ id: "sld_a", elements: [calendar("el_a", filter)] }] } });
const deck = await api(member, "POST", "/decks", { name: "Notices" });
r = await withCalendar(member, deck, { teamId: youth.id, when: "next-week" });
check("a member puts their team's calendar on a slide", r.status === 200, JSON.stringify(r.body).slice(0, 300));
const events = (calendars) => Object.values(calendars ?? {}).map(titles);
r = await api(member, "GET", `/decks/${deck.id}`);
check("the deck comes with its events", same(events(r.calendars), [["Youth night", "Christmas lunch", "Youth night"]]), JSON.stringify(r.calendars));
check("…never a note", !JSON.stringify(r.calendars).includes("keys"));
const theirs = await api(outsider, "POST", "/decks", { name: "Not mine" });
r = await withCalendar(outsider, theirs, { teamId: youth.id });
check("someone else's calendar is refused", r.status >= 400 && r.status < 500, `${r.status} ${JSON.stringify(r.body)}`);
r = await withCalendar(outsider, theirs, { when: "week" });
check("one without a team yet is kept", r.status === 200, JSON.stringify(r.body).slice(0, 300));
const link = await call(member, "PUT", `/decks/${deck.id}/link`, {});
const visited = await fetch(`${API}/public/decks/${link.body.link?.token}`);
r = { status: visited.status, body: await visited.json() };
check("a public link has them", r.status === 200 && same(events(r.body.calendars), [["Youth night", "Christmas lunch", "Youth night"]]), JSON.stringify([link.status, link.body, r.status, r.body]).slice(0, 400));
const set = await api(member, "POST", "/setlists", { name: `Sunday ${stamp}` });
const item = (await api(member, "POST", `/setlists/${set.id}/items`, { deckId: deck.id })).items[0];
const view = await api(member, "GET", `/setlists/${set.id}/items/${item.id}/song`);
check("…and a set", same(events(view.deck.calendars), [["Youth night", "Christmas lunch", "Youth night"]]), JSON.stringify(view.deck).slice(0, 300));
await call(admin, "DELETE", "/admin/organizations/settings");
finish();
