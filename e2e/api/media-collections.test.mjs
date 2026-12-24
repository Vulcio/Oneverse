// Collections in Media (issue #910): photos, videos and sounds of one owner's kept together; who sees and
// changes them; one put in a set at once; and what changed in it since, offered to the set, never imposed.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const leader = await user("Collections leader");
const member = await user("Collections member");
const outsider = await user("Collections outsider");
const team = await api(leader, "POST", "/teams", { name: `Collections team ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('mct${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);

const tmp = mkdtempSync("/tmp/collections-");
const made = (name, ...args) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, `${tmp}/${name}`]);
  return Buffer.concat([readFileSync(`${tmp}/${name}`), Buffer.from(`${stamp}${name}`)]);
};
const post = async (who, path, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const answer = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
  return answer.json();
};
const photo = (who, name, of = `?teamId=${team.id}`) => post(who, `/media${of}`, made(`${name}.png`, "-f", "lavfi", "-i", "color=teal:size=64x48", "-frames:v", "1"), "image/png", `${name}.png`);
const [a, b, c, d, e] = [await photo(leader, "A"), await photo(leader, "B"), await photo(leader, "C"), await photo(leader, "D"), await photo(leader, "E")];
const mine = await photo(leader, "Mine", "");
const tone = await post(leader, `/media?teamId=${team.id}&seconds=90`, made("tone.wav", "-f", "lavfi", "-i", "sine=duration=90"), "audio/x-wav", "Pad.wav");
await api(leader, "PATCH", `/media/${b.id}`, { use: { crop: { l: 0.1, t: 0, r: 0, b: 0 } } });
await api(leader, "PATCH", `/media/${tone.id}`, { use: { start: 10, end: 70 } });

const film = await api(leader, "POST", "/media/youtube", { teamId: team.id, youtube: "dQw4w9WgXcQ", name: "Film" });
const look = { seconds: 5, style: "canvas", loop: true };
const gallery = { kind: "photos", ...look };
const names = (one) => one.items.map((item) => item.name).join("");

// --- made, seen and changed
let r = await call(leader, "POST", "/media/collections", { teamId: team.id, name: "Camp", shown: { photos: look }, mediaIds: [a.id, b.id, c.id] });
const camp = r.body;
check("a collection is made of the team's photos, in order", r.status === 201 && names(camp) === "ABC" && camp.counts.photos === 3 && camp.shown.photos.style === "canvas" && camp.shown.audio.loop === false && camp.owner.name === team.name && camp.canEdit === true, JSON.stringify(r.body));
const playlist = await api(leader, "POST", "/media/collections", { teamId: team.id, name: "Before", mediaIds: [tone.id] });
check("…and one of sounds, as long as their usual parts", playlist.seconds === 60, JSON.stringify(playlist));
r = await call(member, "GET", `/media/collections?teamId=${team.id}`);
check("its members see them, by name, with the first few", r.body.map((one) => one.name).join() === "Before,Camp" && r.body[1].first.length === 3 && r.body[1].canEdit === false, JSON.stringify(r.body));
check("…by what they hold too", (await api(member, "GET", `/media/collections?all=true&has=photos`)).map((one) => one.name).join() === "Camp");
check("nobody else does", (await call(outsider, "GET", `/media/collections/${camp.id}`)).status === 404 && (await call(outsider, "GET", `/media/collections?teamId=${team.id}`)).status === 404 && (await api(outsider, "GET", "/media/collections?all=true")).length === 0);
check("a member neither makes, changes nor deletes one", (await call(member, "POST", "/media/collections", { teamId: team.id, name: "x" })).status === 403 && (await call(member, "PATCH", `/media/collections/${camp.id}`, { name: "x" })).status === 403 && (await call(member, "DELETE", `/media/collections/${camp.id}`)).status === 403);
check("only what's in the same Media goes in it", (await call(leader, "PATCH", `/media/collections/${camp.id}`, { add: [mine.id] })).status === 400);
r = await api(leader, "PATCH", `/media/collections/${camp.id}`, { add: [tone.id, film.id] });
check("sounds and videos go in it with the photos", r.counts.photos === 3 && r.counts.videos === 1 && r.counts.sounds === 1 && r.seconds === 60 && r.first.map((one) => one.name).join("") === "ABC", JSON.stringify(r));

// --- put in a set
const set = await api(leader, "POST", "/setlists", { name: `Camp report ${stamp}`, teamId: team.id });
const itemOf = async (name, shown) => (await api(leader, "POST", `/setlists/${set.id}/items`, { media: { name, shown } })).items.at(-1).id;
const item = await itemOf("Camp", gallery);
const at = `/setlists/${set.id}/items/${item}`;
const view = async () => (await api(leader, "GET", `${at}/song`)).deck;
const slides = async () => (await view()).document.slides.map((slide) => slide.name).join("");
const changes = async (who = leader) => (await api(who, "GET", `${at}/media/collection`)).changes;
check("photos picked or a collection, not both", (await call(leader, "POST", `${at}/media/from-media`, { mediaIds: [a.id], collectionId: camp.id })).status === 400 && (await call(leader, "POST", `${at}/media/from-media`, {})).status === 400);
check("sounds alone don't go in photos", (await call(leader, "POST", `${at}/media/from-media`, { collectionId: playlist.id })).status === 400);
r = await call(leader, "POST", `${at}/media/from-media`, { collectionId: camp.id });
const deck = await view();
check("its photos go in a set at once, in order, as each is usually shown", r.status === 200 && (await slides()) === "ABC" && deck.media.photos[deck.document.slides[1].id].crop.l === 0.1, JSON.stringify(r.body));
check("…only in an item of its own", (await call(leader, "POST", `${at}/media/from-media`, { collectionId: camp.id })).status === 409);
const uses = await api(leader, "GET", `/media/collections/${camp.id}`);
check("the collection says which sets it's in", uses.sets === 1 && uses.uses.sets[0]?.id === set.id, JSON.stringify(uses.uses));
check("nothing has changed yet", (await changes()) === null);

// --- the set's own changes aren't the collection's
const ids = (await view()).document.slides.map((slide) => slide.id);
await api(leader, "PATCH", at, { media: { order: [ids[2], ids[0], ids[1]] } });
check("the set's own order isn't a change", (await changes()) === null);

// --- the collection changes
r = await api(leader, "PATCH", `/media/collections/${camp.id}`, { add: [d.id], remove: [a.id], order: [b.id, d.id, c.id] });
check("photos are added, taken out and put in order", names({ items: r.items.filter((one) => one.kind === "picture") }) === "BDC", names(r));
check("the set stays as it was prepared", (await slides()) === "CAB");
let found = await changes();
check("…and who changes it is told", found?.name === "Camp" && found.added.map((one) => one.name).join() === "D" && found.removed.join() === ids[0] && found.reordered === false, JSON.stringify(found));
check("a member of the team who doesn't change the set isn't asked", (await call(member, "GET", `${at}/media/collection`)).status === 403);
r = await call(leader, "POST", `${at}/media/collection`, { take: true });
check("taken, the new one follows the one it follows in the collection, the set's order kept", r.status === 200 && (await slides()) === "CBD", await slides());
check("…a crop with it", Object.keys((await view()).media.photos).join() === ids[1]);
check("…and nothing more to say", (await changes()) === null);
await api(leader, "PATCH", `/media/collections/${camp.id}`, { add: [e.id] });
await api(leader, "POST", `${at}/media/collection`, { take: false });
check("left as it is, it isn't said again", (await changes()) === null && (await slides()) === "CBD");
await api(leader, "PATCH", `/media/collections/${camp.id}`, { order: [e.id, d.id, c.id, b.id] });
found = await changes();
check("a new order is a change", found.reordered === true && found.added.length === 0, JSON.stringify(found));
await api(leader, "POST", `${at}/media/collection`, { take: true });
check("…followed when it's taken", (await slides()) === "DCB", await slides());

// --- its other parts, each an item
const heard = await itemOf("Camp", { kind: "audio", ...camp.shown.audio });
r = await call(leader, "POST", `/setlists/${set.id}/items/${heard}/media/from-media`, { collectionId: camp.id });
const track = (await api(leader, "GET", `/setlists/${set.id}/items/${heard}/song`)).deck;
check("its sounds go in a playlist, without the photos", r.status === 200 && track.document.slides.length === 1 && Object.values(track.media.tracks)[0].name === "Pad", JSON.stringify(track.media));
check("…which has nothing to say when only photos change", (await api(leader, "GET", `/setlists/${set.id}/items/${heard}/media/collection`)).changes === null);
const shownFilm = await itemOf("Film", { kind: "video" });
check("a video is one of its videos, said which", (await call(leader, "POST", `/setlists/${set.id}/items/${shownFilm}/media/from-media`, { collectionId: camp.id })).status === 400);
r = await call(leader, "POST", `/setlists/${set.id}/items/${shownFilm}/media/from-media`, { collectionId: camp.id, mediaIds: [film.id] });
check("…and it's shown by itself, with nothing to follow", r.status === 200 && (await api(leader, "GET", `/setlists/${set.id}/items/${shownFilm}/song`)).deck.media.youtube === "dQw4w9WgXcQ" && (await api(leader, "GET", `/setlists/${set.id}/items/${shownFilm}/media/collection`)).changes === null, JSON.stringify(r.body).slice(0, 300));

// --- the bin
const photos = async () => names({ items: (await api(leader, "GET", `/media/collections/${camp.id}`)).items.filter((one) => one.kind === "picture") });
await api(leader, "DELETE", `/media/${c.id}`);
check("what's in the bin isn't in the collection", (await photos()) === "EDB" && (await changes()).removed.length === 1);
await api(leader, "POST", `/media/${c.id}/restore`);
check("…and has its place again when it's put back", (await photos()) === "EDCB" && (await changes()) === null);

// --- deleted
check("deleted, what it held stays in Media and in the set", (await call(leader, "DELETE", `/media/collections/${camp.id}`)).status === 204 && (await api(leader, "GET", `/media?teamId=${team.id}&kind=picture`)).total === 5 && (await slides()) === "DCB" && (await changes()) === null);
check("…and there's nothing to follow any more", (await call(leader, "POST", `${at}/media/collection`, { take: true })).status === 404);

finish();
