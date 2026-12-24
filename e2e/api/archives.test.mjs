// Backups for people (issue #351): an archive of everything someone owns -
// or a team's, or an organisation's, for their admins - made by the Worker
// on demand or weekly, downloaded by a signed link, and imported back: new
// IDs, nothing already there changed, the same used as it is (importing
// twice adds nothing), and nothing taken on the archive's word - not a file
// it only names, not a song it can't show.
import { Zip, ZipDeflate, unzipSync } from "fflate";
import { createHash } from "node:crypto";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Archives admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const owner = await user("Archives owner");
const other = await user("Archives other");
const member = await user("Archives member");

const fileBytes = Buffer.from(`Chord sheet ${stamp}\n`.repeat(200));
const fileSha = createHash("sha256").update(fileBytes).digest("hex");
async function upload(who, songId) {
  const form = new FormData();
  form.append("type", "TEXT");
  form.append("file", new Blob([fileBytes], { type: "text/plain" }), "sheet.txt");
  const res = await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return res.json();
}
async function waitFor(who, archive) {
  for (let i = 0; i < 120; i++) {
    const now = await api(who, "GET", `/archives/${archive.id}`);
    if (now.status === "DONE" || now.status === "FAILED") return now;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`archive ${archive.id} never finished`);
}
async function download(path) {
  const res = await fetch(`${API}${path}`);
  return { status: res.status, type: res.headers.get("content-type"), disposition: res.headers.get("content-disposition"), bytes: Buffer.from(await res.arrayBuffer()) };
}
async function importZip(who, scope, bytes, id) {
  const form = new FormData();
  form.append("scope", scope);
  if (id) form.append("id", id);
  form.append("file", new Blob([bytes], { type: "application/zip" }), "archive.zip");
  const res = await fetch(`${API}/archives/import`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const body = await res.json();
  return res.ok ? waitFor(who, body) : { status: res.status, body };
}
const count = (table, where) => Number(sql(`select count(*) from "${table}" where ${where}`));
/** A zip of `files` (name -> string or bytes), as anyone could make. */
function zip(files) {
  return new Promise((resolve, reject) => {
    const parts = [];
    const writer = new Zip((error, chunk, final) => {
      if (error) return reject(error);
      parts.push(chunk);
      if (final) resolve(Buffer.concat(parts));
    });
    for (const [name, value] of Object.entries(files)) {
      const entry = new ZipDeflate(name);
      writer.add(entry);
      entry.push(typeof value === "string" ? new TextEncoder().encode(value) : value, true);
    }
    writer.end();
  });
}

// What the owner has: a song with a chart, a file, an arrangement, a songbook, a set and a note to themself.
const title = `Archived hymn ${stamp}`;
const song = await api(owner, "POST", "/song-versions", { title, language: "en", artists: ["Archive Artist"] });
await call(owner, "PATCH", `/song-versions/${song.id}`, { contentFormat: "CHORDPRO", content: "{start_of_verse}\n[G]Amazing [C]grace\n{end_of_verse}\n" });
const attachment = await upload(owner, song.id);
check("(the song has a file)", !!attachment.id, JSON.stringify(attachment).slice(0, 200));
const arrangement = (await call(owner, "POST", `/song-versions/${song.id}/arrangements`, { name: "Acoustic" })).body;
const book = (await call(owner, "POST", "/songbooks", { name: `Archive book ${stamp}`, kind: "SIMPLE", language: "en" })).body;
await call(owner, "POST", `/songbooks/${book.id}/entries`, { songVersionId: song.id });
const set = (await call(owner, "POST", "/setlists", { name: `Archive set ${stamp}` })).body;
await call(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
await call(owner, "POST", `/setlists/${set.id}/items`, { text: { title: "Welcome", body: "Good morning" } });
await call(owner, "POST", "/notes", { songVersionId: song.id, content: "Breathe before the chorus", place: "ME" });
// A deck of slides (issue #679) in the set, showing a picture twice; another picture it doesn't show.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const pngSha = createHash("sha256").update(png).digest("hex");
async function deckFile(who, deckId, bytes, name) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "image/png" }), name);
  const res = await fetch(`${API}/decks/${deckId}/files?kind=picture`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return res.json();
}
const deckName = `Archive deck ${stamp}`;
const deck = (await call(owner, "POST", "/decks", { name: deckName })).body;
const picture = await deckFile(owner, deck.id, png, "photo.png");
const unused = await deckFile(owner, deck.id, Buffer.concat([png, Buffer.from("x")]), "unused.png");
check("(the deck has its pictures)", !!picture.id && !!unused.id, JSON.stringify([picture, unused]).slice(0, 300));
const slides = [
  { id: "sld_one", background: { color: "#102030", file: picture.id, kind: "picture" }, elements: [{ id: "el_photo", kind: "picture", file: picture.id, x: 100, y: 100, w: 400, h: 300 }], notes: "Say hello" },
  { id: "sld_two", elements: [{ id: "el_words", kind: "text", x: 100, y: 100, w: 800, h: 200, paragraphs: [{ runs: [{ text: "Welcome" }] }] }] },
];
const savedDeck = await call(owner, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
check("(the deck's slides saved)", savedDeck.status === 200, JSON.stringify(savedDeck.body).slice(0, 300));
await call(owner, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
// Someone else's song, private: never in the owner's archive.
const secret = await api(other, "POST", "/song-versions", { title: `Not yours ${stamp}`, language: "en", artists: ["X"] });

// Made on demand.
let r = await call(owner, "POST", "/archives", { scope: "user" });
check("an archive is asked for", r.status === 201 && r.body.status === "PENDING", JSON.stringify(r.body));
const again = await call(owner, "POST", "/archives", { scope: "user" });
check("asked again while it's being made: the same one", again.body.id === r.body.id || again.body.status === "DONE", JSON.stringify(again.body));
const made = await waitFor(owner, r.body);
check("the Worker makes it", made.status === "DONE", JSON.stringify(made));
check("what it holds", made.summary.songs === 1 && made.summary.arrangements === 1 && made.summary.songbooks === 1 && made.summary.sets === 1 && made.summary.decks === 1 && made.summary.notes === 1 && made.summary.files === 2, JSON.stringify(made.summary));
check("it can be downloaded for two weeks", !!made.downloadPath && new Date(made.expiresAt).getTime() - Date.now() > 13 * 86400_000, JSON.stringify(made));

const got = await download(made.downloadPath);
check("downloaded without a token, by its signed link, as a download", got.status === 200 && /attachment/.test(got.disposition ?? "") && /\.zip/.test(got.disposition ?? ""), `${got.status} ${got.disposition}`);
const entries = unzipSync(new Uint8Array(got.bytes));
const read = (name) => JSON.parse(Buffer.from(entries[name]).toString("utf8"));
const manifest = read("manifest.json");
check("a Oneverse archive, format 3, of the owner", manifest.format === "oneverse-archive" && manifest.version === 3 && manifest.scope.kind === "USER" && manifest.scope.id === owner.id, JSON.stringify(manifest));
const songs = read("songs.json");
check("the song, its credits and its file", songs.length === 1 && songs[0].title === title && songs[0].credits.some((credit) => credit.source === "Archive Artist") && songs[0].attachments[0].sha256 === fileSha, JSON.stringify(songs).slice(0, 300));
check("the file's bytes, by their hash", Buffer.from(entries[`files/${fileSha}`] ?? []).equals(fileBytes));
check("each song as ChordPro too", Object.keys(entries).some((name) => name.startsWith("chordpro/") && Buffer.from(entries[name]).toString().includes("[G]Amazing")));
check("nobody else's song", !JSON.stringify(songs).includes(secret.id));
check("the set, its text item too", read("sets.json")[0].items.length === 3 && read("sets.json")[0].items[1].text.title === "Welcome");
check("…and its deck, by id", read("sets.json")[0].items[2].kind === "DECK" && read("sets.json")[0].items[2].deckId === deck.id);
const decks = read("decks.json");
check("the deck, its slides and the picture they show, not the one they don't", decks.length === 1 && decks[0].name === deckName && decks[0].document.slides.length === 2 && decks[0].files.length === 1 && decks[0].files[0].sha256 === pngSha, JSON.stringify(decks).slice(0, 400));
check("the picture's bytes, by their hash", Buffer.from(entries[`files/${pngSha}`] ?? []).equals(png) && !Object.keys(entries).some((name) => name.startsWith("files/") && name !== `files/${pngSha}` && name !== `files/${fileSha}`));

const tampered = made.downloadPath.replace(/signature=[^&]+/, "signature=forged");
check("a link that isn't signed is refused", (await download(tampered)).status === 403);
check("someone else can't see it", (await call(other, "GET", `/archives/${made.id}`)).status === 404);
check("nor list the owner's", JSON.stringify((await api(other, "GET", "/archives?scope=user")).archives).includes(made.id) === false);

// Imported by someone else: theirs, with new IDs.
const before = { songs: count("SongVersion", `"ownerUserId"='${other.id}'`) };
const imported = await importZip(other, "user", got.bytes);
check("imported", imported.status === "DONE", JSON.stringify(imported));
check("what it brought in", imported.summary.created.songs === 1 && imported.summary.created.songbooks === 1 && imported.summary.created.sets === 1 && imported.summary.created.arrangements === 1 && imported.summary.created.notes === 1 && imported.summary.created.decks === 1 && imported.summary.created.files === 2, JSON.stringify(imported.summary));
const theirs = sql(`select id from "SongVersion" where "ownerUserId"='${other.id}' and title='${title}'`);
check("a song of their own, with a new ID", !!theirs && theirs !== song.id && count("SongVersion", `"ownerUserId"='${other.id}'`) === before.songs + 1);
check("its file, the same bytes", count("Attachment", `"songVersionId"='${theirs}' and "storageKey"='${fileSha}' and "uploadedByUserId"='${other.id}'`) === 1);
check("its chart", (await api(other, "GET", `/song-versions/${theirs}`)).lyricsText?.includes("Amazing") ?? JSON.stringify(await api(other, "GET", `/song-versions/${theirs}`)).includes("Amazing"));
check("in their songbook and their set", count("SongbookEntry", `"songVersionId"='${theirs}'`) === 1 && count("SetlistItem", `"songVersionId"='${theirs}'`) === 1);
const theirDeck = sql(`select id from "Deck" where "ownerUserId"='${other.id}' and name='${deckName}'`);
const theirDeckFile = sql(`select id from "DeckFile" where "deckId"='${theirDeck}' and "storageKey"='${pngSha}'`);
const opened = await api(other, "GET", `/decks/${theirDeck}`);
check("a deck of their own, with a new ID and its picture as a new file of it", !!theirDeck && theirDeck !== deck.id && !!theirDeckFile && theirDeckFile !== picture.id && count("DeckFile", `"deckId"='${theirDeck}'`) === 1);
check("its slides show the new file, notes kept", opened.document.slides[0].background.file === theirDeckFile && opened.document.slides[0].elements[0].file === theirDeckFile && opened.document.slides[0].notes === "Say hello" && opened.document.slides[1].elements[0].paragraphs[0].runs[0].text === "Welcome", JSON.stringify(opened.document).slice(0, 400));
check("…and it's in their set", count("SetlistItem", `"deckId"='${theirDeck}' and kind='DECK'`) === 1);
check("the note is theirs now", count("Note", `"songVersionId"='${theirs}' and "authorUserId"='${other.id}' and place='ME'`) === 1);
check("the uploaded archive isn't kept", sql(`select coalesce("storageKey", 'none') from "ContentArchive" where id='${imported.id}'`) === "none");
check("the owner's things are untouched", count("SongVersion", `id='${song.id}' and "ownerUserId"='${owner.id}'`) === 1 && count("Note", `"songVersionId"='${song.id}'`) === 1);

const twice = await importZip(other, "user", got.bytes);
check("imported twice: nothing new, what's there kept as it is", twice.status === "DONE" && twice.summary.created.songs === 0 && twice.summary.kept.songs === 1 && twice.summary.kept.songbooks === 1 && twice.summary.kept.sets === 1 && twice.summary.kept.decks === 1 && twice.summary.created.decks === 0 && twice.summary.created.notes === 0, JSON.stringify(twice.summary));
check("(still one of each)", count("SongVersion", `"ownerUserId"='${other.id}' and title='${title}'`) === 1 && count("Songbook", `"ownerUserId"='${other.id}'`) === 1);

const updatedAt = sql(`select "updatedAt" from "SongVersion" where id='${song.id}'`);
const back = await importZip(owner, "user", got.bytes);
check("back into the owner's own: all already there, nothing changed", back.status === "DONE" && back.summary.kept.songs === 1 && back.summary.created.songs === 0 && back.summary.kept.decks === 1 && back.summary.kept.sets === 1 && sql(`select "updatedAt" from "SongVersion" where id='${song.id}'`) === updatedAt, JSON.stringify(back.summary));

// An archive anyone could have made: names a file it doesn't hold, and a song it can't show.
const forged = await zip({
  "manifest.json": JSON.stringify({ format: "oneverse-archive", version: 1, createdAt: new Date().toISOString(), scope: { kind: "USER", id: "x", name: "Forger" } }),
  "songs.json": JSON.stringify([{ id: "s1", title: `Forged ${stamp}`, language: "en", documentJson: songs[0].documentJson, attachments: [{ ...songs[0].attachments[0], id: "a1" }] }]),
  "sets.json": JSON.stringify([{ id: "set1", name: `Forged set ${stamp}`, items: [{ id: "i1", kind: "SONG", songId: secret.id, songTitle: "Not yours", position: 0 }, { id: "i2", kind: "DECK", deckId: deck.id, deckName: "Someone's deck", position: 1 }] }]),
  "decks.json": JSON.stringify([{ id: "d1", name: `Forged deck ${stamp}`, document: decks[0].document, files: [{ ...decks[0].files[0], sha256: "a".repeat(64), filename: "named.png" }] }]),
});
const stranger = await user("Archives stranger");
const fake = await importZip(stranger, "user", forged);
check("a forged archive comes in as far as it can", fake.status === "DONE" && fake.summary.created.songs === 1, JSON.stringify(fake));
check("a file it only names isn't made someone's", count("Attachment", `"uploadedByUserId"='${stranger.id}'`) === 0 && fake.summary.leftOut.some((line) => line.includes("sheet.txt")), JSON.stringify(fake.summary));
const forgedDeck = sql(`select id from "Deck" where "ownerUserId"='${stranger.id}'`);
check("a deck whose picture it only names: the deck, without the picture", !!forgedDeck && count("DeckFile", `"deckId"='${forgedDeck}'`) === 0 && fake.summary.leftOut.some((line) => line.includes("named.png")) && !JSON.stringify((await api(stranger, "GET", `/decks/${forgedDeck}`)).document).includes(picture.id), JSON.stringify(fake.summary));
check("nor someone else's deck put in their set by its id", count("SetlistItem", `"deckId"='${deck.id}'`) === 1 && fake.summary.leftOut.some((line) => line.includes("Someone's deck")), JSON.stringify(fake.summary));
check("nor a song they can't see put in their set", count("SetlistItem", `"songVersionId"='${secret.id}'`) === 0 && fake.summary.leftOut.some((line) => line.includes("Not yours")), JSON.stringify(fake.summary));
// One made to get around the rules (issue #808): its files said to weigh nothing, audio the importer couldn't upload, an address that isn't one.
const sound = Buffer.from(`not really a song ${stamp}`);
const soundSha = createHash("sha256").update(sound).digest("hex");
const theFile = songs[0].attachments[0];
const aLink = { id: "l1", service: "OTHER", visibility: "PRIVATE" };
const crafted = await zip({
  "manifest.json": JSON.stringify({ format: "oneverse-archive", version: 1, createdAt: new Date().toISOString(), scope: { kind: "USER", id: "x", name: "Forger" } }),
  [`files/${fileSha}`]: fileBytes,
  [`files/${soundSha}`]: sound,
  "songs.json": JSON.stringify([
    {
      id: "s1",
      title: `Crafted ${stamp}`,
      language: "en",
      documentJson: songs[0].documentJson,
      attachments: [
        { ...theFile, id: "a1", sizeBytes: 0 },
        { ...theFile, id: "a2", type: "AUDIO", filename: "mix.mp3", mimeType: "audio/mpeg", sha256: soundSha, origin: "UPLOADED" },
        { ...theFile, id: "a3", type: "OTHER", filename: "hidden.mp3", mimeType: "audio/mpeg", sha256: soundSha, origin: "UPLOADED" },
        { ...theFile, id: "a4", type: "AUDIO", filename: "take.ogg", mimeType: "audio/ogg", sha256: soundSha, origin: "RECORDED" },
      ],
      links: [{ ...aLink, label: "A script", url: "javascript:alert(1)" }, { ...aLink, id: "l2", label: "A page", url: "https://example.com/song" }],
    },
  ]),
});
const noAudio = await user("Archives no audio");
sql(`delete from "RoleAssignment" where "userId"='${noAudio.id}'`);
const sly = await importZip(noAudio, "user", crafted);
const mine = (where) => count("Attachment", `"uploadedByUserId"='${noAudio.id}' and ${where}`);
check("a file counts for what it weighs, whatever the archive says", sly.status === "DONE" && mine(`filename='${theFile.filename}' and "sizeBytes"=${fileBytes.length}`) === 1, JSON.stringify(sly));
check("audio files are left out for who can't upload them, saying why", mine(`filename in ('mix.mp3','hidden.mp3')`) === 0 && sly.summary.leftOut.some((line) => line.includes("mix.mp3") && /role/.test(line)), JSON.stringify(sly.summary));
check("what they recorded in Songverse comes back", mine(`filename='take.ogg'`) === 1);
const linksOf = (id) => sql(`select string_agg(l.url, ',') from "SongLink" l join "SongVersion" s on s.id=l."songVersionId" where s."ownerUserId"='${id}'`);
check("a link that isn't a web address is left out", linksOf(noAudio.id) === "https://example.com/song" && sly.summary.leftOut.some((line) => line.includes("A script")), linksOf(noAudio.id));
const withAudio = await importZip(other, "user", crafted);
check("who may upload audio gets it", withAudio.status === "DONE" && count("Attachment", `"uploadedByUserId"='${other.id}' and filename='mix.mp3'`) === 1, JSON.stringify(withAudio.summary));

const notZip = await importZip(stranger, "user", Buffer.from("not a zip at all"));
check("what isn't an archive fails, saying why", notZip.status === "FAILED" && /zip|archive/i.test(notZip.error ?? ""), JSON.stringify(notZip));
const newer = await importZip(stranger, "user", await zip({ "manifest.json": JSON.stringify({ format: "oneverse-archive", version: 99, createdAt: "", scope: { kind: "USER", id: "x", name: "Later" } }) }));
check("one from a newer Oneverse is refused", newer.status === "FAILED" && /newer/.test(newer.error ?? ""), JSON.stringify(newer));

// A team's: its admins'.
const team = await api(owner, "POST", "/teams", { name: `Archive band ${stamp}` });
const link = await api(owner, "POST", `/teams/${team.id}/invite-links`, {});
await call(member, "POST", `/teams/join/${link.token}`);
const teamSong = await api(owner, "POST", "/song-versions", { title: `Team hymn ${stamp}`, language: "en", artists: ["Band"], teamId: team.id });
const teamSet = (await call(owner, "POST", "/setlists", { name: `Team set ${stamp}`, teamId: team.id })).body;
await call(owner, "POST", `/setlists/${teamSet.id}/items`, { songVersionId: teamSong.id });
check("a member can't", (await call(member, "POST", "/archives", { scope: "team", id: team.id })).status === 403);
check("nor list them", (await call(member, "GET", `/archives?scope=team&id=${team.id}`)).status === 403);
check("a team needs its id", (await call(owner, "POST", "/archives", { scope: "team" })).status === 400);
const teamArchive = await waitFor(owner, (await call(owner, "POST", "/archives", { scope: "team", id: team.id })).body);
check("the team's archive: its songs and sets, not its admin's own", teamArchive.status === "DONE" && teamArchive.summary.songs === 1 && teamArchive.summary.sets === 1, JSON.stringify(teamArchive.summary));
const team2 = await api(other, "POST", "/teams", { name: `Archive band two ${stamp}` });
const teamBytes = (await download(teamArchive.downloadPath)).bytes;
check("imported into a team its admin isn't admin of: refused", (await importZip(other, "team", teamBytes, team.id)).status === 403);
const intoTeam = await importZip(other, "team", teamBytes, team2.id);
check("into another team: the team's", intoTeam.status === "DONE" && count("SongVersion", `"ownerTeamId"='${team2.id}'`) === 1 && count("Setlist", `"ownerTeamId"='${team2.id}'`) === 1, JSON.stringify(intoTeam));

// An organisation's: its teams', team by team; imported into another, a team found by name, or made.
const org = `arc${stamp}`;
const org2 = `arc2${stamp}`;
sql(`insert into "Organization" (id, name, slug, "createdAt", "updatedAt") values ('${org}', 'Archive org ${stamp}', 'archive-org-${stamp}', now(), now()), ('${org2}', 'Archive org two ${stamp}', 'archive-org-two-${stamp}', now(), now())`);
sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('arcm1${stamp}', '${org}', '${owner.id}', 'ADMIN', now(), now()), ('arcm2${stamp}', '${org}', '${member.id}', 'MEMBER', now(), now()), ('arcm3${stamp}', '${org2}', '${other.id}', 'ADMIN', now(), now())`);
sql(`update "Team" set "organizationId" = '${org}' where id = '${team.id}'`);
check("an organisation's member can't", (await call(member, "POST", "/archives", { scope: "organization", id: org })).status === 403);
const orgArchive = await waitFor(owner, (await call(owner, "POST", "/archives", { scope: "organization", id: org })).body);
check("the organisation's archive: its teams'", orgArchive.status === "DONE" && orgArchive.summary.songs === 1, JSON.stringify(orgArchive));
const orgEntries = unzipSync(new Uint8Array((await download(orgArchive.downloadPath)).bytes));
check("(its teams named in it)", JSON.parse(Buffer.from(orgEntries["manifest.json"]).toString()).teams.some((one) => one.id === team.id));
const intoOrg = await importZip(other, "organization", (await download(orgArchive.downloadPath)).bytes, org2);
const made2 = sql(`select id from "Team" where "organizationId"='${org2}' and name='Archive band ${stamp}'`);
check("into another organisation: its team made there, its admin the importer", intoOrg.status === "DONE" && intoOrg.summary.created.teams === 1 && !!made2 && count("TeamMembership", `"teamId"='${made2}' and "userId"='${other.id}' and role='ADMIN'`) === 1 && count("SongVersion", `"ownerTeamId"='${made2}'`) === 1, JSON.stringify(intoOrg));
const intoOrgAgain = await importZip(other, "organization", (await download(orgArchive.downloadPath)).bytes, org2);
check("again: the team found by its name, nothing new", intoOrgAgain.status === "DONE" && intoOrgAgain.summary.created.teams === 0 && intoOrgAgain.summary.kept.songs === 1, JSON.stringify(intoOrgAgain.summary));

// Weekly.
check("weekly, turned on", (await api(owner, "PUT", "/archives/schedule", { scope: "user", weekly: true })).weekly === true && (await api(owner, "GET", "/archives?scope=user")).weekly === true);
await api(admin, "POST", "/admin/jobs/run/archive-tick");
let weekly;
for (let i = 0; i < 60 && !weekly; i++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  weekly = (await api(owner, "GET", "/archives?scope=user")).archives.find((archive) => archive.trigger === "WEEKLY" && archive.status === "DONE");
}
check("the hourly tick makes the week's", !!weekly, JSON.stringify((await api(owner, "GET", "/archives?scope=user")).archives.map((a) => [a.trigger, a.status])));
await api(admin, "POST", "/admin/jobs/run/archive-tick");
await new Promise((resolve) => setTimeout(resolve, 1500));
check("and not again the same week", (await api(owner, "GET", "/archives?scope=user")).archives.filter((archive) => archive.trigger === "WEEKLY").length === 1);
await api(owner, "PUT", "/archives/schedule", { scope: "user", weekly: false });
check("weekly, turned off", (await api(owner, "GET", "/archives?scope=user")).weekly === false);

// Past its time, its file's gone; deleted, the archive too.
sql(`update "ContentArchive" set "expiresAt" = now() - interval '1 minute' where id='${made.id}'`);
await api(admin, "POST", "/admin/jobs/run/archive-tick");
let expired;
for (let i = 0; i < 20 && !expired; i++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  expired = (await api(owner, "GET", `/archives/${made.id}`)).downloadPath === null;
}
check("past two weeks, no longer downloadable", expired && (await download(made.downloadPath)).status === 403);
check("deleted", (await call(owner, "DELETE", `/archives/${weekly.id}`)).status === 204 && (await call(owner, "GET", `/archives/${weekly.id}`)).status === 404);

// Quizzes, HTML presentations and fonts (issue #819): a deck with one of each, and the quiz on its own in the set.
const maker = await user("Archives quiz maker");
const post = async (path, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  return res.json();
};
const quizName = `Archive quiz ${stamp}`;
const quiz = await api(maker, "POST", "/quizzes", { name: quizName });
const asked = await post(`/quizzes/${quiz.id}/files?kind=picture`, png, "image/png", "asked.png");
const question = { id: "qst_archive", kind: "single", prompt: "Who built the ark?", choices: [{ id: "qch_a", text: "Noah", correct: true }, { id: "qch_b", text: "Moses" }], media: { file: asked.id, kind: "picture" } };
r = await call(maker, "PATCH", `/quizzes/${quiz.id}`, { document: { ...quiz.document, questions: [question] } });
check("(a quiz with a picture)", r.status === 200 && r.body.document.questions[0].media?.file === asked.id, JSON.stringify(r.body).slice(0, 300));
const page = Buffer.from(`<!DOCTYPE html><html><head><title>Guide</title></head><body><section class="slide">One ${stamp}</section><section class="slide">Two</section></body></html>`);
const quizDeck = await api(maker, "POST", "/decks", { name: `Quiz deck ${stamp}` });
const withPage = await post(`/decks/${quizDeck.id}/import`, page, "text/html", "guide.html");
const quizSlide = { id: "sld_archivequiz", name: "Quiz", background: { color: "#203040" }, elements: [], quiz: { quizId: quiz.id } };
r = await call(maker, "PATCH", `/decks/${quizDeck.id}`, { document: { ...withPage.document, slides: [...withPage.document.slides, quizSlide] } });
check("(a deck with an HTML presentation and a Quiz slide)", r.status === 200 && r.body.document.slides.length === 2, JSON.stringify(r.body).slice(0, 300));
const quizSet = await api(maker, "POST", "/setlists", { name: `Quiz set ${stamp}` });
await api(maker, "POST", `/setlists/${quizSet.id}/items`, { deckId: quizDeck.id });
await api(maker, "POST", `/setlists/${quizSet.id}/items`, { quizId: quiz.id });

// Media's collections (issue #910), on the same picture.
const inMedia = await post("/media", png, "image/png", "Ark.png");
const gathered = await api(maker, "POST", "/media/collections", { name: "The ark", shown: { photos: { seconds: 6, style: "zoom" } }, mediaIds: [inMedia.id] });

const quizArchive = await waitFor(maker, await api(maker, "POST", "/archives", { scope: "user" }));
check("the archive counts the quiz", quizArchive.status === "DONE" && quizArchive.summary.quizzes === 1 && quizArchive.summary.decks === 1 && quizArchive.summary.files === 2, JSON.stringify(quizArchive));
const quizBytes = (await download(quizArchive.downloadPath)).bytes;
const quizEntries = unzipSync(new Uint8Array(quizBytes));
const quizJson = (name) => JSON.parse(Buffer.from(quizEntries[name]).toString("utf8"));
check("the quiz with its picture, the deck with its page, the set's quiz item", quizJson("quizzes.json")[0].files[0]?.id === asked.id && quizJson("decks.json")[0].files[0]?.kind === "html" && quizJson("sets.json")[0].items[1]?.quizId === quiz.id, JSON.stringify(quizJson("decks.json")[0].files));

const taker = await user("Archives quiz taker");
const took = await importZip(taker, "user", quizBytes);
check("all of it comes in", took.status === "DONE" && took.summary.created.quizzes === 1 && took.summary.created.decks === 1 && took.summary.created.sets === 1 && took.summary.leftOutCount === 0, JSON.stringify(took));
const newQuiz = sql(`select id from "Quiz" where "ownerUserId"='${taker.id}'`);
const quizNow = await api(taker, "GET", `/quizzes/${newQuiz}`);
check("the quiz is theirs, its picture a new file of it", newQuiz !== quiz.id && quizNow.name === quizName && quizNow.document.questions[0].choices[0].correct === true && quizNow.files.length === 1 && quizNow.document.questions[0].media.file === quizNow.files[0].id && quizNow.files[0].id !== asked.id, JSON.stringify(quizNow).slice(0, 400));
const newDeck = sql(`select id from "Deck" where "ownerUserId"='${taker.id}'`);
const deckNow = await api(taker, "GET", `/decks/${newDeck}`);
const shownPage = deckNow.document.slides[0].elements[0];
check("the deck shows its HTML presentation", shownPage?.kind === "html" && shownPage.pages === 2 && deckNow.files.some((file) => file.id === shownPage.file && file.kind === "html"), JSON.stringify(deckNow.document).slice(0, 400));
check("…and their quiz, not the maker's", deckNow.document.slides[1]?.quiz?.quizId === newQuiz && deckNow.quizzes?.[newQuiz]?.name === quizName, JSON.stringify(deckNow.document.slides[1]));
check("the set has the quiz on its own too", count("SetlistItem", `"quizId"='${newQuiz}' and kind='QUIZ'`) === 1);
const [gatheredNow] = await api(taker, "GET", "/media/collections");
check("their Media has the collection, with their own picture in it", gatheredNow?.name === "The ark" && gatheredNow.id !== gathered.id && gatheredNow.shown.photos.style === "zoom" && gatheredNow.counts.photos === 1 && gatheredNow.first[0].name === "Ark" && gatheredNow.first[0].id !== inMedia.id, JSON.stringify(gatheredNow));
r = await call(taker, "PATCH", `/decks/${newDeck}`, { document: deckNow.document });
check("the deck saves as any other", r.status === 200, JSON.stringify(r.body).slice(0, 300));
const tookBack = await importZip(maker, "user", quizBytes);
check("back into the maker's own: all already there", tookBack.status === "DONE" && tookBack.summary.kept.quizzes === 1 && tookBack.summary.kept.decks === 1 && tookBack.summary.kept.sets === 1 && tookBack.summary.created.quizzes === 0 && tookBack.summary.created.files === 0, JSON.stringify(tookBack.summary));
check("…the collection too, not made twice", (await api(maker, "GET", "/media/collections")).length === 1);

// A deck naming someone else's quiz: anyone its set is shown to would see the quiz, right answers too.
const quizThief = await user("Archives quiz thief");
const stolen = await importZip(quizThief, "user", await zip({
  "manifest.json": JSON.stringify({ format: "oneverse-archive", version: 2, createdAt: new Date().toISOString(), scope: { kind: "USER", id: "x", name: "Forger" } }),
  "decks.json": JSON.stringify([{ id: "d1", name: `Thief deck ${stamp}`, document: { ...withPage.document, slides: [quizSlide] }, files: [] }]),
}));
const thiefDeck = sql(`select document::text from "Deck" where "ownerUserId"='${quizThief.id}'`);
check("someone else's quiz doesn't come in by its id", stolen.status === "DONE" && !!thiefDeck && !thiefDeck.includes(quiz.id) && stolen.summary.leftOut.some((line) => line.startsWith("Quiz slides of presentation")), JSON.stringify(stolen));

finish();
