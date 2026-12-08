// How an organisation's members get into its teams (issue #664): an open team
// is joined at once (its admins told); one on request is asked, with a word,
// and its admins accept (the one who asked is in, and told) or decline (with
// why, and they may ask again); one by invitation is listed but not joined;
// a hidden one is seen only by its members and the organisation's admins -
// not in its groups, not in its events' groups. A team in no organisation
// keeps being joined only by invitation, as before.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const admin = await user("team-joining global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("team-joining boss");
const lead = await user("team-joining lead");
const anna = await user("team-joining anna");
const ben = await user("team-joining ben");
const stranger = await user("team-joining stranger");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Joining church ${stamp}` })).body;
const orgLink = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [lead, anna, ben]) await call(one, "POST", `/organizations/join/${orgLink.token}`);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);
const groupsSeenBy = async (who) => (await call(who, "GET", `/organizations/${org.id}`)).body.teams;

const make = async (name, joining) => {
  const r = await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, adminUserId: lead.id, ...(joining ? { joining } : {}) });
  check(`a group made ${joining ?? "by default"}`, r.status === 201, JSON.stringify(r.body));
  return r.body;
};
const welcome = await make("Welcome", "OPEN");
const choir = await make("Choir", "REQUEST");
const band = await make("Band");
const elders = await make("Elders", "HIDDEN");

// --- what each sees
let groups = await groupsSeenBy(anna);
const seen = (id) => groups.find((team) => team.id === id);
check("by default a group is joined by invitation, as before", seen(band.id)?.joining === "INVITE", JSON.stringify(seen(band.id)));
check("a member sees the open, on-request and invitation groups, with how each is joined", seen(welcome.id)?.joining === "OPEN" && seen(choir.id)?.joining === "REQUEST" && !!seen(band.id), JSON.stringify(groups.map((team) => [team.name, team.joining])));
check("…but not the hidden one", !seen(elders.id), JSON.stringify(groups.map((team) => team.name)));
check("…nor how many ask to join (for those who run a team only)", seen(choir.id)?.pendingRequests === undefined, JSON.stringify(seen(choir.id)));
let r = await call(anna, "GET", "/organizations/mine");
groups = await groupsSeenBy(boss);
check("the organisation's admins see the hidden group", !!groups.find((team) => team.id === elders.id), JSON.stringify(groups.map((team) => team.name)));
groups = await groupsSeenBy(lead);
check("…and so do its members", !!groups.find((team) => team.id === elders.id));

// --- open: joined at once
r = await call(anna, "POST", `/teams/${welcome.id}/join`, { role: "ADMIN" });
check("joining an open team as its admin: refused", r.status === 403, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${welcome.id}/join`, { role: "MEMBER" });
check("an open team is joined at once, as a member", (r.status === 200 || r.status === 201) && r.body.currentUserRole === "MEMBER", JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${welcome.id}/join`, { role: "MEMBER" });
check("…joining again changes nothing", (r.status === 200 || r.status === 201) && r.body.currentUserRole === "MEMBER", JSON.stringify(r.body));
const joined = await notes(lead, "TEAM_JOINED_OPEN");
check("…its admins are told, once", joined.length === 1 && joined[0].data.by === "team-joining anna" && joined[0].data.organization === org.name && joined[0].url === `/teams/${welcome.id}`, JSON.stringify(joined));
check("…and it's hers now", (await groupsSeenBy(anna)).find((team) => team.id === welcome.id)?.mine === true);
r = await call(stranger, "POST", `/teams/${welcome.id}/join`, { role: "MEMBER" });
check("someone outside the organisation can't join it", r.status === 404, JSON.stringify(r.body));

// --- by invitation, hidden: not joined by asking or joining
r = await call(anna, "POST", `/teams/${band.id}/join`, { role: "MEMBER" });
check("a team by invitation isn't joined freely", r.status === 403, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${band.id}/join-requests`, {});
check("…nor asked", r.status === 403, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${elders.id}/join`, { role: "MEMBER" });
check("a hidden team isn't there for her at all", r.status === 404, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${elders.id}/join-requests`, {});
check("…nor to ask", r.status === 404, JSON.stringify(r.body));
const eldersLink = (await call(lead, "POST", `/teams/${elders.id}/invite-links`, { role: "MEMBER" })).body;
r = await call(ben, "POST", `/teams/join/${eldersLink.token}`);
check("a hidden team is joined by its invite link", r.status === 201 || r.status === 200, JSON.stringify(r.body));
check("…and then he sees it", !!(await groupsSeenBy(ben)).find((team) => team.id === elders.id));

// --- on request: asked, accepted or declined
r = await call(anna, "POST", `/teams/${choir.id}/join`, { role: "MEMBER" });
check("a team on request isn't joined freely", r.status === 403, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${choir.id}/join-requests`, { message: "I sang alto at my old church" });
check("she asks to join, with a word", r.status === 204, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${choir.id}/join-requests`, { message: "again" });
check("…asking twice keeps one ask", r.status === 204);
const asked = await notes(lead, "TEAM_JOIN_REQUESTED");
check("…its admins are told, once, with her word", asked.length === 1 && asked[0].data.note === "I sang alto at my old church" && asked[0].url === `/teams/${choir.id}#join-requests`, JSON.stringify(asked));
check("…she sees she asked", (await groupsSeenBy(anna)).find((team) => team.id === choir.id)?.myRequest?.status === "PENDING");
check("…its admin sees one asking", (await groupsSeenBy(lead)).find((team) => team.id === choir.id)?.pendingRequests === 1);
check("…and so does the organisation's admin", (await groupsSeenBy(boss)).find((team) => team.id === choir.id)?.pendingRequests === 1);
r = await call(anna, "GET", `/teams/${choir.id}/join-requests`);
check("only those who run it list the asks", r.status === 403, String(r.status));
r = await call(lead, "GET", `/teams/${choir.id}/join-requests`);
check("its admin lists them: who and what they said, no address", r.status === 200 && r.body.length === 1 && r.body[0].user.id === anna.id && r.body[0].message === "I sang alto at my old church" && !("email" in r.body[0].user), JSON.stringify(r.body));
const annaAsk = r.body[0];

r = await call(anna, "DELETE", `/teams/${choir.id}/join-requests/mine`);
check("she takes it back", r.status === 204 && (await groupsSeenBy(anna)).find((team) => team.id === choir.id)?.myRequest === null);
r = await call(lead, "POST", `/teams/${choir.id}/join-requests/${annaAsk.id}/accept`);
check("…a taken-back ask can't be accepted", r.status === 404, String(r.status));

await call(anna, "POST", `/teams/${choir.id}/join-requests`, {});
await call(ben, "POST", `/teams/${choir.id}/join-requests`, {});
let waiting = (await call(lead, "GET", `/teams/${choir.id}/join-requests`)).body;
const fromAnna = waiting.find((one) => one.user.id === anna.id);
const fromBen = waiting.find((one) => one.user.id === ben.id);
r = await call(lead, "POST", `/teams/${choir.id}/join-requests/${fromAnna.id}/accept`);
check("accepted: she's in", r.status === 204 && (await call(anna, "GET", `/teams/${choir.id}`)).body.currentUserRole === "MEMBER", String(r.status));
check("…and told", (await notes(anna, "TEAM_JOIN_ACCEPTED"))[0]?.data.team === choir.name);
r = await call(lead, "POST", `/teams/${choir.id}/join-requests/${fromBen.id}/decline`, { reason: "We're full until September" });
check("declined, with why", r.status === 204, String(r.status));
const declined = (await notes(ben, "TEAM_JOIN_DECLINED"))[0];
check("…he's told why", declined?.data.note === "We're full until September" && declined.url === `/organizations/${org.id}#groups`, JSON.stringify(declined));
const benSees = (await groupsSeenBy(ben)).find((team) => team.id === choir.id);
check("…and sees it on the team's line", benSees?.myRequest?.status === "DECLINED" && benSees.myRequest.declineReason === "We're full until September" && benSees.mine === false, JSON.stringify(benSees));
check("…nobody waits now", (await call(lead, "GET", `/teams/${choir.id}/join-requests`)).body.length === 0);
r = await call(ben, "POST", `/teams/${choir.id}/join-requests`, {});
check("he may ask again", r.status === 204 && (await groupsSeenBy(ben)).find((team) => team.id === choir.id)?.myRequest?.status === "PENDING");
r = await call(boss, "POST", `/teams/${choir.id}/join-requests/${(await call(boss, "GET", `/teams/${choir.id}/join-requests`)).body[0].id}/accept`);
check("the organisation's admin answers too", r.status === 204 && (await call(ben, "GET", `/teams/${choir.id}`)).body.currentUserRole === "MEMBER", String(r.status));

// --- changing how it's joined
r = await call(anna, "PATCH", `/teams/${band.id}/group`, { joining: "OPEN" });
check("only those who run it change how it's joined", r.status === 403, String(r.status));
r = await call(lead, "PATCH", `/teams/${band.id}/group`, { joining: "HIDDEN" });
check("its admin hides it", r.status === 200 && !(await groupsSeenBy(anna)).find((team) => team.id === band.id), JSON.stringify(r.body));
r = await call(lead, "PATCH", `/teams/${band.id}/group`, { joining: "SECRET" });
check("…an unknown way is refused", r.status === 400, JSON.stringify(r.body));

// --- a hidden group is out of the organisation's events for others
const date = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
r = await call(boss, "POST", `/organizations/${org.id}/events`, { title: "Sunday service", date, startTime: "10:00", timeZone: "UTC", hostUserId: boss.id, needs: [{ teamId: welcome.id, parts: [] }, { teamId: elders.id, parts: [] }] });
check("an organisation event needs an open group and a hidden one", r.status === 201, JSON.stringify(r.body));
const eventsFor = async (who) => (await call(who, "GET", `/organizations/${org.id}/events`)).body;
const groupsOf = (event) => (event.needs ?? event.groups ?? event.teams ?? []).map((one) => one.teamId);
let events = await eventsFor(anna);
check("a member sees the event without the hidden group", events.length === 1 && groupsOf(events[0]).includes(welcome.id) && !groupsOf(events[0]).includes(elders.id), JSON.stringify(events[0]).slice(0, 400));
events = await eventsFor(boss);
check("…the organisation's admin sees both", groupsOf(events[0]).includes(elders.id), JSON.stringify(events[0]).slice(0, 400));
let dates = (await call(anna, "GET", `/organizations/${org.id}/event-dates?from=${date}&to=${date}`)).body;
check("…its dates too, for her without the hidden group", dates.length === 1 && dates[0].groups.every((one) => one.teamId !== elders.id) && dates[0].groups.some((one) => one.teamId === welcome.id), JSON.stringify(dates).slice(0, 400));
dates = (await call(ben, "GET", `/organizations/${org.id}/event-dates?from=${date}&to=${date}`)).body;
check("…and with it for one of its members", dates[0]?.groups.some((one) => one.teamId === elders.id), JSON.stringify(dates).slice(0, 400));
const org2 = (await call(boss, "GET", `/organizations/${org.id}`)).body;
const annaOrg = (await call(anna, "GET", `/organizations/${org.id}`)).body;
check("hidden groups aren't counted for anyone", annaOrg.teamCount === org2.teamCount && annaOrg.teamCount === 2, JSON.stringify([annaOrg.teamCount, org2.teamCount]));

// --- a team in no organisation: as before
const own = (await call(anna, "POST", "/teams", { name: `Own band ${stamp}` })).body;
r = await call(anna, "PATCH", `/teams/${own.id}/group`, { joining: "OPEN" });
check("a team in no organisation can't be opened: joined by invitation only", r.status === 400, JSON.stringify(r.body));
r = await call(ben, "POST", `/teams/${own.id}/join`, { role: "MEMBER" });
check("…nor joined without its invite link", r.status === 404, JSON.stringify(r.body));
r = await call(ben, "POST", `/teams/${own.id}/join-requests`, {});
check("…nor asked", r.status === 404, JSON.stringify(r.body));
const ownLink = (await call(anna, "POST", `/teams/${own.id}/invite-links`, { role: "MEMBER" })).body;
r = await call(ben, "POST", `/teams/join/${ownLink.token}`);
check("…its invite link works as before", (r.status === 201 || r.status === 200) && (await notes(anna, "TEAM_JOINED")).length === 1, JSON.stringify(r.body));

finish();
