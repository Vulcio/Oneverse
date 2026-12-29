// One song per catalogue number (issue #1039): the catalogue and its number
// make one song, though each organisation starting it from its songbook has a
// copy of its own. Someone in both sees it once in their library (their copy
// with words first), with how many other copies there are, and the song's page
// lists the others they can open. A correction to the catalogue reaches every
// copy that still had the old value - one its owner changed keeps theirs - in
// the copy's history, by who corrected it; also through a catalogue file.
import { stamp, sql, check, user, call, api, finish } from "../lib/harness.mjs";

const admin = await user("copies global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const bossA = await user("copies boss A");
const bossB = await user("copies boss B");
const both = await user("copies in both");
const onlyA = await user("copies only A");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const orgA = (await call(bossA, "POST", "/organizations", { name: `Church A ${stamp}` })).body;
const orgB = (await call(bossB, "POST", "/organizations", { name: `Church B ${stamp}` })).body;
const join = async (boss, org, who) => call(who, "POST", `/organizations/join/${(await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body.token}`);
await join(bossA, orgA, both);
await join(bossB, orgB, both);
await join(bossA, orgA, onlyA);

const abbr = `CP${stamp}`.slice(0, 12);
const title = `Grace ${stamp}`;
const catalog = (await call(admin, "POST", "/songbook-catalogs", { name: `Copies catalogue ${stamp}`, abbreviation: abbr, language: "en" })).body;
let r = await call(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, {
  filename: "copies.csv",
  content: `Number,Title,Composer,Key,Copyright\n1,${title},Anne Writer,G,Old Press\n2,Second ${stamp},Bob Writer,D,\n`,
});
check("the catalogue has two entries", r.status === 200 && r.body.created === 2, JSON.stringify(r.body));
const entries = (await call(admin, "GET", `/songbook-catalogs/${catalog.id}`)).body.entries;
const entry = (code) => entries.find((one) => one.entryCode === code);

// Each organisation's songbook from the catalogue starts number 1; B starts number 2 too.
const bookA = (await call(bossA, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id, organizationId: orgA.id })).body;
const bookB = (await call(bossB, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id, organizationId: orgB.id })).body;
const start = async (boss, book, code) => (await call(boss, "POST", `/songbooks/${book.id}/catalog-entries/${entry(code).id}/materialize`)).body.songVersionId;
const copyA = await start(bossA, bookA, "1");
const copyB = await start(bossB, bookB, "1");
const secondB = await start(bossB, bookB, "2");
check("each organisation started its own copy", !!copyA && !!copyB && copyA !== copyB, JSON.stringify({ copyA, copyB }));
r = await call(bossA, "PATCH", `/song-versions/${copyA}`, { content: "[Verse 1]\n[G]Amazing grace" });
check("A's copy gets words", r.status === 200, JSON.stringify(r.body).slice(0, 200));
r = await call(bossB, "PATCH", `/song-versions/${copyB}`, { copyright: "Our own licence" });
check("B changes its copy's copyright", r.status === 200, JSON.stringify(r.body).slice(0, 200));

// --- the library shows the number once
let page = await api(both, "GET", `/song-versions?q=${encodeURIComponent(title)}`);
check(
  "someone in both organisations sees it once: the copy with words, saying there's one more",
  page.total === 1 && page.items[0]?.id === copyA && page.items[0]?.otherCopies === 1,
  JSON.stringify(page.items.map((item) => ({ id: item.id, otherCopies: item.otherCopies }))),
);
page = await api(both, "GET", `/song-versions?q=${encodeURIComponent(title)}&allCopies=true`);
check("…every copy when asked", page.total === 2 && page.items.every((item) => !item.otherCopies), JSON.stringify(page.items.map((item) => item.id)));
page = await api(bossB, "GET", `/song-versions?q=${encodeURIComponent(title)}`);
check("someone in one organisation sees their own copy, alone", page.total === 1 && page.items[0]?.id === copyB && !page.items[0]?.otherCopies, JSON.stringify(page.items));
page = await api(both, "GET", `/song-versions?q=${encodeURIComponent(`${abbr} 1`)}`);
check(
  "…also found by its number",
  page.items.some((item) => item.id === copyA && item.otherCopies === 1) && !page.items.some((item) => item.id === copyB),
  JSON.stringify(page.items.map((item) => item.id)),
);
r = await call(both, "GET", `/song-versions/${copyB}/neighbors?q=${encodeURIComponent(title)}`);
check("the copy left out isn't in the list's order", r.status === 200 && r.body.position === null, JSON.stringify(r.body));

// --- the song's page: the same song elsewhere
r = await call(both, "GET", `/song-versions/${copyA}/copies`);
check(
  "A's copy lists B's, as B's, with its catalogue number",
  r.status === 200 && r.body.numbers.length === 1 && r.body.numbers[0].abbreviation === abbr && r.body.numbers[0].entryCode === "1" && r.body.copies.length === 1 && r.body.copies[0].id === copyB && r.body.copies[0].owner.name === orgB.name && r.body.copies[0].hasWords === false,
  JSON.stringify(r.body),
);
r = await call(both, "GET", `/song-versions/${copyB}/copies`);
check("…and B's lists A's, with words", r.body.copies?.length === 1 && r.body.copies[0].id === copyA && r.body.copies[0].hasWords === true, JSON.stringify(r.body));
r = await call(onlyA, "GET", `/song-versions/${copyA}/copies`);
check("someone only in A doesn't see B's copy", r.status === 200 && r.body.numbers.length === 1 && r.body.copies.length === 0, JSON.stringify(r.body));
r = await call(onlyA, "GET", `/song-versions/${copyB}/copies`);
check("…nor reach it", r.status === 404 || r.status === 403, String(r.status));

// --- a correction to the catalogue reaches the copies
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}/entries/${entry("1").id}`, { title: `Amazing ${title}`, copyright: "Public domain", key: "A" });
check("the server admin corrects the entry: both copies took it", r.status === 200 && r.body.songsUpdated === 2, JSON.stringify(r.body).slice(0, 300));
const songA = await api(bossA, "GET", `/song-versions/${copyA}`);
const songB = await api(bossB, "GET", `/song-versions/${copyB}`);
check("A's copy has the new title, copyright and key", songA.title === `Amazing ${title}` && songA.copyright === "Public domain" && songA.documentJson.defaults.key === "A", JSON.stringify({ t: songA.title, c: songA.copyright, d: songA.documentJson.defaults }));
check("…and kept its words", JSON.stringify(songA.documentJson.sections).includes("Amazing grace"), JSON.stringify(songA.documentJson.sections).slice(0, 200));
check("B's copy has the new title, and keeps the copyright B chose", songB.title === `Amazing ${title}` && songB.copyright === "Our own licence", JSON.stringify({ t: songB.title, c: songB.copyright }));
const history = await api(bossA, "GET", `/song-versions/${copyA}/history`);
const fromCatalog = history.find((one) => one.kind === "CATALOG");
check("the change is in A's copy's history, by the admin who corrected it", fromCatalog?.author?.id === admin.id && fromCatalog.changes.includes("details"), JSON.stringify(history.map((one) => ({ kind: one.kind, changes: one.changes, by: one.author?.id }))));
r = await call(admin, "PATCH", `/songbook-catalogs/${catalog.id}/entries/${entry("1").id}`, { notes: null });
check("a correction that changes nothing on the songs leaves them alone", r.status === 200 && r.body.songsUpdated === 0, JSON.stringify(r.body).slice(0, 200));

// --- through a catalogue file: credits taken as a whole
r = await call(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { filename: "fix.csv", content: `Number,Title,Composer\n2,Second ${stamp},Bob Writer ; Carl Writer\n` });
check("a catalogue file correcting a composer updates the song started from it", r.status === 200 && r.body.updated === 1 && r.body.songsUpdated === 1, JSON.stringify(r.body).slice(0, 300));
const second = await api(bossB, "GET", `/song-versions/${secondB}`);
check(
  "…which credits both now",
  second.contributors.map((one) => one.source).sort().join() === "Bob Writer,Carl Writer",
  JSON.stringify(second.contributors.map((one) => one.source)),
);
r = await call(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { filename: "fix.csv", content: `Number,Title,Composer\n2,Second ${stamp},Dan Writer\n`, dryRun: true });
check("a dry run changes no song", r.status === 200 && r.body.songsUpdated === 0 && (await api(bossB, "GET", `/song-versions/${secondB}`)).contributors.length === 2, JSON.stringify(r.body).slice(0, 200));
await call(bossB, "PATCH", `/song-versions/${secondB}`, { composers: ["Someone Else"] });
r = await call(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { filename: "fix.csv", content: `Number,Title,Composer\n2,Second ${stamp},Dan Writer\n` });
const credited = (await api(bossB, "GET", `/song-versions/${secondB}`)).contributors.map((one) => one.source);
check("credits its owner changed are kept", r.body.songsUpdated === 0 && credited.join() === "Someone Else", JSON.stringify({ songsUpdated: r.body.songsUpdated, credited }));

finish();
