// HTML presentations (issue #768): a .html file imported into a deck is one slide showing it whole, its
// pages that slide's steps named by their headings, the file kept as the deck's (never served as a page
// by the API), what it links to on the internet counted; the page it's shown in, served by every web
// app, is walled off by its own policy; a set's deck carries the file; the presenter's taps travel with
// what's presented.
import { API, SCREEN, SLIDES, WEB, api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { htmlDeck } from "../lib/html-deck.mjs";

const maker = await user("HTML deck maker");
const stranger = await user("HTML deck stranger");
const upload = async (who, path, body, filename, type = "text/html") => {
  const form = new FormData();
  form.append("file", new Blob([body], { type }), filename);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};

const deck = await api(maker, "POST", "/decks", { name: `Guide ${stamp}` });
let r = await upload(maker, `/decks/${deck.id}/import`, htmlDeck(API), "Guide_travaux.html");
const slide = r.body?.document?.slides?.[0];
const html = slide?.elements?.[0];
check("imported at once: one slide, the presentation filling it", r.status === 201 && r.body.document.slides.length === 1 && html?.kind === "html" && html.x === 0 && html.y === 0 && html.w === 1920 && html.h === 1080, `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
check("its pages found, named by their headings", html?.pages === 3 && html.titles.join("|") === "Welcome|Middle|The end", JSON.stringify(html));
check("the slide named by its title, its words searchable", slide?.name === "Works guide" && slide.words.includes("Middle") && slide.source?.kind === "html", JSON.stringify(slide).slice(0, 300));
check("the summary: done, the script it links to on the internet counted", r.body?.importing?.state === "done" && r.body.importing.leftOut?.outside === 1, JSON.stringify(r.body?.importing));
const file = r.body?.files?.find((one) => one.id === html?.file);
check("kept as the deck's file", file?.kind === "html" && file.url.includes("signature="), JSON.stringify(r.body?.files));
const served = await fetch(file.url);
check("the API never serves it as a page: a sandboxed download", served.status === 200 && served.headers.get("content-type") === "application/octet-stream" && served.headers.get("content-security-policy") === "sandbox", `${served.status} ${served.headers.get("content-type")}`);
check("…its bytes as they came", (await served.text()).includes("<h1>Welcome</h1>"));

r = await upload(maker, `/decks/${deck.id}/import`, "<p>just a note</p>", "note.txt", "text/plain");
check("a file that isn't one is refused", r.status === 400, `${r.status}`);
r = await upload(stranger, `/decks/${deck.id}/import`, htmlDeck(API), "Guide.html");
check("only who can change the deck imports into it", r.status === 403 || r.status === 404, `${r.status}`);
r = await upload(maker, `/decks/${deck.id}/import`, "<!DOCTYPE html><html><body><h1>Only one page</h1></body></html>", "One.html");
const one = r.body?.document?.slides?.[1]?.elements?.[0];
check("a page with no slides of its own is one page, at the end of the deck", r.status === 201 && one?.kind === "html" && one.pages === 1, JSON.stringify(r.body?.document?.slides?.[1]).slice(0, 300));

r = await call(maker, "DELETE", `/decks/${deck.id}/files/${html.file}`);
check("its file stays while a slide shows it", r.status === 409, `${r.status}`);
const changed = structuredClone(r.status === 409 ? (await api(maker, "GET", `/decks/${deck.id}`)).document : deck.document);
changed.slides[0].elements[0].pages = 0;
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: changed });
check("a presentation with no pages is refused", r.status === 400, `${r.status}`);

const kept = (await api(maker, "GET", `/decks/${deck.id}`)).document;
const noted = structuredClone(kept);
noted.slides[0].notes = "Tap the button";
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: noted });
check("a deck with one is changed and saved as any other", r.status === 200 && r.body.document.slides[0].notes === "Tap the button", `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
const wrong = structuredClone(r.status === 200 ? r.body.document : kept);
wrong.slides[0].elements = [{ id: "el_wrong_picture", kind: "picture", file: html.file, x: 0, y: 0, w: 100, h: 100 }];
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: wrong });
check("its file isn't shown as a picture", r.status === 400, `${r.status}`);

// --- the page it's shown in: every web app's, walled off by its own policy
for (const [name, origin] of [["Slides", SLIDES], ["the screen app", SCREEN], ["Songverse", WEB]]) {
  const frame = await fetch(`${origin}/html-deck-frame`);
  const policy = frame.headers.get("content-security-policy") ?? "";
  check(`${name} serves the page it's shown in, walled off`, frame.status === 200 && policy.includes("sandbox allow-scripts") && policy.includes("connect-src 'none'") && !policy.includes("allow-same-origin") && (await frame.text()).includes('type:"frame"'), `${frame.status} ${policy}`);
}
const app = await fetch(`${SLIDES}/`, { redirect: "manual" });
check("…and lets its own pages hold it", (app.headers.get("content-security-policy") ?? "frame-src 'self'").includes("frame-src 'self'"), app.headers.get("content-security-policy") ?? "");

// --- in a set: the screens get the file
const set = await api(maker, "POST", "/setlists", { name: `HTML deck set ${stamp}` });
r = await call(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
const item = r.body?.items?.[0];
const view = await api(maker, "GET", `/setlists/${set.id}/items/${item.id}/song`);
check("a set's deck carries the presentation's file", view.deck?.files?.some((one) => one.id === html.file && one.kind === "html"), JSON.stringify(view.deck?.files ?? view).slice(0, 300));

finish();
