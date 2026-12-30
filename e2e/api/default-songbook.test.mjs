// An organisation's default songbook (issue #1081): its admins choose one of
// its songbooks that everyone in it reads, not one started from a catalogue;
// a song made for the organisation goes in it, with the next number when it's
// numbered; a song already there that answers a request stays where it is.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("default-songbook global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("default-songbook boss");
const lead = await user("default-songbook lead");
const reader = await user("default-songbook reader");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Default church ${stamp}` })).body;
const other = (await call(boss, "POST", "/organizations", { name: `Other church ${stamp}` })).body;
const link = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [lead, reader]) await call(one, "POST", `/organizations/join/${link.token}`);
const music = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: lead.id })).body;
const makeBook = async (name, extra = {}) => (await call(boss, "POST", "/songbooks", { name: `${name} ${stamp}`, kind: "SIMPLE", organizationId: org.id, ...extra })).body;
const book = await makeBook("Church songs");
const numbered = await makeBook("Numbered", { kind: "NUMBERED" });
const limited = await makeBook("Band only");
await call(boss, "PUT", `/songbooks/${limited.id}/readers`, { readers: "TEAMS" });
const elsewhere = await makeBook("Elsewhere", { organizationId: other.id });
const catalogId = `cat${stamp}`;
sql(`insert into "SongbookCatalog" (id, name, abbreviation, "updatedAt") values ('${catalogId}', 'Printed ${stamp}', 'PR${stamp}', now())`);
const printed = await makeBook("Printed");
sql(`update "Songbook" set "sourceCatalogId"='${catalogId}' where id='${printed.id}'`);

const choose = (who, defaultSongbookId) => call(who, "PATCH", `/organizations/${org.id}`, { defaultSongbookId });
const song = async (who, title, extra = { organizationId: org.id }) => (await call(who, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", ...extra })).body;
const entries = (songId) => sql(`select "songbookId" || ':' || coalesce("entryCode", '') from "SongbookEntry" where "songVersionId"='${songId}'`);

// --- none until its admins choose one
check("without a default, a song made for it is in no songbook", entries((await song(boss, "Before")).id) === "");

// --- choosing it
let r = await choose(lead, book.id);
check("only its admins choose it", r.status === 403, JSON.stringify(r.body));
for (const [id, why] of [[elsewhere.id, "another organisation's"], [limited.id, "one kept to some teams"], [printed.id, "one started from a catalogue"], ["nope", "one that doesn't exist"]]) {
  r = await choose(boss, id);
  check(`not ${why}`, r.status === 400, JSON.stringify(r.body));
}
r = await choose(boss, book.id);
check("one of its songbooks", r.status === 200, JSON.stringify(r.body).slice(0, 200));
r = await call(boss, "GET", `/organizations/${org.id}/songbook-access`);
check("…said on its page", r.body.defaultSongbookId === book.id && r.body.songbooks.find((one) => one.id === printed.id)?.fromCatalog === true, JSON.stringify(r.body).slice(0, 300));
r = await call(boss, "PUT", `/songbooks/${book.id}/readers`, { readers: "TEAMS" });
check("the default isn't kept to some teams", r.status === 409, JSON.stringify(r.body));

// --- songs made for it
const made = await song(boss, "Made for it");
check("a song made for it goes in it", entries(made.id) === `${book.id}:`, entries(made.id));
r = await call(reader, "GET", `/songbooks/${book.id}/songs`);
check("…listed there for everyone in it", r.status === 200 && r.body.songs.some((one) => one.id === made.id), JSON.stringify(r.body).slice(0, 200));
check("one's own song doesn't", entries((await song(boss, "Mine", {})).id) === "");

// --- from a request
const ask = async (title) => (await call(reader, "POST", "/song-requests", { organizationId: org.id, title: `${title} ${stamp}` })).body.request;
const wanted = await ask("Wanted");
check("its request says where the song goes", wanted.songbook?.id === book.id, JSON.stringify(wanted.songbook));
const old = await song(boss, "Already there", {});
await call(boss, "POST", `/song-requests/${wanted.id}/fulfil`, { songVersionId: old.id });
check("a song already there that answers it stays where it is", entries(old.id) === "");

// --- numbered: the number after the highest, even at once
await call(boss, "PUT", `/songbooks/${numbered.id}/editor-teams`, { teamIds: [music.id] });
await call(boss, "POST", `/songbooks/${numbered.id}/entries`, { songVersionId: made.id, entryCode: "41" });
await choose(boss, numbered.id);
const several = await Promise.all([1, 2, 3].map((n) => song(lead, `At once ${n}`)));
const numbers = several.map((one) => entries(one.id).split(":")[1]).sort();
check("a numbered one gives each the next number", numbers.join() === "42,43,44", numbers.join());
r = await call(lead, "PATCH", `/song-versions/${several[0].id}`, { title: `Changed ${stamp}` });
check("…and the admin of the team that edits it edits them", r.status === 200, JSON.stringify(r.body).slice(0, 200));

// --- deleted, or none again
await call(boss, "DELETE", `/songbooks/${numbered.id}`);
check("deleted, the organisation has no default", sql(`select coalesce("defaultSongbookId", 'none') from "Organization" where id='${org.id}'`) === "none");
await choose(boss, book.id);
r = await choose(boss, null);
check("none again", r.status === 200 && entries((await song(boss, "After")).id) === "", JSON.stringify(r.body).slice(0, 200));

await call(admin, "DELETE", "/admin/organizations/settings");
finish();
