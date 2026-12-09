// Bible passages on slides (issue #648): a deck's passage holds its Bible and
// reference, never the verses. The editor reads a passage to cut it into
// slides (the reference as the Bible names it), the deck brings its verses
// when it's opened, and a set's deck brings them as its Bible allows - none
// to the screens or offline unless the admin lets it.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { importBible } from "../lib/bibles.mjs";

const admin = await user("Deck passage admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const maker = await user("Deck passages");
const stranger = await user("Not its maker");
const bible = await importBible(admin, `Deck Bible ${stamp}`, "DPB");
const deck = await api(maker, "POST", "/decks", { name: `Passages ${stamp}` });

// --- reading a passage to put in the deck
let r = await call(maker, "POST", `/decks/${deck.id}/passage`, { bibleId: bible.id, reference: "Jn 3.16-17" });
check(
  "read: its reference as the Bible names it, with its verses",
  r.status === 200 && r.body.reference === "John 3:16-17" && r.body.bookName === "John" && r.body.chapters?.[0]?.verses?.map((verse) => verse.number).join() === "16,17" && r.body.projection === false && r.body.bible?.abbreviation === "DPB",
  JSON.stringify(r.body).slice(0, 400),
);
r = await call(maker, "POST", `/decks/${deck.id}/passage`, { bibleId: bible.id, reference: "not a passage" });
check("a reference it can't read: 400", r.status === 400, `${r.status}`);
r = await call(maker, "POST", `/decks/${deck.id}/passage`, { bibleId: bible.id, reference: "John 5:1" });
check("verses the Bible lacks: 404", r.status === 404, `${r.status}`);
r = await call(maker, "POST", `/decks/${deck.id}/passage`, { bibleId: bible.id, youversionId: 1, reference: "John 3:16" });
check("two Bibles: 400", r.status === 400, `${r.status}`);
r = await call(stranger, "POST", `/decks/${deck.id}/passage`, { bibleId: bible.id, reference: "John 3:16" });
check("only someone who can change the deck", r.status === 403 || r.status === 404, `${r.status}`);

// --- the deck holds the reference only
const passage = (id, reference, part = 0) => ({ id, kind: "passage", x: 150, y: 100, w: 1600, h: 700, bible: { bibleId: bible.id }, reference, part, lines: 4 });
const opened = await api(maker, "GET", `/decks/${deck.id}`);
const slides = [
  { id: "sld_p1", elements: [passage("el_p1", "John 3:16")] },
  { id: "sld_p2", elements: [passage("el_p2", "John 3:17")] },
  { id: "sld_p3", elements: [passage("el_p3", "Psalms 23:1-2")] },
];
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...opened.document, slides } });
check("saved: a save's answer leaves the verses out", r.status === 200 && r.body.passages === undefined && r.body.document.slides.length === 3, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
check("only the reference is stored", !sql(`select document::text from "Deck" where id='${deck.id}'`).includes("shepherd"));
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...r.body.document, slides: [{ id: "sld_bad", elements: [{ ...passage("el_bad", "John 3:16"), bible: {} }] }] } });
check("a passage with no Bible is refused", r.status === 400, `${r.status}`);

const keyOf = (reference) => `bible:${bible.id}:${reference}`;
r = await call(maker, "GET", `/decks/${deck.id}`);
check(
  "opened: each passage's verses, by its key",
  r.status === 200 && r.body.passages?.[keyOf("John 3:16")]?.chapters?.[0]?.verses?.[0]?.number === 16 && r.body.passages[keyOf("Psalms 23:1-2")]?.chapters?.[0]?.verses?.length === 2 && Object.keys(r.body.passages).length === 3,
  JSON.stringify(r.body.passages ?? r.body).slice(0, 400),
);

// --- in a set: as its Bible allows
const set = await api(maker, "POST", "/setlists", { name: `Deck passages set ${stamp}` });
r = await call(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
const item = r.body.items?.[0];
check("the deck goes in a set", r.status === 201 && item?.kind === "DECK", JSON.stringify(r.body).slice(0, 300));
const versesIn = async (path) => {
  const view = path === "song" ? (await api(maker, "GET", `/setlists/${set.id}/items/${item.id}/song`)) : (await api(maker, "GET", `/setlists/${set.id}/offline${path}`)).songs.find((one) => one.item.id === item.id);
  return view?.deck?.passages?.[keyOf("John 3:16")]?.chapters.length ?? -1;
};
check("whoever opens the set reads its verses", (await versesIn("song")) === 1);
check("not on screens while its Bible may not be projected", (await versesIn("?for=screens")) === 0);
check("nor offline", (await versesIn("")) === 0);
await api(admin, "PATCH", `/admin/scriptures/bibles/${bible.id}`, { canProject: true });
check("allowed on screens: the screens' copy has them", (await versesIn("?for=screens")) === 1);
check("still not offline", (await versesIn("")) === 0);

await call(admin, "DELETE", `/admin/scriptures/bibles/${bible.id}`);
r = await call(maker, "GET", `/decks/${deck.id}`);
check("its Bible deleted: the deck opens, the passage without verses", r.status === 200 && r.body.passages?.[keyOf("John 3:16")]?.chapters?.length === 0 && r.body.passages[keyOf("John 3:16")].bible === null, JSON.stringify(r.body.passages).slice(0, 300));

finish();
