// A presentation's history (issue #1049): who made each save, one person's
// changes as one step, one opened with what it changed, and brought back.
import { PDFDocument } from "@pdfme/pdf-lib";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { connect, registerApp } from "../lib/mcp-agent.mjs";

const ann = await user("Ann History");
const ben = await user("Ben History");
const outsider = await user("Outside History");
// Someone one can share with by name.
const team = await api(ann, "POST", "/teams", { name: `Keepers ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('dh${stamp}', '${team.id}', '${ben.id}', 'MEMBER', now())`);
const deck = await api(ann, "POST", "/decks", { name: `Kept ${stamp}` });
await api(ann, "PUT", `/decks/${deck.id}/shares/users/${ben.id}`, { canEdit: true });
const slide = (id, text) => ({ id: `sld_${id}`, elements: [{ id: `el_${id}`, kind: "text", x: 100, y: 100, w: 1600, h: 200, size: 90, paragraphs: [{ runs: [{ text }] }] }] });
const save = async (who, slides) => {
  const { document } = await api(who, "GET", `/decks/${deck.id}`);
  return api(who, "PATCH", `/decks/${deck.id}`, { document: { ...document, slides } });
};
const history = (who = ann) => api(who, "GET", `/decks/${deck.id}/history`);
/** Eleven minutes go by. */
const later = () => sql(`update "DeckRevision" set "createdAt" = "createdAt" - interval '11 minutes' where "deckId" = '${deck.id}'`);
const by = (saves) => saves.map((one) => `${one.savedBy?.id === ann.id ? "ann" : one.savedBy?.id === ben.id ? "ben" : "?"}${one.viaApp ? "+app" : ""}:${one.slides}`).join(" ");

// --- who made each, and steps
let saves = await history();
check("a new one is its only save, by whoever made it", saves.length === 1 && saves[0].current && saves[0].id === "now" && by(saves) === "ann:0", JSON.stringify(saves));
await save(ann, [slide("a", "Welcome")]);
await save(ann, [slide("a", "Welcome"), slide("b", "Notices")]);
await save(ann, [slide("a", "Welcome all"), slide("b", "Notices")]);
saves = await history();
check("one person's changes close together are one step", by(saves) === "ann:2 ann:0", by(saves));
await save(ben, [slide("a", "Welcome all"), slide("b", "Notices"), slide("c", "Ben's")]);
saves = await history();
check("someone else's are theirs, and hers stay hers", by(saves) === "ben:3 ann:2 ann:0", by(saves));
later();
await save(ben, [slide("b", "Notices"), slide("a", "Welcome all"), slide("c", "Ben's own")]);
saves = await history();
check("after a while, another step", by(saves) === "ben:3 ben:3 ann:2 ann:0", by(saves));
check("…in the order they were made", saves.every((one, at) => at === 0 || one.savedAt <= saves[at - 1].savedAt), JSON.stringify(saves.map((one) => one.savedAt)));

// --- one opened
const opened = await api(ben, "GET", `/decks/${deck.id}/history/${saves[2].id}`);
check("one opened has its slides as they were", opened.document.slides.map((one) => one.elements[0].paragraphs[0].runs[0].text).join() === "Welcome all,Notices" && Array.isArray(opened.files) && opened.savedBy.id === ann.id, JSON.stringify(opened).slice(0, 400));
check("…and what it changed", JSON.stringify(opened.changes) === JSON.stringify({ added: ["sld_a", "sld_b"], changed: [], removed: 0, moved: false, design: false }), JSON.stringify(opened.changes));
const now = await api(ann, "GET", `/decks/${deck.id}/history/now`);
check("the one now says what it changed from the last kept", JSON.stringify([now.current, now.changes]) === JSON.stringify([true, { added: [], changed: ["sld_c"], removed: 0, moved: true, design: false }]), JSON.stringify(now.changes));
check("the first has nothing before it", (await api(ann, "GET", `/decks/${deck.id}/history/${saves[3].id}`)).changes === null);
check("not for someone who can't see the presentation", (await call(outsider, "GET", `/decks/${deck.id}/history`)).status === 404 && (await call(outsider, "GET", `/decks/${deck.id}/history/now`)).status === 404);
const other = await api(outsider, "POST", "/decks", { name: `Other ${stamp}` });
check("…nor through a presentation of their own", (await call(outsider, "GET", `/decks/${other.id}/history/${saves[2].id}`)).status === 404);

// --- brought back
let r = await call(ann, "POST", `/decks/${deck.id}/history/${saves[2].id}/restore`);
check("an earlier save brought back", r.status === 201 && r.body.document.slides.length === 2, JSON.stringify(r.body).slice(0, 300));
saves = await history();
check("…is a save of its own, said to be one, and what it replaced is kept", by(saves) === "ann:2 ben:3 ben:3 ann:2 ann:0" && saves[0].savedAs === "restore" && saves[1].savedAs === null, JSON.stringify(saves.slice(0, 2)));
await save(ann, [slide("a", "After")]);
check("changes after it are a step of their own", by(await history()) === "ann:1 ann:2 ben:3 ben:3 ann:2 ann:0", by(await history()));

// --- a file's slides, and an AI app's
const pdf = await PDFDocument.create();
pdf.addPage([800, 450]);
const form = new FormData();
form.append("file", new Blob([await pdf.save()], { type: "application/pdf" }), "One.pdf");
await fetch(`${API}/decks/${deck.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${ann.bearer}` }, body: form });
for (let i = 0; i < 100 && (await api(ann, "GET", `/decks/${deck.id}`)).importing?.state !== "done"; i++) await new Promise((resolve) => setTimeout(resolve, 200));
saves = await history();
check("slides imported are a step, said to be", saves[0].savedAs === "import" && by(saves.slice(0, 2)) === "ann:2 ann:1", JSON.stringify(saves.slice(0, 2)));
const agent = await connect(await (await registerApp("History Agent")).signIn(ann, "openid profile offline_access oneverse:read oneverse:write"));
const revision = saves[0].revision;
await agent.call("add_slides", { deckId: deck.id, revision, slides: [{ texts: { title: "From the app" } }] });
await agent.call("add_slides", { deckId: deck.id, revision: revision + 1, slides: [{ texts: { title: "Another" } }] });
saves = await history();
check("what an AI app did is one step, via it, on top of what was there", by(saves.slice(0, 2)) === "ann+app:4 ann:2" && saves[0].viaApp === "History Agent", JSON.stringify(saves.slice(0, 3)));
await agent.client.close();
finish();
