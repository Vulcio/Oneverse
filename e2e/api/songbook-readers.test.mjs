// Organisation songbooks only some teams read (issue #665): its admins limit
// one to the teams given it; then only they, its editing teams and the teams
// given it read it - and the organisation's songs that are only in such
// songbooks - in lists, by link and in a team's sets; a song also in an open
// songbook stays everyone's. A team's admin asks for one for the team, to
// read it or to read and edit it; the organisation's admins grant it or
// decline it (with why), and whoever asked is told.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const admin = await user("songbook-readers global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("songbook-readers boss");
const lead = await user("songbook-readers music lead");
const musician = await user("songbook-readers musician");
const host = await user("songbook-readers host");
const youthLead = await user("songbook-readers youth lead");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Readers church ${stamp}` })).body;
const orgLink = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [lead, musician, host, youthLead]) await call(one, "POST", `/organizations/join/${orgLink.token}`);
const music = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: lead.id })).body;
await call(musician, "POST", `/teams/join/${(await call(lead, "POST", `/teams/${music.id}/invite-links`, { role: "MEMBER" })).body.token}`);
const hosts = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Hosts ${stamp}`, usesSongverse: false, adminUserId: host.id })).body;
const youth = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Youth ${stamp}`, usesSongverse: true, adminUserId: youthLead.id })).body;
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

const book = (await call(boss, "POST", "/songbooks", { name: `Band charts ${stamp}`, kind: "SIMPLE", organizationId: org.id })).body;
await call(boss, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [music.id] });
const open = (await call(boss, "POST", "/songbooks", { name: `Church songs ${stamp}`, kind: "SIMPLE", organizationId: org.id })).body;
const only = (await call(boss, "POST", "/song-versions", { title: `Only in charts ${stamp}`, language: "en", artists: ["Band"], organizationId: org.id })).body;
const both = (await call(boss, "POST", "/song-versions", { title: `In both ${stamp}`, language: "en", artists: ["Band"], organizationId: org.id })).body;
const loose = (await call(boss, "POST", "/song-versions", { title: `In none ${stamp}`, language: "en", artists: ["Band"], organizationId: org.id })).body;
for (const [b, s] of [[book, only], [book, both], [open, both]]) await call(boss, "POST", `/songbooks/${b.id}/entries`, { songVersionId: s.id });

const reads = async (who, path) => (await call(who, "GET", path)).status === 200;
const inList = async (who, id) => (await call(who, "GET", "/songbooks")).body.some((one) => one.id === id);
const inLibrary = async (who, id) => (await call(who, "GET", "/song-versions?pageSize=200")).body.items.some((item) => item.id === id);

// --- by default, everyone in the organisation reads it
check("by default everyone in the organisation reads it", book.readers === "ORGANIZATION" && (await reads(host, `/songbooks/${book.id}`)) && (await reads(host, `/song-versions/${only.id}`)), JSON.stringify(book.readers));

// --- limiting it
let r = await call(lead, "PUT", `/songbooks/${book.id}/readers`, { readers: "TEAMS" });
check("an editing team's admin doesn't decide who reads it", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "PUT", `/songbooks/${open.id}/readers`, { readers: "SOME" });
check("…an unknown choice is refused", r.status === 400, JSON.stringify(r.body));
const own = (await call(host, "POST", "/songbooks", { name: `Own ${stamp}`, kind: "SIMPLE" })).body;
r = await call(host, "PUT", `/songbooks/${own.id}/readers`, { readers: "TEAMS" });
check("…and a songbook that isn't an organisation's isn't limited this way", r.status === 400, JSON.stringify(r.body));
r = await call(boss, "PUT", `/songbooks/${book.id}/readers`, { readers: "TEAMS" });
check("the organisation's admin limits it to some teams", r.status === 204 && (await call(boss, "GET", `/songbooks/${book.id}`)).body.readers === "TEAMS", String(r.status));

for (const [who, name] of [[host, "a host"], [youthLead, "another team's admin"]]) {
  check(`${name} no longer sees it, in the list or by link`, !(await inList(who, book.id)) && !(await reads(who, `/songbooks/${book.id}`)));
  check(`…nor the song only in it`, !(await reads(who, `/song-versions/${only.id}`)) && !(await inLibrary(who, only.id)));
  check(`…but the song also in an open songbook, and one in none`, (await reads(who, `/song-versions/${both.id}`)) && (await inLibrary(who, both.id)) && (await reads(who, `/song-versions/${loose.id}`)));
}
for (const [who, name] of [[boss, "the organisation's admin"], [lead, "its editing team's admin"], [musician, "its editing team's member"]]) {
  check(`${name} still reads it and its songs`, (await inList(who, book.id)) && (await reads(who, `/songbooks/${book.id}`)) && (await reads(who, `/song-versions/${only.id}`)) && (await inLibrary(who, only.id)));
}

// --- a team's sets
const youthSet = (await call(youthLead, "POST", "/setlists", { name: "Youth night", teamId: youth.id })).body;
r = await call(youthLead, "POST", `/setlists/${youthSet.id}/items`, { songVersionId: only.id });
check("a team not given it can't put its songs in its sets", r.status === 403 || r.status === 400 || r.status === 404, JSON.stringify(r.body));
r = await call(youthLead, "POST", `/setlists/${youthSet.id}/items`, { songVersionId: both.id });
check("…but one also in an open songbook", r.status === 201, JSON.stringify(r.body));
const musicSet = (await call(lead, "POST", "/setlists", { name: "Sunday", teamId: music.id })).body;
r = await call(lead, "POST", `/setlists/${musicSet.id}/items`, { songVersionId: only.id });
check("its editing team puts them in its sets", r.status === 201, JSON.stringify(r.body));

// --- asking for it
r = await call(musician, "GET", `/organizations/${org.id}/songbook-access`);
check("someone who runs no team of it sees none of its songbooks there", r.status === 200 && !r.body.manages && r.body.songbooks.length === 0, JSON.stringify(r.body));
r = await call(host, "GET", `/organizations/${org.id}/songbook-access`);
const askable = r.body.songbooks.find((one) => one.id === book.id);
const openOne = r.body.songbooks.find((one) => one.id === open.id);
check("a team's admin sees it by name, to ask for, with what their team has", !r.body.manages && askable?.teams.length === 1 && askable.teams[0].teamId === hosts.id && askable.teams[0].has === null && askable.requests.length === 0, JSON.stringify(r.body));
check("…and an open one, which their team reads", openOne?.teams[0].has === "read", JSON.stringify(openOne));
r = await call(musician, "POST", `/songbooks/${book.id}/access-requests`, { teamId: music.id });
check("only a team's admins ask for it", r.status === 403, JSON.stringify(r.body));
r = await call(host, "POST", `/songbooks/${book.id}/access-requests`, { teamId: hosts.id, canEdit: true });
check("a team that only plans reads it, it doesn't edit it", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "POST", `/songbooks/${book.id}/access-requests`, { teamId: music.id });
check("a team that edits it has it already", r.status === 409, JSON.stringify(r.body));
r = await call(host, "POST", `/songbooks/${book.id}/access-requests`, { teamId: hosts.id, message: "To show the words" });
check("the hosts' admin asks for it, to read", r.status === 204, JSON.stringify(r.body));
const asked = await notes(boss, "SONGBOOK_ACCESS_REQUESTED");
check("…the organisation's admins are told", asked.length === 1 && asked[0].data.team === hosts.name && asked[0].data.canEdit === false && asked[0].data.note === "To show the words" && asked[0].url === `/organizations/${org.id}#songbooks`, JSON.stringify(asked));
r = await call(host, "GET", `/songbooks/${book.id}/access-requests`);
check("…the asker sees their team's ask", r.status === 200 && r.body.length === 1 && r.body[0].status === "PENDING", JSON.stringify(r.body));
r = await call(musician, "GET", `/songbooks/${book.id}/access-requests`);
check("…someone else doesn't", r.status === 403, String(r.status));
r = await call(boss, "GET", `/songbooks/${book.id}/access-requests`);
const request = r.body[0];
check("the organisation's admin sees it waiting", r.status === 200 && r.body.length === 1 && request.team.id === hosts.id && request.askedBy.id === host.id, JSON.stringify(r.body));
r = await call(boss, "GET", `/organizations/${org.id}/songbook-access`);
check("…on the organisation's page too, with who reads each", r.body.manages && r.body.songbooks.find((one) => one.id === book.id)?.requests[0]?.id === request.id && r.body.songbooks.find((one) => one.id === book.id).readers === "TEAMS" && r.body.songbooks.find((one) => one.id === open.id).requests.length === 0, JSON.stringify(r.body));
r = await call(lead, "POST", `/songbooks/${book.id}/access-requests/${request.id}/accept`);
check("an editing team's admin doesn't answer", r.status === 403, String(r.status));
r = await call(boss, "POST", `/songbooks/${book.id}/access-requests/${request.id}/decline`, { reason: "Ask the music team for the words" });
check("declined, with why", r.status === 204, String(r.status));
const declined = (await notes(host, "SONGBOOK_ACCESS_DECLINED"))[0];
check("…the asker is told why", declined?.data.note === "Ask the music team for the words" && declined.data.songbook === book.name, JSON.stringify(declined));
r = await call(host, "GET", `/organizations/${org.id}/songbook-access`);
check("…and sees it declined", r.body.songbooks.find((one) => one.id === book.id)?.teams[0].request?.status === "DECLINED", JSON.stringify(r.body));
check("…in Plan, the hosts only planning", sql(`select app from "Notification" where id='${declined.id}'`).trim() === "planiverse" && declined.url === `/organizations/${org.id}#songbooks`);
r = await call(host, "POST", `/songbooks/${book.id}/access-requests`, { teamId: hosts.id });
check("they ask again", r.status === 204);
const again = (await call(boss, "GET", `/songbooks/${book.id}/access-requests`)).body[0];
r = await call(boss, "POST", `/songbooks/${book.id}/access-requests/${again.id}/accept`);
check("accepted", r.status === 204, String(r.status));
check("…the asker is told", (await notes(host, "SONGBOOK_ACCESS_GRANTED"))[0]?.data.team === hosts.name);
check("…the hosts read it and its songs now", (await reads(host, `/songbooks/${book.id}`)) && (await reads(host, `/song-versions/${only.id}`)) && (await inLibrary(host, only.id)));
check("…to read only", (await call(host, "GET", "/songbooks")).body.find((one) => one.id === book.id)?.access === "view");
check("…the youth still don't", !(await reads(youthLead, `/songbooks/${book.id}`)));

// --- to read and edit
r = await call(youthLead, "POST", `/songbooks/${book.id}/access-requests`, { teamId: youth.id, canEdit: true });
check("the youth's admin asks to read and edit it", r.status === 204, JSON.stringify(r.body));
r = await call(youthLead, "DELETE", `/songbooks/${book.id}/access-requests/teams/${youth.id}`);
check("…takes it back", r.status === 204 && (await call(boss, "GET", `/songbooks/${book.id}/access-requests`)).body.length === 0);
await call(youthLead, "POST", `/songbooks/${book.id}/access-requests`, { teamId: youth.id, canEdit: true });
const edit = (await call(boss, "GET", `/songbooks/${book.id}/access-requests`)).body[0];
check("…asks again", edit?.canEdit === true);
await call(boss, "POST", `/songbooks/${book.id}/access-requests/${edit.id}/accept`);
r = await call(boss, "GET", `/songbooks/${book.id}`);
check("accepted: the youth team edits it", r.body.editorTeams.some((team) => team.id === youth.id), JSON.stringify(r.body.editorTeams));
r = await call(youthLead, "PATCH", `/songbooks/${book.id}`, { abbreviation: "BC" });
check("…its admin changes it", r.status === 200, JSON.stringify(r.body));
r = await call(youthLead, "POST", `/setlists/${youthSet.id}/items`, { songVersionId: only.id });
check("…and puts its songs in the youth's sets", r.status === 201, JSON.stringify(r.body));

// --- open again
r = await call(boss, "PUT", `/songbooks/${book.id}/readers`, { readers: "ORGANIZATION" });
const third = await user("songbook-readers newcomer");
await call(third, "POST", `/organizations/join/${orgLink.token}`);
check("open to everyone again, a newcomer reads it", r.status === 204 && (await reads(third, `/songbooks/${book.id}`)) && (await reads(third, `/song-versions/${only.id}`)));

finish();
