// Screen templates for decks of slides (issue #682), beside songs and Scripture: a screen's template
// for decks, picked when it's paired, in its settings or on the screen itself; a deck in its set shows
// with it while songs keep the screen's own; none, the same as songs; a saved template made for decks;
// the Presenter template's grid with its Notes widget; the operator's view of the screens the same.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const leader = await user("Deck templates");
const stranger = await user("Deck templates stranger");
const set = await api(leader, "POST", "/setlists", { name: `Deck templates ${stamp}` });
const song = (await call(leader, "POST", "/song-versions", { title: `Deck song ${stamp}`, language: "en", artists: ["Band"], content: "{start_of_verse}\nOne line\n{end_of_verse}\n", contentFormat: "CHORDPRO" })).body;
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
const deck = await api(leader, "POST", "/decks", { name: `Notices ${stamp}` });
await api(leader, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_one", notes: "Say hello" }] } });
let r = await call(leader, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
const deckItem = r.body.items?.find((one) => one.kind === "DECK");
const songItem = r.body.items?.find((one) => one.kind === "SONG");
check("(a set with a song and a deck)", !!deckItem && !!songItem, JSON.stringify(r.body).slice(0, 200));

async function anonymous(method, path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function pair(change) {
  const pairing = (await anonymous("POST", "/screens/pairings")).body;
  const screen = await call(leader, "POST", `/screens/pairings/${pairing.code}/confirm`, { setlistId: set.id, ...change });
  const token = (await anonymous("POST", `/screens/pairings/${pairing.pairingId}/claim`, { secret: pairing.secret })).body.token;
  return { screen: screen.body, status: screen.status, as: { Authorization: `Screen ${token}` } };
}
const widgets = (theme) => (theme?.grid?.widgets ?? []).map((one) => one.kind);

// Paired for the stage: the Presenter template for decks.
const stage = await pair({ name: `Stage ${stamp}`, themeTemplate: "stage-display", scriptureThemeTemplate: "stage-scripture", slidesThemeTemplate: "presenter" });
check("paired with its templates for songs, passages and decks", stage.status === 201 && stage.screen.slidesThemeTemplate === "presenter" && stage.screen.slidesThemeId === null, JSON.stringify(stage.screen));
r = await anonymous("GET", "/screens/current", null, stage.as);
const presenter = r.body.itemThemes?.[deckItem.id];
check(
  "the deck shows with the Presenter template: the slide, the next one, its notes, the clock",
  r.status === 200 && ["current-slide", "next-slide", "notes", "clock", "count-up", "slide-count"].every((kind) => widgets(presenter).includes(kind)),
  JSON.stringify(widgets(presenter)),
);
check("…the song keeps the screen's own", !r.body.itemThemes?.[songItem.id] && widgets(r.body.theme).includes("current-slide") && !widgets(r.body.theme).includes("notes"), JSON.stringify(Object.keys(r.body.itemThemes ?? {})));
check("…and the deck's notes travel with it", r.body.set?.songs?.find((one) => one.item.id === deckItem.id)?.deck?.document?.slides?.[0]?.notes === "Say hello");

// An audience screen: none, the same as songs.
const room = await pair({ name: `Room ${stamp}` });
r = await anonymous("GET", "/screens/current", null, room.as);
check("no template for decks: the same as songs", room.screen.slidesThemeTemplate === null && !r.body.itemThemes?.[deckItem.id], JSON.stringify(r.body.itemThemes ?? {}));

// A saved template made for decks.
r = await call(leader, "POST", "/screen-themes", {
  name: `Lobby decks ${stamp}`,
  content: { builtIn: "classic" },
  background: { builtIn: "classic" },
  template: { madeFor: ["slides"], grid: { widgets: [{ id: "slide", kind: "current-slide", x: 0, y: 0, w: 9, h: 12 }, { id: "notes", kind: "notes", x: 9, y: 0, w: 3, h: 12 }] } },
});
check("a saved template made for decks, with a Notes widget", r.status === 201 && r.body.template.madeFor.join() === "slides" && widgets(r.body.template).includes("notes"), `${r.status} ${JSON.stringify(r.body.template ?? r.body).slice(0, 300)}`);
const saved = r.body;
r = await call(leader, "PATCH", `/screens/${room.screen.id}`, { slidesThemeId: saved.id });
check("put on a screen for its decks", r.status === 200 && r.body.slidesThemeId === saved.id && r.body.slidesThemeTemplate === null, JSON.stringify(r.body));
r = await anonymous("GET", "/screens/current", null, room.as);
check("…its decks show with it", widgets(r.body.itemThemes?.[deckItem.id]).includes("notes"), JSON.stringify(r.body.itemThemes?.[deckItem.id]?.grid ?? null));
const strangers = await api(stranger, "POST", "/screen-themes", { name: `Not yours ${stamp}`, content: { builtIn: "classic" }, background: { builtIn: "classic" }, template: { madeFor: ["slides"] } });
r = await call(leader, "PATCH", `/screens/${room.screen.id}`, { slidesThemeId: strangers.id });
check("someone else's template: refused", r.status === 404 || r.status === 403, String(r.status));

// Picked on the screen itself.
r = await anonymous("GET", "/screens/current/themes", null, room.as);
check("the screen's menu knows its template for decks", r.body.slidesThemeId === saved.id, JSON.stringify(r.body).slice(0, 200));
r = await anonymous("POST", "/screens/current/theme", { themeId: null, themeTemplate: "presenter", for: "slides" }, room.as);
check("picked on the screen: the built-in Presenter", r.status === 201 || r.status === 200 ? r.body.slidesThemeTemplate === "presenter" && r.body.slidesThemeId === null : false, `${r.status} ${JSON.stringify(r.body)}`);
r = await anonymous("POST", "/screens/current/theme", { themeId: null, themeTemplate: null, for: "slides" }, room.as);
check("…and back to the same as songs", r.body?.slidesThemeTemplate === null && r.body.slidesThemeId === null, JSON.stringify(r.body));
r = await anonymous("POST", "/screens/current/theme", { themeId: null, themeTemplate: null, for: "lobby" }, room.as);
check("a kind it doesn't know: refused", r.status === 400, String(r.status));

// The operator's view of the set's screens draws each as it is.
r = await call(leader, "GET", `/screens/looks?setlistId=${set.id}`);
const looks = r.body?.screens ?? [];
check("the operator sees the stage screen's deck in the Presenter template", widgets(looks.find((one) => one.id === stage.screen.id)?.itemThemes?.[deckItem.id]).includes("notes") && !looks.find((one) => one.id === room.screen.id)?.itemThemes?.[deckItem.id], `${r.status} ${JSON.stringify(looks.map((one) => [one.id, Object.keys(one.itemThemes ?? {})]))}`);

// Deleting the saved template leaves the screen's decks as its songs.
await api(leader, "PATCH", `/screens/${room.screen.id}`, { slidesThemeId: saved.id });
await call(leader, "DELETE", `/screen-themes/${saved.id}`);
check("its template deleted: the screen's decks go back to the same as songs", sql(`select coalesce("slidesThemeId", 'none') from "Screen" where id='${room.screen.id}'`) === "none");

finish();
