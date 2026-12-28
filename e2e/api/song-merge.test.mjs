// Merging two songs that are the same one (issue #1034): who manages both
// chooses which to keep; the other's sets, plays, songbooks, files, versions,
// shares and requests move to it, and it's deleted. A merge that would take
// the song from people who have it is refused.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const anna = await user("Merge anna");
const ben = await user("Merge ben");
const cleo = await user("Merge cleo");
const CHART = "{start_of_verse}\n[G]Amazing [G7]grace, how [C]sweet the [G]sound\n{end_of_verse}\n";
const make = (who, title, extra = {}) => api(who, "POST", "/song-versions", { title, language: "fr", ...extra });
const preview = async (who, a, b) => Object.fromEntries((await api(who, "GET", `/song-versions/${a}/merge/${b}`)).map((song) => [song.id, song]));
const upload = async (who, songId, name) => {
  const form = new FormData();
  form.append("type", "PDF");
  form.append("visibility", "SONG");
  form.append("file", new Blob([`%PDF-1.4 ${name} ${stamp}`], { type: "application/pdf" }), name);
  await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
};

// --- Two spellings of a song of Anna's
const kept = await make(anna, `Grâce infinie ${stamp}`, { artists: ["Merge Band"], key: "G", content: CHART, album: "Kept album" });
const twin = await make(anna, `Grace infini ${stamp}`, { artists: ["Another Band"], composers: ["John Newton"], key: "A", content: CHART.replace(/\[([^\]]+)\]/g, (_, c) => `[${{ G: "A", G7: "A7", C: "D" }[c]}]`), album: "Other album", ccli: "22025", tempo: 72, notes: "Slowly" });
await make(anna, `Tout autre chose ${stamp}`);
await make(ben, `Grâce infinie ${stamp}`);
const alike = await api(anna, "GET", `/song-versions/${kept.id}/duplicates`);
check("the look-alikes are her songs under nearly the same title", alike.length === 1 && alike[0].id === twin.id, JSON.stringify(alike.map((song) => song.title)));

// What's on the twin.
const set = await api(anna, "POST", "/setlists", { name: `Merge set ${stamp}` });
await api(anna, "POST", `/setlists/${set.id}/items`, { songVersionId: twin.id });
await upload(anna, twin.id, "twin.pdf");
await api(anna, "POST", `/song-versions/${twin.id}/arrangements`, { name: "Capo 2" });
const book = await api(anna, "POST", "/songbooks", { name: `Merge book ${stamp}`, kind: "NUMBERED", abbreviation: "MB" });
sql(`insert into "SongbookEntry" (id, "songVersionId", "songbookId", "entryCode") values ('mb${stamp}', '${twin.id}', '${book.id}', '42')`);
sql(`insert into "AccessGrant" (id, "songVersionId", "grantedByUserId", "grantedToUserId", "canEdit") values ('mg${stamp}', '${twin.id}', '${anna.id}', '${ben.id}', true)`);
const team = await api(anna, "POST", "/teams", { name: `Merge team ${stamp}` });
sql(`insert into "SongRequest" (id, "teamId", title, status, "songVersionId", "updatedAt") values ('mr${stamp}', '${team.id}', 'Grace', 'FULFILLED', '${twin.id}', now())`);
const workOf = (id) => sql(`select "workId" from "SongVersion" where id='${id}'`);
sql(`insert into "SongPlay" (id, "teamId", "workId", "songVersionId", date, title, source) values ('mp${stamp}', '${team.id}', '${workOf(twin.id)}', '${twin.id}', '2024-03-03', 'Grace', 'IMPORT')`);

const both = await preview(anna, kept.id, twin.id);
check("the preview counts what's on each", both[twin.id].sets === 1 && both[twin.id].files === 1 && both[twin.id].arrangements === 1 && both[twin.id].songbooks === 1 && both[twin.id].plays === 1 && both[kept.id].sets === 0, JSON.stringify(both));
check("either can be kept; the other chart would become a version", both[kept.id].ifKept.refused === null && both[twin.id].ifKept.refused === null && both[kept.id].ifKept.chart === "ARRANGEMENT", JSON.stringify(both[kept.id].ifKept));
check("nobody else merges them", (await call(ben, "POST", `/song-versions/${twin.id}/merge`, { intoId: kept.id })).status >= 403);
check("not into itself", (await call(anna, "POST", `/song-versions/${twin.id}/merge`, { intoId: twin.id })).status === 400);

let r = await call(anna, "POST", `/song-versions/${twin.id}/merge`, { intoId: kept.id });
check("merged", r.status === 200 && r.body.id === kept.id, JSON.stringify(r.body));
check("the twin is gone, and not in the bin", sql(`select count(*) from "SongVersion" where id='${twin.id}'`) === "0");
const after = await api(anna, "GET", `/song-versions/${kept.id}`);
check("the song kept has its own title, album and artist, and the details it lacked", after.title === kept.title && after.album === "Kept album" && after.ccli === "22025" && after.notes === "Slowly" && after.documentJson.defaults.key === "G" && after.documentJson.defaults.tempo === 72, JSON.stringify({ ...after, documentJson: after.documentJson.defaults }));
const credits = sql(`select string_agg(source, ',' order by source) from "VersionContributor" where "songVersionId"='${kept.id}'`);
check("and the composer, not a second artist", credits === "John Newton,Merge Band", credits);
const versions = await api(anna, "GET", `/song-versions/${kept.id}/arrangements`);
const asTwin = versions.find((version) => version.name !== "Capo 2");
check("its version moved, and how it was written is one", versions.length === 2 && asTwin?.transposeSteps === 2, JSON.stringify(versions));
const [item] = (await api(anna, "GET", `/setlists/${set.id}`)).items;
check("the set plays the song kept, as it was", item.song?.id === kept.id && item.arrangement?.id === asTwin?.id, JSON.stringify(item));
const files = await api(anna, "GET", `/song-versions/${kept.id}/attachments`);
check("its file is there, seen by who saw it", files.length === 1 && files[0].visibility === "SONG", JSON.stringify(files));
check("its number in the songbook", sql(`select "entryCode" from "SongbookEntry" where "songVersionId"='${kept.id}'`) === "42");
check("its plays, in the other's work", sql(`select "songVersionId" || "workId" from "SongPlay" where id='mp${stamp}'`) === kept.id + workOf(kept.id));
check("the request it answered", sql(`select "songVersionId" from "SongRequest" where id='mr${stamp}'`) === kept.id);
check("who it was shared with has the song kept", (await call(ben, "GET", `/song-versions/${kept.id}`)).body.canEdit === true);
check("the merge is in the song's history", (await api(anna, "GET", `/song-versions/${kept.id}/history`))[0].changes.includes("details"));

// --- Both in one songbook: the number stays; a song with no chart takes the other's
const bare = await make(anna, `Sans grille ${stamp}`);
const full = await make(anna, `Sans  grille ! ${stamp}`, { key: "D", content: CHART });
sql(`insert into "SongbookEntry" (id, "songVersionId", "songbookId", "entryCode") values ('m1${stamp}', '${bare.id}', '${book.id}', null), ('m2${stamp}', '${full.id}', '${book.id}', '43')`);
check("the chart would be taken", (await preview(anna, bare.id, full.id))[bare.id].ifKept.chart === "TAKEN");
await api(anna, "POST", `/song-versions/${full.id}/merge`, { intoId: bare.id });
const charted = await api(anna, "GET", `/song-versions/${bare.id}`);
check("a song with no chart takes the other's, key included", charted.documentJson.sections.length === 1 && charted.documentJson.defaults.key === "D", JSON.stringify(charted.documentJson.defaults));
check("with no version made of it", (await api(anna, "GET", `/song-versions/${bare.id}/arrangements`)).length === 0);
check("found by its words now", sql(`select "lyricsText" is not null and "lyricsText" <> '' from "SongVersion" where id='${bare.id}'`) === "t");
check("one entry in the songbook, with the number", sql(`select string_agg(coalesce("entryCode", '-'), ',') from "SongbookEntry" where "songVersionId"='${bare.id}'`) === "43");

// --- A translation merged with its original: not its own original
const original = await make(anna, `Original ${stamp}`);
const child = await make(anna, `Originale ${stamp}`);
sql(`update "SongVersion" set "parentVersionId"='${original.id}', "relationshipType"='DIRECT_TRANSLATION' where id='${child.id}'`);
await api(anna, "POST", `/song-versions/${original.id}/merge`, { intoId: child.id });
check("it derives from nothing", sql(`select "parentVersionId" is null and "relationshipType" is null from "SongVersion" where id='${child.id}'`) === "t");

// --- A team's song and one of hers: only the team's can be kept
const teams = await make(anna, `Équipe ${stamp}`);
sql(`update "SongVersion" set "ownerScope"='TEAM', "ownerTeamId"='${team.id}', "ownerUserId"=null where id='${teams.id}'`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('mm${stamp}', '${team.id}', '${cleo.id}', 'MEMBER', now())`);
const hers = await make(anna, `Equipe ${stamp}`);
await upload(anna, hers.id, "hers.pdf");
sql(`insert into "AccessGrant" (id, "songVersionId", "grantedByUserId", "grantedToUserId", "canEdit") values ('mh${stamp}', '${hers.id}', '${anna.id}', '${ben.id}', true)`);
const mixed = await preview(anna, hers.id, teams.id);
check("only the team's can be kept", mixed[hers.id].ifKept.refused === "WOULD_BE_LOST" && mixed[teams.id].ifKept.refused === null, JSON.stringify(mixed));
check("refused the other way", (await call(anna, "POST", `/song-versions/${teams.id}/merge`, { intoId: hers.id })).status === 409);
check("a member who isn't an admin can't", (await call(cleo, "POST", `/song-versions/${teams.id}/merge`, { intoId: hers.id })).status >= 403);
await api(anna, "POST", `/song-versions/${hers.id}/merge`, { intoId: teams.id });
check("her file is still only hers", (await api(cleo, "GET", `/song-versions/${teams.id}/attachments`)).length === 0 && (await api(anna, "GET", `/song-versions/${teams.id}/attachments`)).length === 1);
r = await call(ben, "GET", `/song-versions/${teams.id}`);
check("who she shared it with sees the team's, without editing it", r.status === 200 && r.body.canEdit === false, `${r.status} ${r.body.canEdit}`);
const otherTeam = await api(anna, "POST", "/teams", { name: `Merge other ${stamp}` });
const theirs = await make(anna, `Équipe ${stamp}`);
sql(`update "SongVersion" set "ownerScope"='TEAM', "ownerTeamId"='${otherTeam.id}', "ownerUserId"=null where id='${theirs.id}'`);
check("two teams' songs aren't offered to each other", !(await api(anna, "GET", `/song-versions/${teams.id}/duplicates`)).some((song) => song.id === theirs.id));

// --- One waiting for review stays until it's answered
const waiting = await make(anna, `Attente ${stamp}`, { content: CHART });
const into = await make(anna, `Attentes ${stamp}`, { content: CHART });
await api(anna, "POST", `/song-versions/${waiting.id}/submissions`, {});
check("one waiting for review can't go", (await preview(anna, waiting.id, into.id))[into.id].ifKept.refused === "UNDER_REVIEW" && (await call(anna, "POST", `/song-versions/${waiting.id}/merge`, { intoId: into.id })).status === 409);

finish();
