// Media (issue #910): photos, videos and sounds a person, a team or an organisation keeps to use again.
// Only what's kept is there; who sees and changes it; a set's item made from it, and kept in it; where
// it's used and the sets still to come; its bin; small pictures; what an organisation keeps images as.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const leader = await user("Media leader");
const member = await user("Media member");
const outsider = await user("Media outsider");
const team = await api(leader, "POST", "/teams", { name: `Media team ${stamp}` });
const admin = await user("Media admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const organization = `morg${stamp}`;
sql(`insert into "Organization" (id, name, slug, "updatedAt") values ('${organization}', 'Media church ${stamp}', 'media-church-${stamp}', now())`);
for (const [who, role] of [[leader, "ADMIN"], [member, "MEMBER"]]) sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "updatedAt") values ('mo${role}${stamp}', '${organization}', '${who.id}', '${role}', now())`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('mtm${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
sql(`update "Team" set "organizationId"='${organization}' where id='${team.id}'`);

const tmp = mkdtempSync("/tmp/media-");
const ffmpeg = (to, ...args) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, `${tmp}/${to}`]);
  return readFileSync(`${tmp}/${to}`);
};
// Each run's own: nothing from another shows the same file.
const picture = (color, size = "64x48") => Buffer.concat([ffmpeg(`${color}-${size}.png`, "-f", "lavfi", "-i", `color=${color}:size=${size}`, "-frames:v", "1"), Buffer.from(String(stamp))]);
const clip = ffmpeg("clip.webm", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-t", "2", "-metadata", `title=${stamp}`);
const tone = ffmpeg("tone.wav", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5", "-metadata", `title=${stamp}`);
const post = async (who, path, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const answer = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: answer.status, body: await answer.json() };
};
const names = (list) => list.body.items.map((item) => item.name).join();
const count = (table, where) => Number(sql(`select count(*) from "${table}" where ${where}`));
const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const until = async (read, done, tries = 60) => {
  for (let i = 0; ; i++) {
    const value = await read();
    if (done(value) || i >= tries) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
};

// --- one's own
const red = picture("red");
let r = await post(leader, "/media", red, "image/png", "Red wall.png");
const wall = r.body;
check("a photo is added, named after its file", r.status === 201 && wall.name === "Red wall" && wall.kind === "picture" && wall.width === 64 && wall.owner.scope === "USER" && wall.canEdit === true, JSON.stringify(r.body));
check("…opened by its address", (await fetch(wall.url)).headers.get("content-type") === "image/png");
check("…not with another's, nor changed", (await fetch(wall.url.replace(wall.id, "someother"))).status === 403 && (await fetch(wall.url.replace(/signature=./, "signature=_"))).status === 403);
check("the same file twice is one", (await post(leader, "/media", red, "image/png", "again.png")).body.id === wall.id);
const film = (await post(leader, "/media?seconds=2", clip, "video/webm", "Welcome.webm")).body;
const sound = (await post(leader, "/media", tone, "audio/x-wav", "Pad.wav")).body;
check("a video and a sound too", film.kind === "video" && film.seconds === 2 && sound.kind === "sound" && sound.mimeType === "audio/wav", JSON.stringify([film, sound]));
const tube = (await call(leader, "POST", "/media/youtube", { youtube: "dQw4w9WgXcQ", name: "A film" })).body;
check("…and a YouTube video, nothing of it stored", tube.kind === "youtube" && tube.url === null && tube.preview.includes("dQw4w9WgXcQ") && tube.sizeBytes === 0, JSON.stringify(tube));
check("anything else is refused", (await post(leader, "/media", Buffer.from("hello"), "text/plain", "a.txt")).status === 400 && (await post(leader, "/media", Buffer.from("hello"), "image/png", "a.png")).status === 400);
r = await call(leader, "GET", "/media");
check("listed, newest first", r.body.total === 4 && names(r) === "A film,Pad,Welcome,Red wall", names(r));
check("…by kind, YouTube among the videos; by name", names(await call(leader, "GET", "/media?kind=video&sort=name")) === "A film,Welcome" && names(await call(leader, "GET", "/media?q=WALL")) === "Red wall");
check("nobody else sees them", (await call(member, "GET", "/media?all=true")).body.total === 0 && (await call(member, "GET", `/media/${wall.id}`)).status === 404 && (await call(member, "DELETE", `/media/${wall.id}`)).status === 404);

// --- small pictures, made by the Worker
const seen = await until(() => api(leader, "GET", "/media"), (list) => list.items.every((item) => item.preview || item.peaks.length));
const by = (name) => seen.items.find((item) => item.name === name);
check("a small picture of the photo and of the video", (await fetch(by("Red wall").preview)).headers.get("content-type") === "image/webp" && (await fetch(by("Welcome").preview)).ok && by("Welcome").width === 160, JSON.stringify(seen.items).slice(0, 600));
check("a sound's shape, and how long it lasts", by("Pad").peaks.length > 10 && Math.abs(by("Pad").seconds - 1.5) < 0.1, JSON.stringify(by("Pad")));

// --- on slides and in quizzes
{
  const el = (id, more) => ({ id: `el_${id}`, x: 0, y: 0, w: 400, h: 300, ...more });
  const slides = await api(leader, "POST", "/decks", { name: `Media slides ${stamp}` });
  r = await call(leader, "POST", `/decks/${slides.id}/files/from-media`, { mediaId: wall.id });
  const file = r.body;
  check("one put in a presentation: a file of its own there", r.status === 201 && file.kind === "picture" && file.id !== wall.id && file.width === 64 && (await fetch(file.url)).ok, JSON.stringify(r.body));
  check("…picked again, the same one", (await call(leader, "POST", `/decks/${slides.id}/files/from-media`, { mediaId: wall.id })).body.id === file.id);
  check("…a YouTube video is no file", (await call(leader, "POST", `/decks/${slides.id}/files/from-media`, { mediaId: tube.id })).status === 400);
  check("…only what one sees, where one may change", (await call(member, "POST", `/decks/${slides.id}/files/from-media`, { mediaId: wall.id })).status === 404);
  const theirs = await api(member, "POST", "/decks", { name: `Media theirs ${stamp}` });
  check("…not what one can't see", (await call(member, "POST", `/decks/${theirs.id}/files/from-media`, { mediaId: wall.id })).status === 404);
  r = await call(leader, "PATCH", `/decks/${slides.id}`, { document: { ...slides.document, slides: [{ id: "sld_media", background: { color: "#000000" }, elements: [el("p", { kind: "picture", file: file.id }), el("y", { kind: "youtube", video: "dQw4w9WgXcQ" })] }] } });
  check("both shown on a slide", r.status === 200, JSON.stringify(r.body).slice(0, 300));
  const uses = async (one) => (await api(leader, "GET", `/media/${one.id}`)).uses;
  check("Used in names the presentation, for a file and for a YouTube video", (await uses(wall)).decks[0]?.id === slides.id && (await uses(tube)).decks[0]?.id === slides.id, JSON.stringify(await uses(tube)));
  const quiz = await api(leader, "POST", "/quizzes", { name: `Media quiz ${stamp}` });
  r = await call(leader, "POST", `/quizzes/${quiz.id}/files/from-media`, { mediaId: sound.id });
  check("a sound put in a quiz", r.status === 201 && r.body.kind === "audio" && (await fetch(r.body.url)).ok && (await uses(sound)).quizzes[0]?.id === quiz.id, JSON.stringify(r.body));
  check("…not a YouTube video, nor by someone else", (await call(leader, "POST", `/quizzes/${quiz.id}/files/from-media`, { mediaId: tube.id })).status === 400 && (await call(member, "POST", `/quizzes/${quiz.id}/files/from-media`, { mediaId: sound.id })).status === 404);
  check("what they show isn't unused; what nothing shows is", names(await call(leader, "GET", "/media?unused=true")) === "Welcome", names(await call(leader, "GET", "/media?unused=true")));
  check("only files, when it's asked", names(await call(leader, "GET", "/media?files=true&sort=name")) === "Pad,Red wall,Welcome");
  // Gone, it changes nothing for the presentation; and nothing's left of them for what follows.
  await call(leader, "DELETE", `/media/${wall.id}`);
  check("deleted from Media, the presentation still shows it, and can't take it again", (await fetch(file.url)).ok && (await call(leader, "POST", `/decks/${slides.id}/files/from-media`, { mediaId: wall.id })).status === 404);
  await call(leader, "POST", `/media/${wall.id}/restore`);
  await call(leader, "DELETE", `/decks/${slides.id}`);
  await call(leader, "DELETE", `/quizzes/${quiz.id}`);
  check("the presentation gone, Media keeps its own", (await fetch((await api(leader, "GET", `/media/${wall.id}`)).url)).ok && (await uses(tube)).decks.length === 0);
}

// --- a team's and an organisation's
r = await post(leader, `/media?teamId=${team.id}`, red, "image/png", "Team wall.png");
const teamWall = r.body;
check("the same photo is the team's too, another one", r.status === 201 && teamWall.id !== wall.id && teamWall.owner.name === team.name, JSON.stringify(r.body));
r = await call(member, "GET", `/media?teamId=${team.id}`);
check("its members see it, and don't change it", names(r) === "Team wall" && r.body.items[0].canEdit === false && (await call(member, "PATCH", `/media/${teamWall.id}`, { name: "Mine" })).status === 403 && (await call(member, "DELETE", `/media/${teamWall.id}`)).status === 403);
check("…nor add to it from here", (await post(member, `/media?teamId=${team.id}`, picture("pink"), "image/png", "p.png")).status === 403);
check("someone outside doesn't know it", (await call(outsider, "GET", `/media?teamId=${team.id}`)).status === 404 && (await call(outsider, "GET", `/media?organizationId=${organization}`)).status === 404);
const church = (await post(leader, `/media?organizationId=${organization}`, picture("navy"), "image/png", "Logo.png")).body;
check("an organisation's, for its members", names(await call(member, "GET", `/media?organizationId=${organization}`)) === "Logo");
r = await call(member, "GET", "/media/libraries");
check("whose Media someone sees, and where they add", JSON.stringify(r.body.map((one) => [one.scope, one.canAdd])) === JSON.stringify([["USER", true], ["TEAM", false], ["ORGANIZATION", false]]), JSON.stringify(r.body));
check("all of it at once", names(await call(member, "GET", "/media?all=true&sort=name")) === "Logo,Team wall");

// --- how it's usually shown, and a set made from it
const crop = { l: 0.25, t: 0, r: 0.25, b: 0 };
r = await call(leader, "PATCH", `/media/${teamWall.id}`, { name: "Wall", use: { crop, focus: { x: 0.5, y: 0.2 } } });
check("renamed, with a usual crop", r.status === 200 && r.body.name === "Wall" && r.body.use.crop.l === 0.25);
check("a photo has no start, a sound no crop", (await call(leader, "PATCH", `/media/${teamWall.id}`, { use: { start: 2 } })).status === 400 && (await call(leader, "PATCH", `/media/${sound.id}`, { use: { crop } })).status === 400);
await call(leader, "PATCH", `/media/${film.id}`, { use: { start: 0.5, end: 1.5 } });
const set = await api(leader, "POST", "/setlists", { name: `Media Sunday ${stamp}`, teamId: team.id, eventDate: day(10) });
const items = `/setlists/${set.id}/items`;
const used = (key) => count("DeckFile", `"storageKey"=(select "storageKey" from "MediaFile" where id='${key}')`);
const gallery = (await call(leader, "POST", items, { media: { name: "Camp", shown: { kind: "photos", seconds: 5 } } })).body.items[0];
r = await call(leader, "POST", `${items}/${gallery.id}/media/from-media`, { mediaIds: [teamWall.id, church.id] });
let deck = (await api(leader, "GET", `${items}/${gallery.id}/song`)).deck;
check("photos from Media go in a gallery, in order", r.status === 200 && deck.document.slides.length === 2 && used(teamWall.id) === 1 && used(church.id) === 1, JSON.stringify([r.body.message, deck]).slice(0, 500));
check("…shown as they usually are", deck.media.photos[deck.document.slides[0].id].crop.l === 0.25 && !deck.media.photos[deck.document.slides[1].id], JSON.stringify(deck.media));
check("a sound isn't a photo", (await call(leader, "POST", `${items}/${gallery.id}/media/from-media`, { mediaIds: [sound.id] })).status === 400);
check("what they don't see can't be used", (await call(member, "POST", `${items}/${gallery.id}/media/from-media`, { mediaIds: [teamWall.id] })).status !== 200 && (await call(leader, "POST", `${items}/${gallery.id}/media/from-media`, { mediaIds: ["nothing"] })).status === 404);
const shown = (await call(leader, "POST", items, { media: { name: "Film", shown: { kind: "video" } } })).body.items.at(-1);
await call(leader, "POST", `${items}/${shown.id}/media/from-media`, { mediaIds: [film.id] });
deck = (await api(leader, "GET", `${items}/${shown.id}/song`)).deck;
check("a video, from where it usually starts to where it stops", deck.media.start === 0.5 && deck.media.end === 1.5 && deck.document.slides[0].seconds === 1, JSON.stringify(deck.media));
await call(leader, "POST", `${items}/${shown.id}/media/from-media`, { mediaIds: [tube.id] });
deck = (await api(leader, "GET", `${items}/${shown.id}/song`)).deck;
check("…YouTube's in its place, the file gone from the set", deck.media.youtube === "dQw4w9WgXcQ" && deck.document.slides[0].elements[0].kind === "youtube" && used(film.id) === 0, JSON.stringify(deck));
const music = (await call(leader, "POST", items, { media: { name: "Pads", shown: { kind: "audio" } } })).body.items.at(-1);
await call(leader, "POST", `${items}/${music.id}/media/from-media`, { mediaIds: [sound.id] });
deck = (await api(leader, "GET", `${items}/${music.id}/song`)).deck;
check("a track, by its name in Media, its length known", deck.document.slides[0].name === "Pad" && deck.document.slides[0].seconds === 2, JSON.stringify(deck.document.slides));

// --- where it's used
r = await call(leader, "GET", `/media/${teamWall.id}`);
check("a set still to come is said to be", r.body.uses?.sets.length === 1 && r.body.uses.sets[0].id === set.id && r.body.uses.sets[0].upcoming === true, JSON.stringify(r.body.uses));
check("YouTube's too", (await api(leader, "GET", `/media/${tube.id}`)).uses.sets.length === 1);
r = await call(leader, "GET", "/media?unused=true&sort=name");
check("not used anywhere: only the film, the photo's file being in the team's set", names(r) === "Welcome", names(r));
sql(`update "Setlist" set "eventDate"='${day(-3)}' where id='${set.id}'`);
check("…once it's past, it isn't still to come", (await api(leader, "GET", `/media/${teamWall.id}`)).uses.sets[0].upcoming === false);
sql(`update "Setlist" set "eventDate"='${day(10)}' where id='${set.id}'`);
// Another team of the organisation's, whose sets the leader doesn't open.
const other = await api(outsider, "POST", "/teams", { name: `Media other ${stamp}` });
sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "updatedAt") values ('moout${stamp}', '${organization}', '${outsider.id}', 'MEMBER', now())`);
sql(`update "Team" set "organizationId"='${organization}' where id='${other.id}'`);
const theirs = await api(outsider, "POST", "/setlists", { name: "Elsewhere", teamId: other.id, eventDate: day(4) });
const theirItem = (await call(outsider, "POST", `/setlists/${theirs.id}/items`, { media: { name: "Logo", shown: { kind: "photos" } } })).body.items[0];
check("the organisation's goes in any of its teams' sets", (await call(outsider, "POST", `/setlists/${theirs.id}/items/${theirItem.id}/media/from-media`, { mediaIds: [church.id] })).status === 200);
r = (await api(member, "GET", `/media/${church.id}`)).uses;
check("…said to who can't open that set, without its name", r.sets.length === 1 && r.others.sets === 1 && r.others.upcoming === 1 && !JSON.stringify(r).includes("Elsewhere"), JSON.stringify(r));

// --- what's in a set, kept
const loose = (await call(leader, "POST", items, { media: { name: "Loose", shown: { kind: "photos" } } })).body.items.at(-1);
await post(leader, `${items}/${loose.id}/media`, picture("olive"), "image/png", "olive.png");
await post(leader, `${items}/${loose.id}/media`, picture("teal"), "image/png", "teal.png");
check("a photo added to a set isn't in Media by itself", !names(await call(leader, "GET", "/media?all=true")).includes("olive"));
deck = (await api(leader, "GET", `${items}/${loose.id}/song`)).deck;
const [olive, teal] = deck.document.slides.map((slide) => slide.id);
await call(leader, "PATCH", `${items}/${loose.id}`, { media: { shown: { kind: "photos", photos: { [olive]: { crop } } } } });
r = await call(leader, "POST", `${items}/${loose.id}/media/keep`, { slides: [olive] });
check("one of them kept, in the set's team's Media, as it's shown there", r.body.kept === 1 && (await api(member, "GET", `/media?teamId=${team.id}&q=olive`)).items[0]?.use?.crop?.l === 0.25, JSON.stringify(r.body));
check("…all of them, the one there already not twice", (await call(leader, "POST", `${items}/${loose.id}/media/keep`, {})).body.kept === 1 && names(await call(leader, "GET", `/media?teamId=${team.id}&sort=name`)) === "Wall,olive,teal", names(await call(leader, "GET", `/media?teamId=${team.id}&sort=name`)));
check("who can't change the set can't", (await call(member, "POST", `${items}/${loose.id}/media/keep`, {})).status !== 200);
check("a YouTube video too", (await call(leader, "POST", `${items}/${shown.id}/media/keep`, {})).body.kept === 1 && names(await call(leader, "GET", `/media?teamId=${team.id}&kind=video`)) === "Film");
await call(leader, "DELETE", `${items}/${loose.id}`);
const tealRow = (await api(leader, "GET", `/media?teamId=${team.id}&q=teal`)).items[0];
check("its item gone from the set, it stays in Media", (await fetch(tealRow.url)).ok && teal !== olive);

// --- the bin
check("deleted, it's in the bin", (await call(leader, "DELETE", `/media/${teamWall.id}`)).status === 204 && !names(await call(leader, "GET", `/media?teamId=${team.id}`)).includes("Wall"));
r = await call(leader, "GET", `/media?teamId=${team.id}&bin=true`);
check("…for thirty days, by whom", names(r) === "Wall" && r.body.items[0].deletedBy?.startsWith("Media leader") && Math.round((new Date(r.body.items[0].purgeAt) - new Date(r.body.items[0].deletedAt)) / 86_400_000) === 30, JSON.stringify(r.body));
check("…not for who can't bring it back", (await call(member, "GET", `/media?teamId=${team.id}&bin=true`)).body.total === 0 && (await call(member, "POST", `/media/${teamWall.id}/restore`)).status === 404);
deck = (await api(leader, "GET", `${items}/${gallery.id}/song`)).deck;
check("…the set showing it still does", deck.files.length === 2 && (await fetch(deck.files[0].url)).ok);
check("…nothing new is made from it", (await call(leader, "POST", `${items}/${gallery.id}/media/from-media`, { mediaIds: [teamWall.id] })).status === 404);
check("brought back as it was", (await call(leader, "POST", `/media/${teamWall.id}/restore`)).body.use?.crop?.l === 0.25 && names(await call(leader, "GET", `/media?teamId=${team.id}&q=wall`)) === "Wall");
check("only what's in the bin is deleted for good", (await call(leader, "DELETE", `/media/${teamWall.id}/for-good`)).status === 409);
await call(leader, "DELETE", `/media/${teamWall.id}`);
check("the same file added again comes out of it", (await post(leader, `/media?teamId=${team.id}`, red, "image/png", "x.png")).body.id === teamWall.id);
await call(leader, "DELETE", `/media/${tealRow.id}`);
check("deleted for good, its file goes", (await call(leader, "DELETE", `/media/${tealRow.id}/for-good`)).status === 204 && (await fetch(tealRow.url)).status === 403 && count("MediaFile", `id='${tealRow.id}'`) === 0);
await call(leader, "DELETE", `/media/${teamWall.id}`);
await call(leader, "DELETE", `/media/${teamWall.id}/for-good`);
check("…but not where a set shows it", (await fetch(deck.files[0].url)).ok);

// --- what images and videos are kept as
const wide = (color) => picture(color, "2400x1200");
r = await post(leader, `/media?organizationId=${organization}`, wide("gold"), "image/png", "gold.png");
check("4K unless said otherwise", r.body.width === 2400 && (await api(leader, "GET", `/media/limits?teamId=${team.id}`)).maxSide === 3840, JSON.stringify(r.body));
check("only its admins say", (await call(member, "PATCH", `/organizations/${organization}`, { mediaMaxSide: 1920 })).status === 403 && (await call(leader, "PATCH", `/organizations/${organization}`, { mediaMaxSide: 1000 })).status === 400);
r = await call(leader, "PATCH", `/organizations/${organization}`, { mediaMaxSide: 1920, mediaMaxVideoMb: 1 });
check("an organisation keeps them at Full HD", r.status === 200 && r.body.mediaMaxSide === 1920 && r.body.mediaMaxVideoMb === 1, JSON.stringify(r.body).slice(0, 300));
r = await post(leader, `/media?teamId=${team.id}`, wide("coral"), "image/png", "coral.png");
check("…its teams' too: made smaller", r.body.width === 1920 && r.body.height === 960, JSON.stringify(r.body));
await post(leader, `${items}/${gallery.id}/media`, wide("plum"), "image/png", "plum.png");
deck = (await api(leader, "GET", `${items}/${gallery.id}/song`)).deck;
check("…and straight in a set", deck.files.some((file) => file.width === 1920 && file.height === 960), JSON.stringify(deck.files.map((file) => file.width)));
check("one's own aren't", (await post(leader, "/media", wide("coral"), "image/png", "coral.png")).body.width === 2400);
const heavy = Buffer.concat([clip, Buffer.alloc(1_100_000, stamp % 251)]);
r = await post(leader, `/media?teamId=${team.id}`, heavy, "video/webm", "heavy.webm");
check("a video over its limit is refused, saying so", r.status === 413 && r.body.message.includes("1 MB"), JSON.stringify(r.body));
check("…what was there already stays as it was", (await api(leader, "GET", `/media?organizationId=${organization}&q=gold`)).items[0].width === 2400);

// The server's, for who has no organisation.
const server = await api(admin, "GET", "/admin/storage/limits");
check("the server's own, for people and teams without an organisation", server.mediaMaxSide === null && (await call(admin, "PUT", "/admin/storage/limits", { mediaMaxSide: 1920 })).status === 204 && (await post(leader, "/media", wide("khaki"), "image/png", "khaki.png")).body.width === 1920);
await call(admin, "PUT", "/admin/storage/limits", { mediaMaxSide: null });

// --- whoever goes, or their team
r = await call(leader, "DELETE", `/teams/${team.id}`);
check("a team that has files in Media keeps them first", r.status === 409 && r.body.message.includes("Media"), JSON.stringify(r.body));
await call(admin, "PUT", "/admin/organizations/settings", { mode: "NONE" });

finish();
