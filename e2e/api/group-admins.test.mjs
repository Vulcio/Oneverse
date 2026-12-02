// An organisation's admins run its groups without being in them (issue #619):
// a group they make doesn't take them in; they name its admin (someone in the
// organisation, told), or none - then they run it; from outside they manage
// its members, events and dates' sets, see its dates, but neither answer for
// it nor reach its own songs; they join it, as a member or an admin, and
// leave it again, still running it. A group needn't keep an admin of its own.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const admin = await user("group-admins global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("group-admins boss");
const lead = await user("group-admins lead");
const member = await user("group-admins member");
const outsider = await user("group-admins outsider");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Group admins church ${stamp}` })).body;
const orgLink = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
await call(lead, "POST", `/organizations/join/${orgLink.token}`);
await call(member, "POST", `/organizations/join/${orgLink.token}`);

// --- making a group without being in it
let r = await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Hosts ${stamp}` });
const hosts = r.body;
check("an organisation admin's new group doesn't take them in: they run it from outside", r.status === 201 && hosts.currentUserRole === null && hosts.canManage === true && hosts.adminCount === 0, JSON.stringify(r.body));
r = await call(boss, "GET", `/teams/${hosts.id}/members`);
check("…nobody in it yet", r.status === 200 && r.body.length === 0, JSON.stringify(r.body));
r = await call(boss, "GET", "/teams?all=true");
check("…and it isn't among their own teams", r.status === 200 && !r.body.some((team) => team.id === hosts.id), JSON.stringify(r.body.map((team) => team.name)));

r = await call(boss, "POST", `/organizations/${org.id}/groups`, { name: "Astray", adminUserId: outsider.id });
check("its admin must be in the organisation", r.status === 400, JSON.stringify(r.body));
r = await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: lead.id });
const music = r.body;
check("with an admin named: they're its admin, the organisation admin still isn't in it", r.status === 201 && music.currentUserRole === null && music.canManage === true && music.adminCount === 1, JSON.stringify(r.body));
r = await call(lead, "GET", `/teams/${music.id}`);
check("…the named admin runs it as its member", r.status === 200 && r.body.currentUserRole === "ADMIN" && r.body.canManage === true, JSON.stringify(r.body));
const told = (await call(lead, "GET", "/users/me/notifications?limit=50")).body.items.filter((item) => item.kind === "TEAM_ROLE_CHANGED");
check("…and is told", told.some((item) => item.url === `/teams/${music.id}`), JSON.stringify(told));

// --- managing it from outside
r = await call(boss, "PATCH", `/teams/${hosts.id}`, { description: "Welcome and announcements" });
check("they change it", r.status === 200 && r.body.description === "Welcome and announcements", JSON.stringify(r.body));
const link = (await call(boss, "POST", `/teams/${hosts.id}/invite-links`, { role: "MEMBER" })).body;
r = await call(member, "POST", `/teams/join/${link.token}`);
check("they invite people", r.status === 201 || r.status === 200, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/teams/${hosts.id}/members/${member.id}`, { role: "ADMIN" });
check("they make someone its admin", r.status === 200 && r.body.role === "ADMIN", JSON.stringify(r.body));
r = await call(boss, "PATCH", `/teams/${hosts.id}/members/${member.id}`, { role: "MEMBER" });
check("…and back: a group needn't keep an admin of its own", r.status === 200 && r.body.role === "MEMBER", JSON.stringify(r.body));
const position = (await call(boss, "POST", `/teams/${hosts.id}/positions`, { name: "Welcome desk" })).body;
r = await call(boss, "PUT", `/teams/${hosts.id}/members/${member.id}/positions`, { positionIds: [position.id] });
check("they set its members' positions", r.status === 200 && r.body.positionIds.length === 1, JSON.stringify(r.body));

const date = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
r = await call(boss, "POST", `/teams/${hosts.id}/events`, { title: "Sunday welcome", date, startTime: "09:30", timeZone: "UTC", withSet: true });
const event = r.body;
check("they plan its events", r.status === 201 && !!event.id, JSON.stringify(r.body));
r = await call(boss, "GET", `/teams/${hosts.id}/event-dates?from=${date}&to=${date}`);
check("they see its dates", r.status === 200 && r.body.length === 1, JSON.stringify(r.body));
r = await call(boss, "POST", `/teams/${hosts.id}/events/${event.id}/dates/${date}/set`);
const setlistId = r.body.setlistId;
check("they make a date's set", r.status === 201 && !!setlistId, JSON.stringify(r.body));
r = await call(boss, "POST", `/setlists/${setlistId}/items`, { text: { title: "Welcome", body: "Good morning" } });
check("…and plan it", r.status === 201, JSON.stringify(r.body));
r = await call(boss, "GET", `/users/me/event-dates/${event.id}/${date}`);
check("a date's page opens for them", r.status === 200 && r.body.eventId === event.id && r.body.isAdmin === true, JSON.stringify(r.body).slice(0, 300));
r = await call(boss, "GET", `/users/me/event-dates?from=${date}&to=${date}`);
check("…but its dates aren't on their own calendar", r.status === 200 && !r.body.some((one) => one.eventId === event.id), JSON.stringify(r.body).slice(0, 300));
r = await call(boss, "PUT", `/teams/${hosts.id}/events/${event.id}/dates/${date}/answer`, { answer: "AVAILABLE" });
check("they don't answer for a group they're not in", r.status === 403, JSON.stringify(r.body));

// --- its own songs stay its members'
r = await call(boss, "POST", "/songbooks", { name: "Music's book", kind: "SIMPLE", teamId: music.id });
check("they don't make a Songverse group's songbooks", r.status === 403, JSON.stringify(r.body));
const song = (await call(lead, "POST", "/song-versions", { title: `Music's song ${stamp}`, language: "en", artists: ["Test Artist"], teamId: music.id })).body;
r = await call(boss, "GET", `/song-versions/${song.id}`);
check("…nor open its songs", r.status === 404 || r.status === 403, String(r.status));

// --- who doesn't run it
r = await call(member, "POST", `/teams/${music.id}/events`, { title: "Rehearsal", date, startTime: "18:00", timeZone: "UTC" });
check("a member of the organisation who isn't its admin doesn't run its groups", r.status === 403, JSON.stringify(r.body));
r = await call(member, "GET", `/teams/${music.id}`);
check("…nor sees a group they're not in", r.status === 403 || r.status === 404, String(r.status));

// --- joining, and leaving while still running it
r = await call(boss, "POST", `/teams/${hosts.id}/join`, { role: "MEMBER" });
check("they join it as a member", r.status === 201 && r.body.currentUserRole === "MEMBER" && r.body.canManage === true, JSON.stringify(r.body));
r = await call(boss, "PUT", `/teams/${hosts.id}/events/${event.id}/dates/${date}/answer`, { answer: "AVAILABLE" });
check("…then answer for its dates", r.status === 200, JSON.stringify(r.body));
r = await call(boss, "POST", `/teams/${hosts.id}/join`, { role: "ADMIN" });
check("…or as its admin", r.status === 201 && r.body.currentUserRole === "ADMIN" && r.body.adminCount === 1, JSON.stringify(r.body));
r = await call(boss, "POST", `/teams/${hosts.id}/leave`);
check("they leave it, though its only admin", r.status === 204, JSON.stringify(r.body));
r = await call(boss, "GET", `/teams/${hosts.id}`);
check("…and still run it", r.status === 200 && r.body.currentUserRole === null && r.body.canManage === true && r.body.adminCount === 0, JSON.stringify(r.body));
r = await call(lead, "POST", `/teams/${music.id}/join`, { role: "ADMIN" });
check("joining this way is for who runs it from the organisation", r.status === 403 || r.status === 400 || (r.status === 201 && r.body.currentUserRole === "ADMIN"), JSON.stringify(r.body));
r = await call(member, "POST", `/teams/${music.id}/join`, { role: "ADMIN" });
check("…not for an organisation's member", r.status === 403, JSON.stringify(r.body));

// --- a team outside any organisation keeps its admin
const own = (await call(lead, "POST", "/teams", { name: `Own band ${stamp}` })).body;
r = await call(lead, "POST", `/teams/${own.id}/leave`);
check("a team of its own still needs an admin", r.status === 409, JSON.stringify(r.body));

finish();
