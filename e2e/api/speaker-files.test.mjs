// A speaker without an account sends files for their date through a link
// (issue #526): one per place on the line-up, sent by the team's admins. The
// link opens their date and their own files, nothing else; it ends when a
// newer one is sent, the place is gone or the date is cancelled or over, and follows a date
// that moves. The files are seen by whoever sees the date, count toward the
// team's storage, and leave storage once deleted. The team's admins are told
// when they're sent (issue #828). A PDF, a PowerPoint or an HTML presentation
// becomes a deck of the team's as it arrives (issue #835), else when an admin
// asks (issue #829): its speaker looks at its slides as they came in, says
// they're right or sends a corrected file.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { PDFDocument } from "@pdfme/pdf-lib";
import { htmlDeck } from "../lib/html-deck.mjs";
import { noticesOdp } from "../lib/odp.mjs";
import { API, LOG, ONEVERSE, STORAGE_DIR, api, call, check, finish, logOffset, sql, stamp, user, waitForLog } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("Speaker admin");
const member = await user("Speaker member");
const outsider = await user("Speaker outsider");
const team = await api(admin, "POST", "/teams", { name: `Speaker church ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsf${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const date = plus(5);
const event = await api(admin, "POST", `/teams/${team.id}/events`, { title: `Conference ${stamp}`, date, startTime: "10:00", timeZone: "UTC", parts: [{ name: "Speaker", count: 2 }] });
const at = (day) => `/teams/${team.id}/events/${event.id}/dates/${day}`;
const email = `ana-${stamp}@example.org`;
const ana = await api(admin, "POST", `${at(date)}/lineup`, { guestName: "Ana", guestEmail: email, part: "name:speaker" });
const ben = await api(admin, "POST", `${at(date)}/lineup`, { guestName: "Ben", guestEmail: `ben-${stamp}@example.org`, part: "name:speaker" });
check("(two speakers on the line-up)", !!ana.id && !!ben.id, JSON.stringify([ana, ben]));

const open = async (token, method = "GET", path = "") => {
  const res = await fetch(`${API}/public/speaker/${token}${path}`, { method });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const send = async (token, name, content, type = "application/octet-stream", replaces) => {
  const form = new FormData();
  form.set("file", new Blob([content], { type }), name);
  const res = await fetch(`${API}/public/speaker/${token}/files${replaces ? `?replaces=${replaces}` : ""}`, { method: "POST", body: form });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const tokenOf = (url) => url.split("/speaker/")[1];
const stored = (content) => {
  const key = createHash("sha256").update(content).digest("hex");
  return existsSync(STORAGE_DIR) && readdirSync(STORAGE_DIR, { recursive: true }).some((file) => String(file).endsWith(key));
};

// --- the link
let r = await call(member, "POST", `${at(date)}/lineup/${ana.id}/speaker-link`);
check("a member doesn't send links", r.status === 403, String(r.status));
const offset = logOffset();
r = await call(admin, "POST", `${at(date)}/lineup/${ana.id}/speaker-link`);
check("the team's admin sends Ana a link, in Oneverse", r.status === 201 && r.body.url.startsWith(`${ONEVERSE}/speaker/`), JSON.stringify(r.body));
const first = tokenOf(r.body.url);
const mail = await waitForLog(offset, new RegExp(`To: ${email}[\\s\\S]*?/speaker/${first}`));
check("she's emailed it", !!mail, LOG);
check("only its hash is kept", sql(`select count(*) from "TeamEventUploadLink" where "tokenHash" = '${first}'`) === "0" && sql(`select count(*) from "TeamEventUploadLink" where "assignmentId" = '${ana.id}'`) === "1");
const placeFor = async (who) => (await api(who, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`))[0].lineup.find((one) => one.id === ana.id);
check("the admins see when it was sent, members don't", !!(await placeFor(admin)).speakerLinkSentAt && !(await placeFor(member)).speakerLinkSentAt && !JSON.stringify(await placeFor(member)).includes(email));

r = await open(first);
check("it opens her date, with nothing sent yet", r.status === 200 && r.body.name === "Ana" && r.body.title === `Conference ${stamp}` && r.body.team === team.name && r.body.files.length === 0, JSON.stringify(r.body));
check("and nothing about the others", !JSON.stringify(r.body).includes("Ben") && !JSON.stringify(r.body).includes("@"), JSON.stringify(r.body));
check("a made-up link: nothing", (await open("made-up")).status === 404);

// --- files
const pdf = `%PDF-1.4 talk ${stamp}`;
r = await send(first, "Talk.pdf", pdf);
check("she sends a PDF", r.status === 201 && r.body.files.length === 1 && r.body.files[0].filename === "Talk.pdf", JSON.stringify(r.body));
const talk = r.body.files[0];
check("a program or a sound isn't taken", (await send(first, "page.js", "alert(1)")).body?.code === "FILE_TYPE" && (await send(first, "song.mp3", "ID3")).body?.code === "FILE_TYPE");
r = await send(first, "notes.txt", `<script>alert(1)</script> ${stamp}`, "text/html");
check("a file's type is its name's, not what the browser says", r.status === 201 && sql(`select "mimeType" from "TeamEventFile" where filename='notes.txt' and "eventId"='${event.id}'`) === "text/plain", JSON.stringify(r.body));

// --- the admins are told
const told = async (who) => (await api(who, "GET", "/users/me/notifications?limit=100")).items.filter((one) => one.kind === "SPEAKER_FILES");
let news = await told(admin);
check("the admin is told once for the two files, with the date to open", news.length === 1 && news[0].data.by === "Ana" && news[0].data.event === `Conference ${stamp}` && news[0].url === `/events/${event.id}/${date}`, JSON.stringify(news));
check("…not the members", (await told(member)).length === 0);
sql(`update "Notification" set "readAt" = now() where "userId" = '${admin.id}'`);
await send(first, "extra.txt", `extra ${stamp}`);
news = await told(admin);
check("another once that's read: told again", news.length === 2, JSON.stringify(news));
await open(first, "DELETE", `/files/${(await open(first)).body.files.at(-1).id}`);

const bens = tokenOf((await api(admin, "POST", `${at(date)}/lineup/${ben.id}/speaker-link`)).url);
check("Ben's link doesn't show Ana's files, nor take them back", (await open(bens)).body.files.length === 0 && (await open(bens, "DELETE", `/files/${talk.id}`)).status === 404);

// --- who sees them
const of = `/event-files?eventId=${event.id}&date=${date}`;
r = await call(member, "GET", of);
check("the team's members see them, with who sent them", r.status === 200 && r.body.files.length === 2 && r.body.files[0].sentBy === "Ana" && r.body.files[0].canRemove === false, JSON.stringify(r.body));
const url = r.body.files[0].url;
const got = await fetch(url);
check("one opens at its address, sandboxed", got.status === 200 && (await got.text()) === pdf && got.headers.get("content-security-policy") === "sandbox", String(got.status));
check("not at one that's been changed", (await fetch(url.replace(/signature=.{4}/, "signature=AAAA"))).status === 404);
check("someone outside the team doesn't", (await call(outsider, "GET", of)).status === 404);
const setlistId = (await api(admin, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`))[0].setlistId;
r = await call(member, "GET", `/event-files?setlistId=${setlistId}`);
check("the date's set shows them too", r.status === 200 && r.body.files.length === 2, JSON.stringify(r.body));
check("and not to someone outside", (await call(outsider, "GET", `/event-files?setlistId=${setlistId}`)).status === 404);
check("a date without its event: refused", (await call(member, "GET", `/event-files?date=${date}`)).status === 400);
check("a member doesn't remove one", (await call(member, "DELETE", `/event-files/${talk.id}`)).status === 403);

const bytes = Number(sql(`select sum("sizeBytes") from "TeamEventFile" where "eventId"='${event.id}'`));
check("(their size is known)", bytes === pdf.length + `<script>alert(1)</script> ${stamp}`.length, String(bytes));

// --- a newer link, a moved date, a place gone
const second = tokenOf((await api(admin, "POST", `${at(date)}/lineup/${ana.id}/speaker-link`)).url);
check("sent again: the first link stops, the new one has her files", (await open(first)).status === 404 && (await open(second)).body.files.length === 2);
const moved = plus(6);
r = await call(admin, "POST", `${at(date)}/move`, { to: moved });
check("(the date moves)", r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
r = await open(second);
check("the link and the files follow it", r.body?.startsAt?.slice(0, 10) === moved && r.body.files.length === 2 && (await api(member, "GET", `/event-files?eventId=${event.id}&date=${moved}`)).files.length === 2, JSON.stringify(r.body));
r = await open(second, "DELETE", `/files/${talk.id}`);
check("she takes one back: gone from storage", r.status === 200 && r.body.files.length === 1 && !stored(pdf), JSON.stringify(r.body));
await api(admin, "PATCH", at(moved), { cancelled: true });
check("the date cancelled: her link stops", (await open(second)).status === 404);
await api(admin, "PATCH", at(moved), { cancelled: false });
check("back on: it works again", (await open(second)).status === 200);
sql(`update "TeamEventAssignment" set date = '${plus(-7)}' where id = '${ana.id}'`);
check("the date over: it stops", (await open(second)).status === 404 && (await send(second, "late.txt", "late")).status === 404);
sql(`update "TeamEventAssignment" set date = '${moved}' where id = '${ana.id}'`);
await call(admin, "DELETE", `${at(moved)}/lineup/${ana.id}`);
check("taken off the line-up: her link ends, what she sent stays", (await open(second)).status === 404 && (await api(member, "GET", `/event-files?eventId=${event.id}&date=${moved}`)).files.length === 1);

// --- a deck from a file, made as it arrives (issue #835)
const paper = await PDFDocument.create();
for (const width of [800, 800]) paper.addPage([width, 450]);
const pdfBytes = await paper.save();
const sent = async (who, name) => (await api(who, "GET", `/event-files?eventId=${event.id}&date=${moved}`)).files.find((one) => one.filename === name);
const theirs = async (token, name) => (await open(token)).body.files.find((one) => one.filename === name);
const until = async (token, name, slides) => {
  let file;
  for (let tries = 0; tries < 60 && file?.slides !== slides; tries++) {
    if (tries) await new Promise((resolve) => setTimeout(resolve, 500));
    file = await theirs(token, name);
  }
  return file;
};
const decks = () => Number(sql(`select count(*) from "Deck" where "ownerTeamId" = '${team.id}'`));
const before = decks();
r = await send(bens, "Grace and peace.pdf", pdfBytes);
check("a PDF is being made into slides as soon as it's sent, a text isn't", ["making", "ready"].includes(r.body.files[0].slides) && r.body.files[0].checkedAt === null && !(await theirs(bens, "notes.txt"))?.slides, JSON.stringify(r.body));
const grace = await until(bens, "Grace and peace.pdf", "ready");
const slidesOf = (token, id) => open(token, "GET", `/files/${id}/slides`);
let look = await slidesOf(bens, grace.id);
check("ready: its speaker sees its pages, their pictures open", look.status === 200 && look.body.document.slides.length === 2 && look.body.files.length === 2 && (await fetch(look.body.files[0].url)).status === 200 && look.body.fonts.length === 0, JSON.stringify(look.body).slice(0, 400));
check("nothing else of the deck: not the file it came from, nor who made it", !look.body.files.some((one) => one.kind === "source") && !JSON.stringify(look.body).includes("deckId") && !JSON.stringify(look.body).includes("Speaker admin"));
const graceFile = await sent(member, "Grace and peace.pdf");
const deckId = graceFile.deckId;
const deck = await api(admin, "GET", `/decks/${deckId}`);
check("the team's deck, named after the file, for members to open too", deck.name === "Grace and peace" && deck.document.slides.length === 2 && graceFile.checkedAt === null && !graceFile.canMakeDeck, JSON.stringify(graceFile));
r = await call(admin, "POST", `/event-files/${graceFile.id}/deck`);
check("asked for again: the same deck", r.body.deckId === deckId && decks() === before + 1, JSON.stringify(r.body));

r = await open(bens, "POST", `/files/${grace.id}/checked`);
check("it looks right, its speaker says: the team sees it", r.status === 200 && !!r.body.files.find((one) => one.id === grace.id).checkedAt && !!(await sent(member, "Grace and peace.pdf")).checkedAt, JSON.stringify(r.body));
const edited = structuredClone(deck.document);
edited.slides[0].notes = "Only for the team";
await api(admin, "PATCH", `/decks/${deckId}`, { document: edited });
look = await slidesOf(bens, grace.id);
check("what the team changes since isn't shown to the speaker", look.status === 200 && look.body.document.slides.length === 2 && !JSON.stringify(look.body).includes("Only for the team"), JSON.stringify(look.body).slice(0, 300));
await open(bens, "DELETE", `/files/${grace.id}`);
check("taken back: a deck the team worked on stays", (await call(member, "GET", `/decks/${deckId}`)).status === 200);

// Another place's link opens none of it.
const cleo = await api(admin, "POST", `${at(moved)}/lineup`, { guestName: "Cleo", guestEmail: `cleo-${stamp}@example.org`, part: "name:speaker" });
const cleos = tokenOf((await api(admin, "POST", `${at(moved)}/lineup/${cleo.id}/speaker-link`)).url);
await send(bens, "Hope.pdf", pdfBytes);
const hope = await until(bens, "Hope.pdf", "ready");
const hopeDeck = (await sent(admin, "Hope.pdf")).deckId;
check("another speaker's link shows none of its slides, nor checks or replaces it", (await slidesOf(cleos, hope.id)).status === 404 && (await open(cleos, "POST", `/files/${hope.id}/checked`)).status === 404 && (await send(cleos, "mine.txt", "x", "text/plain", hope.id)).status === 404 && (await theirs(bens, "Hope.pdf")).checkedAt === null && !(await theirs(cleos, "mine.txt")));

// --- corrected
r = await send(bens, "Hope 2.pdf", pdfBytes, "application/pdf", hope.id);
check("a corrected file takes its place, and its deck's", r.status === 201 && r.body.files.length === 1 && r.body.files[0].filename === "Hope 2.pdf" && (await call(admin, "GET", `/decks/${hopeDeck}`)).status === 404, JSON.stringify(r.body));
await until(bens, "Hope 2.pdf", "ready");
const hope2 = await sent(admin, "Hope 2.pdf");
const [{ setlistId: shown }] = await api(admin, "GET", `/teams/${team.id}/event-dates?from=${moved}&to=${moved}`);
await api(admin, "POST", `/setlists/${shown}/items`, { deckId: hope2.deckId });
await open(bens, "DELETE", `/files/${hope2.id}`);
check("taken back: a deck a set shows stays", (await call(admin, "GET", `/decks/${hope2.deckId}`)).status === 200);

// --- in the date's set (issue #886)
const setDecks = async () => (await api(admin, "GET", `/setlists/${shown}`)).items.flatMap((item) => (item.deck ? [item.deck.id] : []));
const ofSet = async (who, name) => (await api(who, "GET", `/event-files?setlistId=${shown}`)).files.find((one) => one.filename === name);
await send(bens, "Love.pdf", pdfBytes);
await until(bens, "Love.pdf", "ready");
const love = await ofSet(admin, "Love.pdf");
check("asked for the set: its presentation is ready to go in; for the date, not said", love.forSet === love.deckId && !(await sent(admin, "Love.pdf")).forSet && !(await setDecks()).includes(love.deckId), JSON.stringify(love));
await api(admin, "POST", `/setlists/${shown}/items`, { deckId: love.forSet });
const inSet = (await api(admin, "GET", `/setlists/${shown}`)).items.find((item) => item.deck?.id === love.deckId);
await api(admin, "PATCH", `/setlists/${shown}/items/${inSet.id}`, { notes: "After the song" });
await send(bens, "Love torn.pdf", `%PDF-1.4 torn love ${stamp}`, "application/pdf", love.id);
const lost = await until(bens, "Love torn.pdf", "failed");
check("corrected by one that can't be read: the first one stays in the set", (await setDecks()).includes(love.deckId) && !(await ofSet(admin, "Love torn.pdf")).forSet, JSON.stringify(lost));
await send(bens, "Love 2.pdf", pdfBytes, "application/pdf", lost.id);
const love2 = await until(bens, "Love 2.pdf", "ready");
const second2 = (await sent(admin, "Love 2.pdf")).deckId;
const now = (await api(admin, "GET", `/setlists/${shown}`)).items.find((item) => item.id === inSet.id);
check("then by a good one: in the first one's place, with its note, and the first one gone", now.deck?.id === second2 && now.notes === "After the song" && (await call(admin, "GET", `/decks/${love.deckId}`)).status === 404, JSON.stringify(now));
r = await send(bens, "Love.html", htmlDeck(API), "text/html", love2.id);
const third = (await sent(admin, "Love.html")).deckId;
check("by an HTML presentation: at once", r.status === 201 && (await setDecks()).includes(third) && (await call(admin, "GET", `/decks/${second2}`)).status === 404, JSON.stringify(r.body));
const worked = structuredClone((await api(admin, "GET", `/decks/${third}`)).document);
worked.slides[0].notes = "Ours now";
await api(admin, "PATCH", `/decks/${third}`, { document: worked });
await send(bens, "Love 4.pdf", pdfBytes, "application/pdf", r.body.files.find((one) => one.filename === "Love.html").id);
const love4 = await until(bens, "Love 4.pdf", "ready");
check("one the team worked on stays in the set", (await setDecks()).includes(third) && !(await setDecks()).includes((await sent(admin, "Love 4.pdf")).deckId));
const other = await api(outsider, "POST", "/setlists", { name: `Elsewhere ${stamp}` });
check("in another set, only by who can open it", (await call(outsider, "POST", `/setlists/${other.id}/items`, { deckId: (await sent(admin, "Love 4.pdf")).deckId })).status === 404);
await open(bens, "DELETE", `/files/${love4.id}`);

// --- an HTML presentation
r = await send(bens, "Guide.html", htmlDeck(API), "text/html");
const guide = r.body.files.at(-1);
look = await slidesOf(bens, guide.id);
check("an HTML presentation: ready at once, whole, what it takes from the internet counted", r.status === 201 && guide.slides === "ready" && look.body.document.slides.length === 1 && look.body.document.slides[0].elements[0].kind === "html" && look.body.leftOut.outside === 1 && look.body.files.length === 1, `${JSON.stringify(guide)} ${JSON.stringify(look.body).slice(0, 300)}`);
const guideFile = await fetch((await sent(admin, "Guide.html")).url);
check("the file itself is never served as a page", guideFile.status === 200 && !guideFile.headers.get("content-type").includes("html") && guideFile.headers.get("content-security-policy") === "sandbox", guideFile.headers.get("content-type"));
check("20 MB at most", (await send(bens, "Big.html", new Uint8Array(20 * 1024 * 1024 + 1))).status === 413);
await open(bens, "DELETE", `/files/${guide.id}`);

// --- an old PowerPoint (.ppt, issue #841)
const oldPpt = gunzipSync(readFileSync(new URL("../fixtures/decks/notices.ppt.gz", import.meta.url)));
r = await send(bens, "Old.ppt", oldPpt, "application/vnd.ms-powerpoint");
const oldFile = r.body.files.at(-1);
for (let tries = 0; tries < 60 && !((look = await slidesOf(bens, oldFile.id)).body?.document?.slides?.length === 2); tries++) await new Promise((resolve) => setTimeout(resolve, 500));
check("an old PowerPoint (.ppt) becomes a presentation too, its speaker sees its slides", r.status === 201 && look.body?.document?.slides?.length === 2 && !!(await sent(admin, "Old.ppt")).deckId, JSON.stringify(look.body).slice(0, 300));
await open(bens, "DELETE", `/files/${oldFile.id}`);

// --- an OpenDocument presentation (.odp, issue #837)
r = await send(bens, "Free.odp", noticesOdp(), "application/vnd.oasis.opendocument.presentation");
const freeFile = r.body.files.at(-1);
await until(bens, "Free.odp", "ready");
look = await slidesOf(bens, freeFile.id);
check("an OpenDocument presentation (.odp) too", r.status === 201 && look.body?.document?.slides?.length === 2 && !!(await sent(admin, "Free.odp")).deckId, JSON.stringify(look.body).slice(0, 300));
await open(bens, "DELETE", `/files/${freeFile.id}`);

// --- not made
const count = decks();
r = await send(bens, "Broken.pptx", "not a PowerPoint");
const broken = r.body.files.at(-1);
check("one that doesn't open: its speaker is told, the team has the file, no deck", r.status === 201 && broken.slides === "failed" && !(await sent(admin, "Broken.pptx")).deckId && decks() === count && (await slidesOf(bens, broken.id)).status === 404 && (await open(bens, "POST", `/files/${broken.id}/checked`)).status === 409, JSON.stringify(broken));
r = await call(admin, "POST", `/event-files/${broken.id}/deck`);
check("nor for an admin", r.status === 400 && decks() === count, JSON.stringify(r.body));
await open(bens, "DELETE", `/files/${broken.id}`);
await send(bens, "Torn.pdf", `%PDF-1.4 torn ${stamp}`);
const torn = await until(bens, "Torn.pdf", "failed");
check("one that opens but can't be read: told too", torn.slides === "failed", JSON.stringify(torn));
await open(bens, "DELETE", `/files/${torn.id}`);
check("taken back: its empty deck goes", decks() === count, `${decks()} ${count}`);

// --- made by an admin: the link from before, or the deck deleted
sql(`update "TeamEventUploadLink" set "sentById" = null where "assignmentId" = '${ben.id}'`);
r = await send(bens, "Joy.pdf", pdfBytes);
check("nobody to make it as: a file like the others", r.status === 201 && !r.body.files.at(-1).slides && !(await sent(admin, "Joy.pdf")).deckId, JSON.stringify(r.body));
const joy = await sent(admin, "Joy.pdf");
check("an admin can make a deck of it, a member can't", joy.canMakeDeck && !(await sent(member, "Joy.pdf")).canMakeDeck);
check("nor someone outside", (await call(member, "POST", `/event-files/${joy.id}/deck`)).status === 403 && (await call(outsider, "POST", `/event-files/${joy.id}/deck`)).status === 404);
const both = await Promise.all([call(admin, "POST", `/event-files/${joy.id}/deck`), call(admin, "POST", `/event-files/${joy.id}/deck`)]);
check("pressed twice: one deck", both.every((one) => one.status === 201 && one.body.deckId === both[0].body.deckId) && decks() === count + 1, JSON.stringify(both.map((one) => one.body)));
check("its speaker sees that one too", (await until(bens, "Joy.pdf", "ready")).slides === "ready");
await call(admin, "DELETE", `/decks/${both[0].body.deckId}`);
check("its deck deleted: another can be made, and there's nothing to look at", (await sent(admin, "Joy.pdf")).canMakeDeck && !(await theirs(bens, "Joy.pdf")).slides);
const again = (await api(admin, "POST", `/event-files/${joy.id}/deck`)).deckId;
await until(bens, "Joy.pdf", "ready");
await call(admin, "DELETE", `/event-files/${joy.id}`);
const source = sql(`select "storageKey" from "DeckFile" where "deckId" = '${again}' and kind = 'source'`);
check("an admin removes the file: the deck keeps its own", (await call(member, "GET", `/decks/${again}`)).status === 200 && readdirSync(STORAGE_DIR, { recursive: true }).some((file) => String(file).endsWith(source)));

// --- limits
sql(`insert into "TeamEventFile" (id, "eventId", date, "assignmentId", "sentBy", filename, "mimeType", "sizeBytes", "storageKey") select 'sf${stamp}' || n, '${event.id}', '${moved}', '${ben.id}', 'Ben', n || '.txt', 'text/plain', 1, 'none${stamp}' || n from generate_series(1, 20) n`);
r = await send(bens, "more.txt", "more");
check("20 files at most", r.status === 409 && r.body.code === "TOO_MANY_FILES", JSON.stringify(r.body));
sql(`delete from "TeamEventFile" where "assignmentId" = '${ben.id}'`);

const kept = `kept ${stamp}`;
await send(bens, "kept.txt", kept);
const [last] = (await api(admin, "GET", `/event-files?eventId=${event.id}&date=${moved}`)).files;
check("an admin removes one", last.canRemove && (await call(admin, "DELETE", `/event-files/${last.id}`)).status === 204);
check("(one is left in storage)", stored(kept));
await call(admin, "DELETE", `/teams/${team.id}/events/${event.id}`);
check("the event deleted: its files leave storage", !stored(kept) && sql(`select count(*) from "TeamEventFile" where "eventId"='${event.id}'`) === "0");

finish();
