// Library > Requests (issue #644): a song asked for a team that uses
// Songverse, or an organisation, in one place. Anyone in it asks; the same
// song asked again adds a vote (+1) instead; its members fulfil it with a
// song (made for it, or already there), its admins review that - confirmed
// or sent back - or decline it with a reason. A song asked for in a set is a
// request too, and the confirmed song takes its place in the set.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const notified = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);
const member = (team, who, n, role = "MEMBER") => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmrl${n}${stamp}', '${team.id}', '${who.id}', '${role}', now(), now())`);

const lead = await user("Requests lead");
const asker = await user("Requests asker");
const helper = await user("Requests helper");
const outsider = await user("Requests outsider");
const team = (await call(lead, "POST", "/teams", { name: `Requests band ${stamp}` })).body;
member(team, asker, 1);
member(team, helper, 2);

const match = (id, title = `Firm foundation ${stamp}`) => ({
  title,
  artist: "Maverick City",
  album: null,
  releaseDate: "2021",
  artworkUrl: null,
  thumbnailUrl: null,
  sources: [{ provider: "deezer", id: `dz${id}${stamp}`, url: `https://www.deezer.com/track/${id}` }],
});

// --- who one asks for
let r = await call(asker, "GET", "/song-requests/targets");
check("one asks for one's teams that use Songverse", r.status === 200 && r.body.some((one) => one.kind === "team" && one.id === team.id), JSON.stringify(r.body));

// --- asking, and the same song asked again
r = await call(asker, "POST", "/song-requests", { teamId: team.id, title: `Firm Foundation ${stamp}`, artist: "Maverick City", match: match(1), note: "For Sunday" });
const first = r.body.request;
check("a member asks for a song, picked at the providers", r.status === 201 && r.body.joined === false && first.status === "OPEN" && first.match?.sources[0].provider === "deezer" && first.for.name === team.name, JSON.stringify(r.body));
check("…its reviewers are told", (await notified(lead, "SONG_REQUEST_NEW")).some((one) => one.data.song.includes("Firm Foundation")));
r = await call(helper, "POST", "/song-requests", { teamId: team.id, title: `firm foundation ${stamp}!`, artist: "maverick city" });
check("the same song asked again is a vote for the first", r.status === 201 && r.body.joined === true && r.body.request.id === first.id && r.body.request.votes === 1 && r.body.request.voted === true, JSON.stringify(r.body));
r = await call(asker, "POST", "/song-requests", { teamId: team.id, title: "Another title", artist: "Someone", match: match(1) });
check("…found by the providers' ID too", r.body.joined === true && r.body.request.id === first.id && r.body.request.votes === 1, JSON.stringify(r.body));
// Without its artist (issue #796): shown and told by its title, the same request when asked again.
r = await call(asker, "POST", "/song-requests", { teamId: team.id, title: `Traditional ${stamp}`, artist: "" });
const unnamed = r.body.request;
check("a song asked for without its artist", r.status === 201 && unnamed?.artist === null, JSON.stringify(r.body));
check("…told by its title alone", (await notified(lead, "SONG_REQUEST_NEW")).some((one) => one.data.song === `Traditional ${stamp}`));
r = await call(helper, "POST", "/song-requests", { teamId: team.id, title: `traditional ${stamp}` });
check("…asked again, a vote", r.body.joined === true && r.body.request.id === unnamed.id, JSON.stringify(r.body));
r = await call(helper, "POST", "/song-requests", { teamId: team.id, title: `Traditional ${stamp}`, artist: "A band" });
check("…with an artist, another song", r.status === 201 && r.body.joined === false, JSON.stringify(r.body));
await call(helper, "DELETE", `/song-requests/${r.body.request.id}`);
await call(asker, "DELETE", `/song-requests/${unnamed.id}`);
r = await call(asker, "PUT", `/song-requests/${first.id}/vote`);
check("whoever asked doesn't vote for it", r.status === 400, JSON.stringify(r.body));
r = await call(helper, "DELETE", `/song-requests/${first.id}/vote`);
check("a vote taken back", r.status === 200 && r.body.votes === 0 && r.body.voted === false, JSON.stringify(r.body));
r = await call(helper, "PUT", `/song-requests/${first.id}/vote`);
check("…and given again", r.status === 200 && r.body.votes === 1, JSON.stringify(r.body));
r = await call(asker, "POST", "/song-requests", { teamId: team.id, organizationId: "nope", title: "x", artist: "y" });
check("one team or one organisation, not both", r.status === 400, JSON.stringify(r.body));

// --- outsiders
r = await call(outsider, "POST", "/song-requests", { teamId: team.id, title: "Mine", artist: "Me" });
check("someone outside the team doesn't ask for it", r.status === 403, JSON.stringify(r.body));
r = await call(outsider, "GET", `/song-requests/${first.id}`);
check("…nor sees its requests", r.status === 404, JSON.stringify(r.body));

// --- the list: the most wanted first
const second = (await call(asker, "POST", "/song-requests", { teamId: team.id, title: `Gratitude ${stamp}`, artist: "Brandon Lake" })).body.request;
r = await call(helper, "GET", `/song-requests?for=team:${team.id}`);
check("open requests, the most wanted first", r.status === 200 && r.body[0].id === first.id && r.body.some((one) => one.id === second.id), r.body.map((one) => `${one.title}:${one.votes}`).join(" "));
check("a member fulfils, an admin reviews", r.body[0].canFulfil === true && r.body[0].canReview === false && (await call(lead, "GET", `/song-requests/${first.id}`)).body.canReview === true);

// --- fulfilled by a member, reviewed by an admin
const song = (await call(helper, "POST", "/song-versions", { title: `Firm Foundation ${stamp}`, language: "en", artists: ["Maverick City"], teamId: team.id })).body;
r = await call(outsider, "POST", `/song-requests/${first.id}/fulfil`, { songVersionId: song.id });
check("an outsider doesn't fulfil it", r.status === 404, JSON.stringify(r.body));
r = await call(helper, "POST", `/song-requests/${first.id}/fulfil`, { songVersionId: song.id });
check("a member fulfils it: waiting for review", r.status === 200 && r.body.status === "FULFILLED" && r.body.song?.id === song.id && r.body.fulfilledBy?.id === helper.id, JSON.stringify(r.body));
check("…its reviewers are told", (await notified(lead, "SONG_REQUEST_TO_REVIEW")).length > 0);
check("…and count it", (await call(lead, "GET", "/song-requests/count")).body.open >= 1);
r = await call(helper, "POST", `/song-requests/${first.id}/review`, { accept: true });
check("a member doesn't review", r.status === 403, JSON.stringify(r.body));
r = await call(lead, "POST", `/song-requests/${first.id}/review`, { accept: false, note: "That's the live version" });
check("an admin sends it back: open again", r.status === 200 && r.body.status === "OPEN" && r.body.song === null && r.body.reviewNote === "That's the live version", JSON.stringify(r.body));
check("…whoever found it is told", (await notified(helper, "SONG_REQUEST_SENT_BACK")).some((one) => one.data.note === "That's the live version"));
await call(helper, "POST", `/song-requests/${first.id}/fulfil`, { songVersionId: song.id });
r = await call(lead, "POST", `/song-requests/${first.id}/review`, { accept: true });
check("an admin confirms it: done", r.status === 200 && r.body.status === "DONE" && r.body.reviewedBy?.id === lead.id, JSON.stringify(r.body));
check("…whoever asked is told", (await notified(asker, "SONG_REQUEST_FULFILLED")).some((one) => one.url === `/library/${song.id}`));
r = await call(helper, "GET", `/song-requests?for=team:${team.id}&status=done`);
check("…and it's under Done", r.body.some((one) => one.id === first.id), JSON.stringify(r.body.map((one) => one.id)));

// --- declined, with a reason
r = await call(lead, "POST", `/song-requests/${second.id}/decline`, { reason: "OTHER" });
check("a reason Other needs a note", r.status === 400, JSON.stringify(r.body));
r = await call(helper, "POST", `/song-requests/${second.id}/decline`, { reason: "NOT_SUITABLE" });
check("a member doesn't decline", r.status === 403, JSON.stringify(r.body));
r = await call(lead, "POST", `/song-requests/${second.id}/decline`, { reason: "NOT_SUITABLE", note: "Not for Sundays" });
check("an admin declines it, with a reason", r.status === 200 && r.body.status === "DECLINED" && r.body.declineReason === "NOT_SUITABLE", JSON.stringify(r.body));
check("…whoever asked is told", (await notified(asker, "SONG_REQUEST_REFUSED")).length > 0);

// --- taken back
const third = (await call(asker, "POST", "/song-requests", { teamId: team.id, title: `Taken back ${stamp}`, artist: "Nobody" })).body.request;
r = await call(helper, "DELETE", `/song-requests/${third.id}`);
check("someone else doesn't take it back", r.status === 403, JSON.stringify(r.body));
r = await call(asker, "DELETE", `/song-requests/${third.id}`);
check("whoever asked takes it back", r.status === 204 && (await call(asker, "GET", `/song-requests/${third.id}`)).status === 404);

// --- asked for in a set: the confirmed song takes its place
const set = (await call(lead, "POST", "/setlists", { name: `Requests set ${stamp}`, teamId: team.id })).body;
r = await call(lead, "POST", `/setlists/${set.id}/items`, { request: { title: `Way maker ${stamp}`, artist: "Sinach" } });
const item = r.body.items.find((one) => one.kind === "REQUEST");
check("a song asked for in a set is a request too", r.status === 201 && !!item?.request?.songRequestId, JSON.stringify(item));
const fromSet = (await call(asker, "GET", `/song-requests/${item.request.songRequestId}`)).body;
check("…listed with its set", fromSet.sets?.[0]?.id === set.id, JSON.stringify(fromSet));
const wayMaker = (await call(lead, "POST", "/song-versions", { title: `Way Maker ${stamp}`, language: "en", artists: ["Sinach"], teamId: team.id })).body;
r = await call(lead, "POST", `/song-requests/${fromSet.id}/fulfil`, { songVersionId: wayMaker.id });
check("an admin's answer needs no review", r.status === 200 && r.body.status === "DONE", JSON.stringify(r.body));
r = await call(lead, "GET", `/setlists/${set.id}`);
check("…and the song takes the request's place in the set", r.body.items.some((one) => one.song?.id === wayMaker.id) && !r.body.items.some((one) => one.kind === "REQUEST"), JSON.stringify(r.body.items.map((one) => one.kind)));

// --- an organisation's: its songbooks' editing teams fulfil, their admins review
const boss = await user("Requests org admin");
const churchgoer = await user("Requests churchgoer");
sql(`update "User" set "isGlobalAdmin"=true where id='${boss.id}'`);
await call(boss, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Requests church ${stamp}` })).body;
const music = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Org music ${stamp}`, usesSongverse: true })).body;
const musician = await user("Requests musician");
for (const [who, n] of [[churchgoer, 1], [musician, 2]]) sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omrl${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now())`);
member(music, musician, 3);
const book = (await call(boss, "POST", "/songbooks", { name: `Church book ${stamp}`, kind: "NUMBERED", organizationId: org.id })).body;
await call(boss, "PUT", `/songbooks/${book.id}/editor-teams`, { teamIds: [music.id] });
sql(`update "User" set "isGlobalAdmin"=false where id='${boss.id}'`);
r = await call(churchgoer, "POST", "/song-requests", { organizationId: org.id, title: `Qu'il est bon ${stamp}`, artist: "Hillsong" });
const orgRequest = r.body.request;
check("a member of the organisation asks it for a song", r.status === 201 && orgRequest.for.kind === "organization" && orgRequest.canFulfil === false, JSON.stringify(r.body));
r = await call(musician, "GET", `/song-requests/${orgRequest.id}`);
check("a member of its songbooks' editing team fulfils it, without reviewing", r.status === 200 && r.body.canFulfil === true && r.body.canReview === false, JSON.stringify(r.body));
r = await call(boss, "GET", `/song-requests/${orgRequest.id}`);
check("…its admins review", r.body.canReview === true, JSON.stringify(r.body));

// --- one answer each (issue #789): two admins at the same moment
const coLead = await user("Requests co-lead");
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmrlco${stamp}', '${team.id}', '${coLead.id}', 'ADMIN', now(), now())`);
for (let round = 1; round <= 3; round++) {
  const waiting = (await call(asker, "POST", "/song-requests", { teamId: team.id, title: `At once ${round} ${stamp}`, artist: "Both" })).body.request;
  await call(helper, "POST", `/song-requests/${waiting.id}/fulfil`, { songVersionId: wayMaker.id });
  const answers = await Promise.all([
    call(lead, "POST", `/song-requests/${waiting.id}/review`, { accept: true }),
    call(coLead, "POST", `/song-requests/${waiting.id}/decline`, { reason: "NOT_SUITABLE" }),
  ]);
  const after = (await call(asker, "GET", `/song-requests/${waiting.id}`)).body;
  check(`confirmed and declined at once (${round}): only the first goes through`, answers.map((one) => one.status).sort().join() === "200,409" && after.status === answers.find((one) => one.status === 200).body.status, JSON.stringify({ statuses: answers.map((one) => one.status), after: after.status }));
}

finish();
