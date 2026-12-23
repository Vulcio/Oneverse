// A speaker without an account sends files for their date through a link
// (issue #526): one per place on the line-up, sent by the team's admins. The
// link opens their date and their own files, nothing else; it ends when a
// newer one is sent, the place is gone or the date is cancelled or over, and follows a date
// that moves. The files are seen by whoever sees the date, count toward the
// team's storage, and leave storage once deleted.
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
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
const send = async (token, name, content, type = "application/octet-stream") => {
  const form = new FormData();
  form.set("file", new Blob([content], { type }), name);
  const res = await fetch(`${API}/public/speaker/${token}/files`, { method: "POST", body: form });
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
check("a page or a sound isn't taken", (await send(first, "page.html", "<script>1</script>")).body?.code === "FILE_TYPE" && (await send(first, "song.mp3", "ID3")).body?.code === "FILE_TYPE");
r = await send(first, "notes.txt", `<script>alert(1)</script> ${stamp}`, "text/html");
check("a file's type is its name's, not what the browser says", r.status === 201 && sql(`select "mimeType" from "TeamEventFile" where filename='notes.txt' and "eventId"='${event.id}'`) === "text/plain", JSON.stringify(r.body));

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
