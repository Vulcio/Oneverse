// A presentation's public link (issue #905): made by who manages the
// presentation, it opens the slides without an account, and nothing its owner
// keeps - notes, hidden slides nothing opens, whose it is, the files' names.
// Turned off or past its last day, it and its files' addresses stop at once.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const maker = await user("Decklink maker");
const member = await user("Decklink member");
const outsider = await user("Decklink outsider");
const team = await api(maker, "POST", "/teams", { name: `Decklink team ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmdl${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const deck = await api(maker, "POST", "/decks", { name: `Talk ${stamp}`, teamId: team.id });
const link = `/decks/${deck.id}/link`;
const visit = async (path) => {
  const response = await fetch(path.startsWith("http") ? path : `${API}${path}`);
  return { status: response.status, headers: response.headers, text: await response.text() };
};

const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const addPicture = async (name) => {
  const form = new FormData();
  form.append("file", new Blob([dot], { type: "image/png" }), name);
  return (await fetch(`${API}/decks/${deck.id}/files?kind=picture`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form })).json();
};
const shown = await addPicture("shown-secret-name.png");
const kept = await addPicture("kept.png");
const words = (id, text, more = {}) => ({ id, kind: "text", x: 0, y: 0, w: 800, h: 200, paragraphs: [{ runs: [{ text }] }], ...more });
const picture = (id, file) => ({ id, kind: "picture", file: file.id, x: 0, y: 300, w: 400, h: 400 });
const document = (await api(maker, "GET", `/decks/${deck.id}`)).document;
await api(maker, "PATCH", `/decks/${deck.id}`, {
  document: {
    ...document,
    sections: [{ id: "dsec_one", name: "Welcome" }, { id: "dsec_two", name: "Private section" }],
    slides: [
      { id: "sld_one", section: "dsec_one", notes: "Private note", elements: [words("el_one", "Hello all", { goTo: "sld_extra" }), picture("el_pic", shown)] },
      { id: "sld_extra", hidden: true, elements: [words("el_extra", "Opened by a button")] },
      { id: "sld_kept", hidden: true, section: "dsec_two", elements: [words("el_kept", "Private slide"), picture("el_pic2", kept)] },
      { id: "sld_two", section: "dsec_one", elements: [words("el_two", "The end")] },
    ],
  },
});

// --- who makes it
let r = await call(maker, "GET", link);
check("none at first", r.status === 200 && r.body.link === null, JSON.stringify(r.body));
check("a member who only sees it can't make one", (await call(member, "PUT", link, {})).status === 403);
check("…nor read one", (await call(member, "GET", link)).status === 403);
check("someone else doesn't find it", (await call(outsider, "PUT", link, {})).status === 404);
check("signed out, neither", (await fetch(`${API}${link}`, { method: "PUT" })).status === 401);
r = await call(maker, "PUT", link, { expiresAt: "2020-01-01T00:00:00.000Z" });
check("a day that's past is refused", r.status === 400, JSON.stringify(r.body));
r = await call(maker, "PUT", link, {});
const { token } = r.body.link ?? {};
check("its admin makes one, until it's turned off", r.status === 200 && /^[\w-]{32}$/.test(token) && r.body.link.expiresAt === null, JSON.stringify(r.body));
check("the list says it has one", (await api(maker, "GET", "/decks")).find((one) => one.id === deck.id)?.hasLink === true);

// --- what it opens
const open = `/public/decks/${token}`;
r = await visit(open);
const seen = JSON.parse(r.text);
check("anyone opens it, without an account", r.status === 200 && seen.name === `Talk ${stamp}`, r.text.slice(0, 200));
check("…the answer kept nowhere", r.headers.get("cache-control") === "no-store", String(r.headers.get("cache-control")));
check("its slides, and the hidden one a button opens", JSON.stringify(seen.document.slides.map((one) => one.id)) === JSON.stringify(["sld_one", "sld_extra", "sld_two"]), JSON.stringify(seen.document.slides.map((one) => one.id)));
check("no notes, private slides or sections, file names or owner", !/Private|secret-name/.test(r.text) && ![team.id, maker.id, team.name, deck.id].some((one) => r.text.includes(one)), r.text.slice(0, 400));
check("only the files it shows", seen.files.length === 1 && seen.files[0].id === shown.id, JSON.stringify(seen.files));
const file = seen.files[0].url;
r = await visit(file);
check("…which open, as a picture", r.status === 200 && r.headers.get("content-type") === "image/png" && !r.headers.get("content-disposition").includes("secret"), `${r.status} ${r.headers.get("content-disposition")}`);
const elsewhere = await api(maker, "POST", "/decks", { name: "Another" });
const others = (await api(maker, "PUT", `/decks/${elsewhere.id}/link`, {})).link.token;
check("another presentation's link doesn't open them", (await visit(file.replace(token, others))).status === 404);
await api(maker, "PATCH", `/decks/${deck.id}`, { name: `Renamed ${stamp}` });
check("it shows the presentation as it is now", JSON.parse((await visit(open)).text).name === `Renamed ${stamp}`);

// --- until when
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
r = await call(maker, "PUT", link, { expiresAt: tomorrow });
check("another last day keeps its address", r.body.link?.token === token && r.body.link.expiresAt === tomorrow, JSON.stringify(r.body));
check("…and it works until then", (await visit(open)).status === 200);
sql(`update "DeckLink" set "expiresAt" = now() at time zone 'utc' - interval '1 minute' where "deckId" = '${deck.id}'`);
check("past it, it opens nothing", (await visit(open)).status === 404);
check("…its files neither", (await visit(file)).status === 404);
check("…and the list no longer says it has one", (await api(maker, "GET", "/decks")).find((one) => one.id === deck.id)?.hasLink === false);
await api(maker, "PUT", link, {});
check("given another day, it opens again", (await visit(open)).status === 200);

// --- turned off
check("a member can't turn it off", (await call(member, "DELETE", link)).status === 403);
check("its admin does", (await call(maker, "DELETE", link)).status === 204);
check("it opens nothing at once", (await visit(open)).status === 404);
check("…its files neither", (await visit(file)).status === 404);
const again = (await api(maker, "PUT", link, {})).link.token;
check("on again, it has another address, and the old one stays off", again !== token && (await visit(open)).status === 404 && (await visit(`/public/decks/${again}`)).status === 200);
await api(maker, "DELETE", `/decks/${deck.id}`);
check("the presentation deleted, so is its link", (await visit(`/public/decks/${again}`)).status === 404);

finish();
