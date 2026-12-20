// Adding people already on the server to a team (issue #766): whoever runs it
// finds them among the organisation's members and their own connections, by
// name and picture only; they're told and are in only once they accept (with
// the role they were added with), and may decline (whoever added them is
// told, and may add them again). Strangers can't be found nor added; the
// invitation can be taken back while it waits.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const admin = await user("team-add global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("team-add boss");
const anna = await user("team-add anna");
const ben = await user("team-add ben");
const friend = await user("team-add friend");
const stranger = await user("team-add stranger");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Adding church ${stamp}` })).body;
const orgLink = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [anna, ben]) await call(one, "POST", `/organizations/join/${orgLink.token}`);
// The boss's friend, connected in People, not in the organisation.
await call(boss, "POST", "/people/requests", { email: friend.email });
const asked = (await call(friend, "GET", "/users/me/notifications?limit=50")).body.items.find((item) => item.kind === "CONNECTION_REQUESTED");
await call(friend, "POST", `/people/requests/${asked.data.connectionId}/accept`);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

const band = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Band ${stamp}` })).body;
const team = (await call(boss, "GET", `/teams/${band.id}`)).body;
const people = `/teams/${band.id}/people-to-add`;

// --- who can be found
let r = await call(boss, "GET", people);
const names = () => r.body.map((one) => one.displayName);
check("the organisation's members and one's connections can be added", r.status === 200 && ["team-add anna", "team-add ben", "team-add friend"].every((name) => names().includes(name)), JSON.stringify(r.body));
check("…not strangers, nor oneself", !names().includes("team-add stranger") && !names().includes("team-add boss"), JSON.stringify(names()));
check("…by name and picture only", r.body.every((one) => Object.keys(one).sort().join() === "avatarUrl,displayName,id"), JSON.stringify(r.body[0]));
r = await call(boss, "GET", `${people}?q=ANN`);
check("found by a part of their name", r.body.length === 1 && r.body[0].id === anna.id, JSON.stringify(r.body));
r = await call(anna, "GET", people);
check("someone who doesn't run the team can't look", r.status === 403, String(r.status));

// --- added: told, not in yet
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: stranger.id });
check("a stranger can't be added (and isn't told they exist)", r.status === 404, JSON.stringify(r.body));
r = await call(anna, "POST", `/teams/${band.id}/member-invitations`, { userId: ben.id });
check("someone who doesn't run the team can't add", r.status === 403, String(r.status));
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: anna.id, role: "ADMIN" });
check("someone of the organisation is added, as an admin", r.status === 201 && r.body.user.id === anna.id && r.body.role === "ADMIN", JSON.stringify(r.body));
const annaInvite = r.body;
r = await call(boss, "GET", `/teams/${band.id}/members`);
check("…but isn't in yet", !r.body.some((member) => member.userId === anna.id), JSON.stringify(r.body));
r = await call(boss, "GET", `/teams/${band.id}/member-invitations`);
check("…she waits among the team's invitations", r.body.length === 1 && r.body[0].id === annaInvite.id, JSON.stringify(r.body));
r = await call(boss, "GET", people);
check("…and isn't offered again", !names().includes("team-add anna"), JSON.stringify(names()));
let told = await notes(anna, "TEAM_INVITED");
check("she's told, with who and as what", told.length === 1 && told[0].data.by === "team-add boss" && told[0].data.team === team.name && told[0].data.role === "ADMIN" && told[0].data.invitationId === annaInvite.id && !told[0].data.invitationAnswer, JSON.stringify(told));
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: anna.id, role: "MEMBER" });
check("added again while she waits: the role changes, she isn't told twice", r.status === 201 && r.body.role === "MEMBER" && (await notes(anna, "TEAM_INVITED")).length === 1, JSON.stringify(r.body));
r = await call(anna, "GET", "/team-invitations");
check("she sees it among her invitations", r.body.length === 1 && r.body[0].team.id === band.id && r.body[0].team.organization?.id === org.id && r.body[0].invitedBy?.displayName === "team-add boss" && r.body[0].role === "MEMBER", JSON.stringify(r.body));

// --- accepted
r = await call(ben, "POST", `/team-invitations/${annaInvite.id}/accept`);
check("nobody else can answer it", r.status === 404, String(r.status));
r = await call(anna, "POST", `/team-invitations/${annaInvite.id}/accept`);
check("accepted, she's in, with the role", (r.status === 200 || r.status === 201) && r.body.currentUserRole === "MEMBER", JSON.stringify(r.body));
r = await call(anna, "POST", `/team-invitations/${annaInvite.id}/accept`);
check("…answering again: nothing to answer", r.status === 404, String(r.status));
told = await notes(boss, "TEAM_INVITATION_ACCEPTED");
check("…whoever runs it is told", told.length === 1 && told[0].data.by === "team-add anna" && told[0].url === `/teams/${band.id}`, JSON.stringify(told));
told = await notes(anna, "TEAM_INVITED");
check("…her notification says it's accepted", told[0].data.invitationAnswer === "accepted", JSON.stringify(told[0]));

// --- a connection outside the organisation, accepted: in the organisation too
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: friend.id });
const friendInvite = r.body;
r = await call(friend, "POST", `/team-invitations/${friendInvite.id}/accept`);
check("a connection accepts and is in", r.body.currentUserRole === "MEMBER", JSON.stringify(r.body));
r = await call(boss, "GET", `/organizations/${org.id}/members`);
check("…and in the team's organisation", r.body.some((member) => member.userId === friend.id), JSON.stringify(r.body.map((member) => member.userId)));

// --- declined, then added again
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: ben.id });
const benInvite = r.body;
r = await call(ben, "POST", `/team-invitations/${benInvite.id}/decline`);
check("he declines", r.status === 204, String(r.status));
check("…he isn't in", !(await call(boss, "GET", `/teams/${band.id}/members`)).body.some((member) => member.userId === ben.id));
told = await notes(boss, "TEAM_INVITATION_DECLINED");
check("…whoever added him is told", told.length === 1 && told[0].data.by === "team-add ben", JSON.stringify(told));
check("…his notification says it's declined", (await notes(ben, "TEAM_INVITED"))[0].data.invitationAnswer === "declined");
check("…no longer waiting", (await call(boss, "GET", `/teams/${band.id}/member-invitations`)).body.length === 0);
r = await call(boss, "POST", `/teams/${band.id}/member-invitations`, { userId: ben.id });
check("he may be added again", r.status === 201 && (await notes(ben, "TEAM_INVITED")).length === 2, JSON.stringify(r.body));

// --- taken back
r = await call(boss, "DELETE", `/teams/${band.id}/member-invitations/${r.body.id}`);
check("an invitation is taken back", r.status === 204 && (await call(ben, "GET", "/team-invitations")).body.length === 0, String(r.status));
const latest = (await notes(ben, "TEAM_INVITED"))[0];
r = await call(ben, "POST", `/team-invitations/${latest.data.invitationId}/accept`);
check("…answering it then: nothing to answer", r.status === 404, String(r.status));
check("…its notification says so", (await notes(ben, "TEAM_INVITED"))[0].data.invitationAnswer === "gone");

// --- a team in no organisation: connections only
const own = (await call(boss, "POST", "/teams", { name: `Own ${stamp}` })).body;
r = await call(boss, "GET", `/teams/${own.id}/people-to-add`);
check("a team in no organisation offers one's connections only", r.body.some((one) => one.id === friend.id) && !r.body.some((one) => one.id === ben.id), JSON.stringify(r.body));

finish();
