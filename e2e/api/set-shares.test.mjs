// Sharing a set by name (issue #921), without a link: with one's people and
// teammates, a team, an organisation; to view or to edit. Who edits it
// through a share adds songs they see themselves, and doesn't delete it,
// give it away, share it on or browse its owner's library.
import { stamp, sql, check, user, call, api, finish } from "../lib/harness.mjs";

const owner = await user("shares owner");
const mate = await user("shares mate");
const friend = await user("shares friend");
const singer = await user("shares singer");
const stranger = await user("shares stranger");
const status = async (who, method, path, body) => (await call(who, method, path, body)).status;
const song = (who, title) => api(who, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Band"], content: "[G]Hello\n", contentFormat: "CHORDPRO" });
const join = (team, who, role = "MEMBER") => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('ss${team.id.slice(-6)}${who.id.slice(-6)}${stamp}', '${team.id}', '${who.id}', '${role}', now())`);

// The owner and the mate are in one team; the friend is one of the owner's people; the choir has the singer and the owner.
const band = await api(owner, "POST", "/teams", { name: `Shares band ${stamp}` });
join(band, mate);
const choir = await api(owner, "POST", "/teams", { name: `Shares choir ${stamp}` });
join(choir, singer);
const elsewhere = await api(stranger, "POST", "/teams", { name: `Shares elsewhere ${stamp}` });
await api(owner, "POST", "/people/requests", { email: friend.email });
const asked = (await api(friend, "GET", "/people")).incoming.find((one) => one.from.id === owner.id);
await api(friend, "POST", `/people/requests/${asked.id}/accept`);

const [inSet, secret] = [await song(owner, "Shares in the set"), await song(owner, "Shares secret")];
const matesOwn = await song(mate, "Shares mate's own");
const strangers = await song(stranger, "Shares stranger's");
const set = await api(owner, "POST", "/setlists", { name: `Shares set ${stamp}` });
await api(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: inSet.id });
const path = `/setlists/${set.id}`;
const shareWith = (who, kind, id, canEdit) => call(who, "PUT", `${path}/shares/${kind}/${id}`, { canEdit });

check("before: the owner's song in it is private", (await api(owner, "GET", `/song-versions/${inSet.id}`)).private === true);

// --- whom one may choose
const choices = await api(owner, "GET", "/people/to-share-with");
check("to choose: one's people and one's teammates, never a stranger nor oneself", [mate, friend, singer].every((one) => choices.some((person) => person.id === one.id)) && !choices.some((person) => person.id === stranger.id || person.id === owner.id), JSON.stringify(choices));
check("…named, without their address", choices.every((person) => !("email" in person)));
check("not with a stranger", (await shareWith(owner, "users", stranger.id, false)).status === 403);
check("not with a team one isn't in", (await shareWith(owner, "teams", elsewhere.id, false)).status === 403);
check("nobody opens it yet", (await status(mate, "GET", path)) === 404);

// --- a teammate, to view
let r = await shareWith(owner, "users", mate.id, false);
check("shared with a teammate, no request needed", r.status === 200 && r.body.shares.length === 1 && r.body.shares[0].user.id === mate.id && r.body.shares[0].canEdit === false && !("email" in r.body.shares[0].user), JSON.stringify(r.body));
let seen = await api(mate, "GET", path);
check("they open it to view, as a guest", seen.isGuest && !seen.canEdit && !seen.canShare && seen.canLeave === true && seen.canManage === false, JSON.stringify({ ...seen, items: undefined }));
check("…and read its songs, still out of their library", seen.items[0].song?.title === inSet.title && (await status(mate, "GET", `${path}/items/${seen.items[0].id}/song`)) === 200 && (await status(mate, "GET", `/song-versions/${inSet.id}`)) >= 403);
check("it's in their sets", (await api(mate, "GET", "/setlists")).some((one) => one.id === set.id && one.isGuest && !one.canEdit));
const told = async (who) => (await api(who, "GET", "/users/me/notifications?limit=100")).items.filter((item) => item.kind === "SET_SHARED");
check("they're told", (await told(mate)).length === 1 && (await told(mate))[0].data.set === set.name && (await told(mate))[0].url === `/sets/${set.id}`, JSON.stringify(await told(mate)));
await shareWith(owner, "users", mate.id, false);
check("…once", (await told(mate)).length === 1);
check("to view: not changed, not shared on, its shares not seen", (await status(mate, "PATCH", path, { name: "Mine" })) === 403 && (await shareWith(mate, "users", owner.id, false)).status === 403 && (await status(mate, "GET", `${path}/sharing`)) === 403);
check("the owner's song in it isn't private any more", (await api(owner, "GET", `/song-versions/${inSet.id}`)).private === false);

// --- to edit
await shareWith(owner, "users", mate.id, true);
check("to edit now: told", (await told(mate)).length === 2 && (await told(mate))[0].data.canEdit === true);
seen = await api(mate, "GET", path);
check("they edit it, not theirs to share or manage", seen.canEdit && seen.isGuest && !seen.canShare && !seen.canManage, JSON.stringify({ ...seen, items: undefined }));
check("its name changed", (await status(mate, "PATCH", path, { name: `Shares set ${stamp} v2` })) === 200);
r = await call(mate, "POST", `${path}/items`, { songVersionId: matesOwn.id });
check("their own song added", r.status === 201 && r.body.items.length === 2, JSON.stringify(r.body).slice(0, 200));
seen = await api(owner, "GET", path);
check("…read by its owner, who hasn't it in their library", seen.items[1].song?.title === matesOwn.title && seen.items[1].inLibrary === false, JSON.stringify(seen.items[1]).slice(0, 300));
check("never one of the owner's they can't see", (await status(mate, "POST", `${path}/items`, { songVersionId: secret.id })) === 400);
check("…nor a stranger's", (await status(mate, "POST", `${path}/items`, { songVersionId: strangers.id })) === 400);
const offered = await api(mate, "GET", `/song-versions?addableTo=${set.id}`);
check("the songs to add are theirs, not the owner's", JSON.stringify(offered).includes(matesOwn.id) && !JSON.stringify(offered).includes(secret.id), JSON.stringify(offered).slice(0, 300));
check("not deleted, given away, shared on or linked by them", (await status(mate, "DELETE", path)) === 403 && (await status(mate, "PATCH", path, { teamId: band.id })) === 403 && (await shareWith(mate, "teams", band.id, false)).status === 403 && (await status(mate, "POST", `${path}/share-link`)) === 403);
check("nor a segment given to a team", (await status(mate, "POST", `${path}/segments`, { name: "Worship", teamId: band.id })) === 403 && (await status(mate, "POST", `${path}/segments`, { name: "Welcome" })) === 201);

// --- a friend, then a team: its members, as they come and go
await shareWith(owner, "users", friend.id, false);
check("one of one's people opens it", (await status(friend, "GET", path)) === 200);
check("…who leaves it", (await status(friend, "POST", `${path}/leave`)) === 204 && (await status(friend, "GET", path)) === 404);
await shareWith(owner, "teams", choir.id, false);
seen = await api(singer, "GET", path);
check("a team's member opens it, and can't leave it alone", seen.isGuest && seen.canLeave === false && (await status(singer, "POST", `${path}/leave`)) === 404);
check("…without a notification each", (await told(singer)).length === 0);
await shareWith(owner, "teams", choir.id, true);
check("to edit: its members do", (await api(singer, "GET", path)).canEdit);
sql(`delete from "TeamMembership" where "teamId"='${choir.id}' and "userId"='${singer.id}'`);
check("out of the team, out of the set", (await status(singer, "GET", path)) === 404);

// --- an organisation, to view only
const orgId = `orgss${stamp}`;
sql(`insert into "Organization" (id, name, slug, "updatedAt") values ('${orgId}', 'Shares church ${stamp}', 'shares-church-${stamp}', now())`);
for (const who of [owner, singer]) sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "updatedAt") values ('om${who.id.slice(-8)}${stamp}', '${orgId}', '${who.id}', 'MEMBER', now())`);
check("an organisation doesn't edit it", (await shareWith(owner, "organizations", orgId, true)).status === 400);
r = await shareWith(owner, "organizations", orgId, false);
check("it views it", r.status === 200 && (await api(singer, "GET", path)).canEdit === false && (await api(singer, "GET", "/setlists")).some((one) => one.id === set.id));

// --- stopped
await api(owner, "DELETE", `${path}/shares/users/${mate.id}`);
check("stopped: no longer opened", (await status(mate, "GET", path)) === 404);
r = await call(owner, "DELETE", `${path}/shares/organizations/${orgId}`);
check("…by the organisation neither", r.body.shares.length === 1 && (await status(singer, "GET", path)) === 404, JSON.stringify(r.body));

// --- a team's set: its admins share it; given to a team it was shared with, the share is moot
await shareWith(owner, "teams", band.id, false);
await api(owner, "PATCH", path, { teamId: band.id });
r = await call(owner, "GET", `${path}/sharing`);
check("given to a team it was shared with: the team's, not shared with it", !r.body.shares.some((one) => one.team?.id === band.id) && (await api(mate, "GET", path)).isGuest === false, JSON.stringify(r.body));
check("its member doesn't share it", (await shareWith(mate, "users", owner.id, false)).status === 403);
await shareWith(owner, "users", mate.id, true);
seen = await api(mate, "GET", path);
check("a member it's shared with to edit does edit it", seen.canEdit && !seen.isGuest && !seen.canShare, JSON.stringify({ ...seen, items: undefined }));

finish();
