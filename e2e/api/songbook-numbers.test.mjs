// Songbook numbers (issue #55): stored without a plain number's leading
// zeros, listed in reading order, and given as one reference -
// "JEM 855 · JEM3" - on the song, in search and in a set.
import sharp from "sharp";
import { api, call, check, finish, sql, tag, user } from "../lib/harness.mjs";

const me = await user("Numbers");
const abbr = [...tag].map((digit) => "ABCDEFGHIJ"[Number(digit)]).join("");
const book = await api(me, "POST", "/songbooks", { name: `Numbered ${tag}`, kind: "NUMBERED", abbreviation: abbr });
await api(me, "PATCH", `/songbooks/${book.id}`, {
  sections: [
    { label: `${abbr}1`, start: 1, end: 99 },
    { label: `${abbr}3`, start: 800, end: 900 },
  ],
});
const songs = {};
for (const code of ["0855", "2", "10", "100", "A-10", "A-2"]) {
  songs[code] = await api(me, "POST", "/song-versions", { title: `Song ${code} ${tag}`, language: "en", artists: ["Someone"] });
  await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: songs[code].id, entryCode: code });
}

let r = await call(me, "GET", `/songbooks/${book.id}`);
const codes = r.body.entries.map((entry) => entry.entryCode);
check("entries in reading order, a plain number without its leading zeros", codes.join() === "2,10,100,855,A-2,A-10", codes.join());

r = await call(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: (await api(me, "POST", "/song-versions", { title: `Dup ${tag}`, language: "en", artists: ["x"] })).id, entryCode: "002" });
check("002 is 2, already taken", r.status === 409 || r.status === 400, String(r.status));

r = await call(me, "GET", `/song-versions/${songs["0855"].id}/songbooks`);
check("the song's songbooks give its full reference", r.body[0]?.reference === `${abbr} 855 · ${abbr}3` && r.body[0].abbreviation === abbr, JSON.stringify(r.body));
r = await call(me, "GET", `/song-versions/${songs["A-2"].id}/songbooks`);
check("a code outside the volumes has no volume", r.body[0]?.reference === `${abbr} A-2`, JSON.stringify(r.body));

r = await call(me, "GET", `/songbook-entries?q=${encodeURIComponent(`${abbr} 0855`)}`);
check("search ignores leading zeros, and gives the volume", r.body.length === 1 && r.body[0].entryCode === "855" && r.body[0].sectionLabel === `${abbr}3`, JSON.stringify(r.body));

// The Library's own search finds a song by its number too (issue #424), as the search box does.
const listed = async (q) => (await api(me, "GET", `/song-versions?q=${encodeURIComponent(q)}`)).items.map((song) => song.id);
r = await listed(`${abbr} 855`);
check("the Library's search finds \"ABBR 855\"", r.includes(songs["0855"].id) && r.length === 1, JSON.stringify(r));
r = await listed(`${abbr}10`);
check("and \"ABBR10\", run together", r.includes(songs["10"].id) && !r.includes(songs["100"].id), JSON.stringify(r));
r = await listed(`Numbered ${tag} A-2`);
check("and by the songbook's name and a code", r.includes(songs["A-2"].id), JSON.stringify(r));
r = await listed(`Song 2 ${tag}`);
check("names are still found", r.includes(songs["2"].id), JSON.stringify(r));

const set = await api(me, "POST", "/setlists", { name: `Refs ${tag}` });
const detail = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: songs["0855"].id });
check("a set's song carries its references", detail.items[0].songbookReferences.join() === `${abbr} 855 · ${abbr}3`, JSON.stringify(detail.items[0].songbookReferences));


// --- printed volumes in the catalogue
const admin = await user("Catalogue admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const catalog = await api(admin, "POST", "/songbook-catalogs", { name: `Volumes ${tag}`, abbreviation: `V${abbr}` });
await api(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { content: "Number,Title\n0012,Twelve\n2,Two\n855,Eight five five\n" });
const before = await api(admin, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id });

r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: [{ label: "V1", start: 1, end: 10 }, { label: "V2", start: 5, end: 20 }] });
check("overlapping volumes are refused", r.status === 400, String(r.status));
// As {label, start, end}, whatever order the database gives the keys.
const same = (a, b) => JSON.stringify((a ?? []).map(({ label, start, end }) => [label, start, end])) === JSON.stringify((b ?? []).map(({ label, start, end }) => [label, start, end]));
const volumes = [
  { label: `V${abbr}1`, start: 1, end: 400 },
  { label: `V${abbr}3`, start: 801, end: 900 },
];
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: volumes });
check("a catalogue's volumes are saved", r.status === 200);
r = await call(admin, "GET", `/songbook-catalogs/${catalog.id}`);
check("and read back, with its entries in order, without leading zeros", same(r.body.sections, volumes) && r.body.entries.map((e) => e.entryCode).join() === "2,12,855", JSON.stringify({ s: r.body.sections, e: r.body.entries.map((e) => e.entryCode) }));

// --- a volume with no end yet (issue #1065)
const growing = [volumes[0], { label: `V${abbr}3`, start: 801, end: null }];
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: [volumes[0], { label: `V${abbr}3`, start: 801 }] });
check("a volume can have no end", r.status === 200 && same((await call(admin, "GET", `/songbook-catalogs/${catalog.id}`)).body.sections, growing), JSON.stringify(r.body).slice(0, 200));
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: [...growing, { label: `V${abbr}4`, start: 901 }] });
check("and ends before the next one", same((await call(admin, "GET", `/songbook-catalogs/${catalog.id}`)).body.sections, [...volumes, { label: `V${abbr}4`, start: 901, end: null }]));
await api(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: volumes });

const exported = await (await fetch(`${process.env.E2E_API_URL ?? "http://localhost:3001"}/songbook-catalogs/${catalog.id}/export?format=json`, { headers: { Authorization: `Bearer ${admin.bearer}` } })).json();
check("the JSON file carries them", same(exported.catalog.sections, volumes));
const copy = await call(admin, "POST", "/songbook-catalogs/import", { content: JSON.stringify({ ...exported, catalog: { ...exported.catalog, name: `Volumes copy ${tag}`, abbreviation: `W${abbr}` } }), filename: "copy.json" });
check("and a catalogue made from the file has them", copy.status === 201 && same(copy.body.catalog.sections, volumes), JSON.stringify(copy.body).slice(0, 200));

const after = await api(admin, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id });
r = await call(admin, "GET", `/songbooks/${after.id}`);
check("a songbook imported from it gets its volumes", same(r.body.sections, volumes) && !r.body.catalogSections);
// --- a songbook follows its catalogue's volumes until it has its own (issue #1069)
const readBook = async (id) => (await call(admin, "GET", `/songbooks/${id}`)).body;
let follower = await readBook(before.id);
check("one imported before the catalogue had them follows them too", same(follower.sections, volumes) && follower.followsCatalogSections && !follower.catalogSections, JSON.stringify(follower.sections));
const mine = [{ label: `M${abbr}`, start: 1, end: 1000 }];
await api(admin, "PATCH", `/songbooks/${before.id}`, { sections: mine });
await api(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: growing });
follower = await readBook(before.id);
check("one with its own keeps them, and is offered the catalogue's", same(follower.sections, mine) && !follower.followsCatalogSections && same(follower.catalogSections, growing));
follower = await readBook(after.id);
check("one without follows the catalogue's change", same(follower.sections, growing) && follower.followsCatalogSections);
await api(admin, "PATCH", `/songbooks/${before.id}`, { sections: growing });
await api(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: volumes });
follower = await readBook(before.id);
check("taking the catalogue's follows them again", same(follower.sections, volumes) && follower.followsCatalogSections);
await api(admin, "PATCH", `/songbooks/${before.id}`, { sections: mine });
await api(admin, "PATCH", `/songbooks/${before.id}`, { sections: [] });
follower = await readBook(before.id);
check("so does removing all its own", same(follower.sections, volumes) && follower.followsCatalogSections);

// --- a section's picture (issue #1075)
const API = process.env.E2E_API_URL ?? "http://localhost:3001";
// This run's own bytes: the same picture elsewhere would be the same stored file.
const mark = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="280" height="40"><rect width="${(Number(tag) % 270) + 5}" height="${(Date.now() % 35) + 3}" fill="white"/></svg>`);
const send = async (who, path, color) => {
  const form = new FormData();
  form.append("file", new Blob([await sharp({ create: { width: 300, height: 420, channels: 3, background: color } }).composite([{ input: mark, left: 10, top: 10 }]).png().toBuffer()], { type: "image/png" }), "cover.png");
  const res = await fetch(`${API}${path}/section-images`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: res.status, body: await res.json() };
};
const shown = async (key) => (await fetch(`${API}/section-images/${key}`)).status;
const cover = (await send(admin, `/songbook-catalogs/${catalog.id}`, "#cc2222")).body.image;
const covered = [{ ...volumes[0], image: cover }, volumes[1]];
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: covered });
follower = await readBook(before.id);
check("a volume's picture is saved, shown, and followed", r.status === 200 && follower.followsCatalogSections && follower.sections[0].image === cover && (await shown(cover)) === 200, JSON.stringify(r.body).slice(0, 200));
const size = await sharp(Buffer.from(await (await fetch(`${API}/section-images/${cover}`)).arrayBuffer())).metadata();
check("whole, not cut to a square", size.width === 300 && size.height === 420, `${size.width}x${size.height}`);
r = await call(admin, "PATCH", `/songbooks/${before.id}`, { sections: [{ ...mine[0], image: cover }] });
check("a songbook's own section keeps the catalogue's picture", r.status === 200 && (await readBook(before.id)).sections[0].image === cover);
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: volumes });
check("taken off the catalogue, it stays the songbook's", r.status === 200 && (await shown(cover)) === 200);
await api(admin, "PATCH", `/songbooks/${before.id}`, { sections: mine });
check("and it's gone once nothing uses it", (await shown(cover)) === 404);
r = await call(admin, "PATCH", `/songbooks/${before.id}`, { sections: [{ ...mine[0], image: "0".repeat(64) }] });
check("a picture never sent is refused", r.status === 400, String(r.status));
const second = (await send(admin, `/songbook-catalogs/${catalog.id}`, "#2222cc")).body.image;
await api(admin, "PATCH", `/songbook-catalogs/${catalog.id}`, { sections: [{ ...volumes[0], image: second }, volumes[1]] });
const file = await (await fetch(`${API}/songbook-catalogs/${catalog.id}/export?format=json`, { headers: { Authorization: `Bearer ${admin.bearer}` } })).json();
check("a file doesn't carry it", !file.catalog.sections.some((section) => "image" in section));
const stranger = await user("Volumes stranger");
check("only who changes them sends one", (await send(stranger, `/songbook-catalogs/${catalog.id}`, "#22cc22")).status === 403 && (await send(stranger, `/songbooks/${before.id}`, "#22cc22")).status === 403);

await call(admin, "DELETE", `/songbook-catalogs/${catalog.id}`);
check("a deleted catalogue leaves its volumes, and their pictures, to who followed them", same((await readBook(after.id)).sections, volumes) && (await shown(second)) === 200 && same((await readBook(before.id)).sections, mine));

finish();
