// Free pictures for slides (issue #648): Pexels and Pixabay off without a key,
// the keys in Admin > Free pictures (encrypted, never shown back, tested, a
// wrong one said so), a search a page at a time (kept a day), and a found
// picture kept with a deck - asked of the provider again by its number, the
// file downloaded by the server, answered with its credit - against the
// suites' stand-ins (lib/fake-providers.mjs).
import { connect, registerApp } from "../lib/mcp-agent.mjs";
import { api, call, check, finish, sql, user } from "../lib/harness.mjs";
import { freePictures, startFakeProviders } from "../lib/fake-providers.mjs";

const fake = await startFakeProviders();
const maker = await user("Free pictures");
const admin = await user("Free pictures admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: "", pixabayKey: "" });
const deck = await api(maker, "POST", "/decks", { name: "Free pictures deck" });
const other = await user("Someone else");

try {
  // --- off without keys
  let providers = await api(maker, "GET", "/free-pictures");
  check("without keys: none can be searched", providers.pexels === false && providers.pixabay === false, JSON.stringify(providers));
  let r = await call(maker, "GET", "/free-pictures/search?q=mountains&provider=pexels");
  check("a search says it isn't set up", r.status === 503 && /Pexels isn't set up/.test(r.body.message), JSON.stringify(r.body));

  // --- the keys, in Admin
  check("only admins see them", (await call(maker, "GET", "/admin/free-pictures")).status === 403);
  check("only admins set them", (await call(maker, "PUT", "/admin/free-pictures", { pexelsKey: freePictures.keys.pexels })).status === 403);
  check("a key has no spaces", (await call(admin, "PUT", "/admin/free-pictures", { pexelsKey: "not a key" })).status === 400);
  await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: "wrong-key-123456" });
  r = await call(admin, "POST", "/admin/free-pictures/pexels/test");
  check("a wrong key: its test says Pexels refused it", r.body.ok === false && /refused this server's API key/.test(r.body.message), JSON.stringify(r.body));
  let settings = await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: freePictures.keys.pexels });
  check("saved, the other left alone", settings.pexels.source === "database" && settings.pexels.hasDatabaseKey && settings.pixabay.source === "none", JSON.stringify(settings));
  check("never shown back", !JSON.stringify(await api(admin, "GET", "/admin/free-pictures")).includes(freePictures.keys.pexels));
  check("kept encrypted", !sql(`select "pexelsKeyEnc" from "FreePictureSettings" where id='singleton'`).includes(freePictures.keys.pexels));
  r = await call(admin, "POST", "/admin/free-pictures/pexels/test");
  check("its test works", r.body.ok === true, JSON.stringify(r.body));
  settings = await api(admin, "PUT", "/admin/free-pictures", { pixabayKey: freePictures.keys.pixabay });
  check("Pixabay's too, Pexels's kept", settings.pixabay.source === "database" && settings.pexels.source === "database", JSON.stringify(settings));
  check("an unknown provider is refused", (await call(admin, "POST", "/admin/free-pictures/unsplash/test")).status === 400);
  providers = await api(maker, "GET", "/free-pictures");
  check("now both, for anyone with Slides", providers.pexels === true && providers.pixabay === true, JSON.stringify(providers));

  // --- searching
  const asked = freePictures.asked.pexels;
  let page = await api(maker, "GET", "/free-pictures/search?q=Sunrise&provider=pexels&orientation=landscape");
  const [first] = page.pictures;
  check("a page of 24, with more", page.pictures.length === 24 && page.more === true, JSON.stringify({ n: page.pictures.length, more: page.more }));
  check("each with a small version and who took it", first.provider === "pexels" && first.thumbUrl && first.author === `Pexels Taker ${first.id}` && first.pageUrl && !("imageUrl" in first), JSON.stringify(first));
  await api(maker, "GET", "/free-pictures/search?q=sunrise&provider=pexels&orientation=landscape");
  check("the same search again is kept, not asked again", freePictures.asked.pexels === asked + 1, String(freePictures.asked.pexels - asked));
  page = await api(maker, "GET", "/free-pictures/search?q=sunrise&provider=pexels&orientation=landscape&page=2");
  check("the last page: the rest, no more", page.pictures.length === 6 && page.more === false, JSON.stringify({ n: page.pictures.length, more: page.more }));
  page = await api(maker, "GET", "/free-pictures/search?q=nomatch&provider=pixabay");
  check("nothing found is an empty page", page.pictures.length === 0 && page.more === false, JSON.stringify(page));
  page = await api(maker, "GET", "/free-pictures/search?q=crowd&provider=pixabay");
  check("Pixabay's, with its author", page.pictures.length === 24 && page.pictures[0].author.startsWith("PixabayTaker") && page.more, JSON.stringify(page.pictures[0]));
  check("a search needs words", (await call(maker, "GET", "/free-pictures/search?q=&provider=pexels")).status === 400);

  // --- one kept with a deck
  const added = await api(maker, "POST", `/decks/${deck.id}/files/free-picture`, { provider: "pexels", id: first.id });
  check("kept with the deck, with its credit", added.file.kind === "picture" && added.file.width > 0 && added.credit === `Pexels Taker ${first.id} / Pexels`, JSON.stringify(added));
  const detail = await api(maker, "GET", `/decks/${deck.id}`);
  check("in the deck's files", detail.files.some((file) => file.id === added.file.id), JSON.stringify(detail.files));
  const picture = await fetch(added.file.url);
  check("its file is served, a picture", picture.status === 200 && /^image\//.test(picture.headers.get("content-type") ?? ""), `${picture.status} ${picture.headers.get("content-type")}`);
  const pixabay = await api(maker, "POST", `/decks/${deck.id}/files/free-picture`, { provider: "pixabay", id: "105" });
  check("Pixabay's too", pixabay.credit === "PixabayTaker105 / Pixabay", JSON.stringify(pixabay));
  r = await call(maker, "POST", `/decks/${deck.id}/files/free-picture`, { provider: "pexels", id: "999999" });
  check("a number the provider doesn't have is 404", r.status === 404, JSON.stringify(r.body));
  check("an id is the provider's number, never an address", (await call(maker, "POST", `/decks/${deck.id}/files/free-picture`, { provider: "pexels", id: "https://example.com/a.jpg" })).status === 400);
  r = await call(other, "POST", `/decks/${deck.id}/files/free-picture`, { provider: "pexels", id: first.id });
  check("only someone who can change the deck adds one", r.status === 404 || r.status === 403, String(r.status));

  // --- back to the environment

  // An AI app finds one and puts it on a slide itself, its credit with it (issue #860).
  const agent = await connect(await (await registerApp("Picture Agent")).signIn(maker, "openid profile offline_access oneverse:read oneverse:write"));
  const found = await agent.call("search_free_pictures", { query: "sunrise", orientation: "landscape" });
  const picked = found.data?.pictures?.[0];
  check("an agent searches them, without their addresses", !found.isError && picked?.provider === "pexels" && picked.author && !found.text.includes("http"), found.text.slice(0, 300));
  const made = await agent.call("create_deck", { name: "Agent pictures", slides: [{ name: "Cover", background: "#101820", elements: [{ name: "title", kind: "text", x: 160, y: 800, w: 1600, text: "Sunrise", size: 120 }] }, { layout: "picture-words" }] });
  const behind = await agent.call("add_free_picture", { deckId: made.data?.id, revision: 0, slide: 1, provider: picked?.provider, id: picked?.id, name: "photo" });
  let stored = (await api(maker, "GET", `/decks/${made.data?.id}`)).document;
  const [photo] = stored.slides[0].elements;
  check("puts one behind a slide, with who took it", !behind.isError && photo.kind === "picture" && photo.w === 1920 && photo.credit === `Pexels Taker ${picked.id} / Pexels` && behind.data.credit === photo.credit, behind.text.slice(0, 400));
  const place = stored.slides[1].elements.find((one) => one.holds)?.slot;
  const filled = await agent.call("update_slide", { deckId: made.data?.id, revision: 1, slide: 2, elements: [{ name: place, file: behind.data?.file }] });
  stored = (await api(maker, "GET", `/decks/${made.data?.id}`)).document;
  const again = stored.slides[1].elements.find((one) => one.slot === place);
  check("the same one in a layout's place, still credited", !filled.isError && again?.kind === "picture" && again.credit === photo.credit, filled.text.slice(0, 400));
  const nowhere = await agent.call("add_free_picture", { deckId: made.data?.id, revision: 2, slide: 1, provider: "pexels", id: picked?.id, in: "nothing" });
  check("a place that isn't there: nothing is downloaded", nowhere.isError && /no place called "nothing"/.test(nowhere.text) && (await api(maker, "GET", `/decks/${made.data?.id}`)).files.length === 1, nowhere.text);
  await agent.client.close();

  settings = await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: "", pixabayKey: "" });
  check("cleared: back to none", settings.pexels.source === "none" && settings.pixabay.source === "none", JSON.stringify(settings));
} finally {
  fake.close();
}
finish();
