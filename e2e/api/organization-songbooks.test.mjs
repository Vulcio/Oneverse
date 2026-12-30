// An organisation's songbooks and songs (issue #620): its admins make its
// songbooks and name the teams that edit them; a song goes in listed (it stays
// its owner's) or given to the organisation; everyone in the organisation reads
// them, nobody outside; the editing teams' admins change the songbook and its
// songs' charts, not delete or share them. A songbook is shared with an
// organisation to view, or given to it with its owner's songs moved or kept.
import { stamp, sql, check, user, call, finish } from "../lib/harness.mjs";

const admin = await user("org-songbooks global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("org-songbooks boss");
const lead = await user("org-songbooks lead");
const musician = await user("org-songbooks musician");
const host = await user("org-songbooks host");
const outsider = await user("org-songbooks outsider");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Songbooks church ${stamp}` })).body;
const orgLink = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [lead, musician, host]) await call(one, "POST", `/organizations/join/${orgLink.token}`);
const music = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: lead.id })).body;
const musicLink = (await call(lead, "POST", `/teams/${music.id}/invite-links`, { role: "MEMBER" })).body;
await call(musician, "POST", `/teams/join/${musicLink.token}`);
const hosts = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Hosts ${stamp}`, usesSongverse: false, adminUserId: host.id })).body;
const elsewhere = (await call(outsider, "POST", "/teams", { name: `Elsewhere ${stamp}` })).body;
const song = (who, title, extra = {}) => call(who, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Test Artist"], ...extra });

// --- its admins make its songbooks
let r = await call(lead, "POST", "/songbooks", { name: "Not mine to make", kind: "SIMPLE", organizationId: org.id });
check("only the organisation's admins make its songbooks", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "POST", "/songbooks", { name: `Church songs ${stamp}`, kind: "NUMBERED", organizationId: org.id });
const book = r.body;
check("an organisation's admin makes one", r.status === 201 && book.ownerScope === "ORGANIZATION" && book.ownerOrganizationId === org.id, JSON.stringify(r.body));
r = await call(boss, "POST", "/songbooks", { name: "Two owners", kind: "SIMPLE", organizationId: org.id, teamId: music.id });
check("…with one owner only", r.status === 400, JSON.stringify(r.body));

// --- the teams that edit it
r = await call(boss, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [hosts.id] });
check("a group that only plans doesn't edit songbooks", r.status === 400, JSON.stringify(r.body));
r = await call(boss, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [elsewhere.id] });
check("…nor a team outside the organisation", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [music.id] });
check("only its admins name the editing teams", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [music.id] });
check("its admin names Music to edit it", r.status === 200 && r.body.editorTeams.length === 1 && r.body.editorTeams[0].id === music.id && r.body.organization?.id === org.id, JSON.stringify(r.body));

// --- its songs
r = await song(boss, "Amazing grace", { organizationId: org.id });
const orgSong = r.body;
check("its admin makes an organisation's song", r.status === 201 && orgSong.ownerScope === "ORGANIZATION", JSON.stringify(r.body));
r = await song(lead, "Lead's org song", { organizationId: org.id });
check("…and so does an editing team's admin", r.status === 201 && r.body.ownerScope === "ORGANIZATION", JSON.stringify(r.body));
r = await song(musician, "Musician's org song", { organizationId: org.id });
check("…not one of its members", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "POST", `/songbooks/${book.id}/entries`, { songVersionId: orgSong.id, entryCode: "1" });
check("its song goes in its songbook", r.status === 201, JSON.stringify(r.body));
for (const [who, name] of [[boss, "its admin"], [host, "anyone in it"]]) {
  r = await call(who, "GET", `/songbooks/${book.id}/songs`);
  check(`…listed there for ${name} (issue #1082)`, r.status === 200 && r.body.songs.some((one) => one.id === orgSong.id), JSON.stringify(r.body).slice(0, 200));
}
r = await call(outsider, "GET", `/songbooks/${book.id}/songs`);
check("…not outside", r.status === 403, JSON.stringify(r.body).slice(0, 200));

const mine = (await song(lead, "Lead's own")).body;
r = await call(lead, "POST", `/songbooks/${book.id}/entries`, { songVersionId: mine.id, entryCode: "2" });
check("one's own song is asked about: list it or give it", r.status === 409 && r.body.code === "SONG_NOT_IN_ORGANIZATION", JSON.stringify(r.body));
r = await call(lead, "POST", `/songbooks/${book.id}/entries`, { songVersionId: mine.id, entryCode: "2", organizationAccess: "list" });
check("an editing team's admin lists their song there", r.status === 201, JSON.stringify(r.body));
r = await call(lead, "GET", `/song-versions/${mine.id}`);
check("…it stays theirs", r.status === 200 && r.body.ownerScope === "USER", JSON.stringify(r.body).slice(0, 200));
const given = (await song(lead, "Lead's gift")).body;
r = await call(lead, "POST", `/songbooks/${book.id}/entries`, { songVersionId: given.id, entryCode: "3", organizationAccess: "give" });
check("…or gives one to the organisation", r.status === 201, JSON.stringify(r.body));
r = await call(lead, "GET", `/song-versions/${given.id}`);
check("…which owns it now, and they still edit it there", r.status === 200 && r.body.ownerScope === "ORGANIZATION" && r.body.canEdit === true && r.body.canManage === false, JSON.stringify(r.body).slice(0, 300));
const musicians = (await song(musician, "Musician's own")).body;
r = await call(lead, "POST", `/songbooks/${book.id}/entries`, { songVersionId: musicians.id, entryCode: "4", organizationAccess: "list" });
check("someone else's song isn't theirs to list", r.status === 403 || r.status === 400, JSON.stringify(r.body));

// --- who reads it
r = await call(host, "GET", "/songbooks");
check("everyone in the organisation sees its songbook, to view", r.status === 200 && r.body.some((one) => one.id === book.id && one.access === "view"), JSON.stringify(r.body.map((one) => [one.name, one.access])));
r = await call(host, "GET", `/songbooks/${book.id}`);
check("…its songs listed", r.status === 200 && r.body.entries.length === 3, JSON.stringify(r.body).slice(0, 300));
for (const [name, id] of [["its own song", orgSong.id], ["a song listed there", mine.id]]) {
  r = await call(host, "GET", `/song-versions/${id}`);
  check(`…and open ${name}, chart included, to read`, r.status === 200 && r.body.canEdit === false && !!r.body.documentJson, JSON.stringify(r.body).slice(0, 200));
}
r = await call(host, "PATCH", `/song-versions/${orgSong.id}`, { title: "Renamed" });
check("…not to change", r.status === 403, JSON.stringify(r.body));
r = await call(host, "GET", "/song-versions?pageSize=100");
check("its songs are in their library", r.status === 200 && r.body.items.some((item) => item.id === orgSong.id), JSON.stringify(r.body.items?.map((item) => item.title)));
for (const [name, path] of [["its songbook", `/songbooks/${book.id}`], ["its song", `/song-versions/${orgSong.id}`]]) {
  r = await call(outsider, "GET", path);
  check(`nobody outside it sees ${name}`, r.status === 403 || r.status === 404, String(r.status));
}

// --- who changes it
r = await call(lead, "GET", "/songbooks");
check("an editing team's admin edits the songbook", r.body.some((one) => one.id === book.id && one.access === "edit"), JSON.stringify(r.body.map((one) => [one.name, one.access])));
r = await call(lead, "PATCH", `/songbooks/${book.id}`, { abbreviation: "CS" });
check("…its details", r.status === 200 && r.body.abbreviation === "CS", JSON.stringify(r.body));
r = await call(lead, "PATCH", `/song-versions/${orgSong.id}`, { content: "[Verse 1]\n[G]Amazing grace" });
check("…and its songs' charts", r.status === 200, JSON.stringify(r.body).slice(0, 300));
r = await call(lead, "DELETE", `/songbooks/${book.id}`);
check("…not delete it", r.status === 403, JSON.stringify(r.body));
r = await call(lead, "DELETE", `/song-versions/${orgSong.id}`);
check("…nor its songs", r.status === 403, JSON.stringify(r.body));
r = await call(musician, "PATCH", `/songbooks/${book.id}`, { abbreviation: "X" });
check("an editing team's member who isn't its admin reads it only", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/song-versions/${given.id}`, { title: `Lead's gift ${stamp} (renamed)` });
check("the organisation's admins change its songs", r.status === 200, JSON.stringify(r.body).slice(0, 200));

// --- a team's sets take them
r = await call(lead, "POST", "/setlists", { name: "Sunday", teamId: music.id });
const set = r.body;
r = await call(lead, "POST", `/setlists/${set.id}/items`, { songVersionId: orgSong.id });
check("a team of the organisation puts its songs in its sets", r.status === 201, JSON.stringify(r.body));
r = await call(lead, "POST", `/setlists/${set.id}/items`, { songVersionId: mine.id });
check("…and the songs listed in its songbooks", r.status === 201, JSON.stringify(r.body));

// --- shared with an organisation, to view
const personal = (await call(musician, "POST", "/songbooks", { name: `Musician's book ${stamp}`, kind: "SIMPLE" })).body;
await call(musician, "POST", `/songbooks/${personal.id}/entries`, { songVersionId: musicians.id });
r = await call(musician, "PUT", `/songbooks/${personal.id}/shares/organizations/${org.id}`, { canEdit: true });
check("a songbook is shared with an organisation to view only", r.status === 400, JSON.stringify(r.body));
r = await call(outsider, "POST", "/songbooks", { name: "Outside", kind: "SIMPLE" });
r = await call(outsider, "PUT", `/songbooks/${r.body.id}/shares/organizations/${org.id}`, { canEdit: false });
check("…with an organisation one is in", r.status === 403, JSON.stringify(r.body));
r = await call(musician, "PUT", `/songbooks/${personal.id}/shares/organizations/${org.id}`, { canEdit: false });
check("someone shares theirs with their organisation", r.status === 200 && r.body.some((share) => share.organization?.id === org.id && !share.canEdit), JSON.stringify(r.body));
r = await call(host, "GET", `/song-versions/${musicians.id}`);
check("…its members read its songs", r.status === 200 && r.body.canEdit === false, JSON.stringify(r.body).slice(0, 200));
r = await call(host, "GET", "/songbooks");
check("…and see it, to view", r.body.some((one) => one.id === personal.id && one.access === "view"), JSON.stringify(r.body.map((one) => one.name)));
r = await call(musician, "DELETE", `/songbooks/${personal.id}/shares/organizations/${org.id}`);
r = await call(host, "GET", `/song-versions/${musicians.id}`);
check("…until it's shared no more", r.status === 403 || r.status === 404, String(r.status));

// --- given to an organisation
const bossBook = (await call(boss, "POST", "/songbooks", { name: `Boss's book ${stamp}`, kind: "SIMPLE" })).body;
const bossSong = (await song(boss, "Boss's song")).body;
await call(boss, "POST", `/songbooks/${bossBook.id}/entries`, { songVersionId: bossSong.id });
r = await call(musician, "POST", `/songbooks/${personal.id}/give-to-organization`, { organizationId: org.id, songs: "move" });
check("only the organisation's admins take a songbook in", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "POST", `/songbooks/${bossBook.id}/give-to-organization`, { organizationId: org.id, songs: "move" });
check("its admin gives their songbook, songs moved", r.status === 200 && r.body.moved === 1, JSON.stringify(r.body));
r = await call(host, "GET", `/song-versions/${bossSong.id}`);
check("…they're the organisation's now", r.status === 200 && r.body.ownerScope === "ORGANIZATION", JSON.stringify(r.body).slice(0, 200));

await call(boss, "POST", `/teams/${music.id}/join`, { role: "ADMIN" });
const teamBook = (await call(lead, "POST", "/songbooks", { name: `Music's book ${stamp}`, kind: "SIMPLE", teamId: music.id })).body;
const teamSong = (await song(lead, "Music's song", { teamId: music.id })).body;
await call(lead, "POST", `/songbooks/${teamBook.id}/entries`, { songVersionId: teamSong.id });
r = await call(boss, "POST", `/songbooks/${teamBook.id}/give-to-organization`, { organizationId: org.id, songs: "keep" });
check("a team's songbook is given, its songs kept", r.status === 200 && r.body.moved === 0, JSON.stringify(r.body));
r = await call(lead, "GET", `/songbooks/${teamBook.id}`);
check("…the team edits it still", r.status === 200 && r.body.ownerScope === "ORGANIZATION" && r.body.access === "edit" && r.body.editorTeams.some((team) => team.id === music.id), JSON.stringify(r.body).slice(0, 300));
r = await call(host, "GET", `/song-versions/${teamSong.id}`);
check("…and the organisation reads the team's song in it", r.status === 200 && r.body.ownerScope === "TEAM", JSON.stringify(r.body).slice(0, 200));

// --- an organisation with songs of its own isn't deleted
r = await call(admin, "DELETE", `/admin/organizations/${org.id}`);
check("an organisation that owns songs isn't deleted", r.status === 409, JSON.stringify(r.body));

finish();
