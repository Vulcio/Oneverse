// Uploads and storage limits (issue #780): a file is refused before it's read when it's too big, when it can't
// go there or when there's no room; what's stored is what was sent, and no temporary file is left, even when an
// upload stops halfway. Quizzes', screen parts' and brands' files count: a team's in its pool, the rest for
// whoever added them.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const MB = 1024 * 1024;
const admin = await user("Upload admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const maker = await user("Upload maker");
const stranger = await user("Upload stranger");
const role = await api(admin, "POST", "/admin/roles", { name: `Room for 10 MB ${stamp}`, storageLimitMb: 10 });
const roleId = role.id ?? (await api(admin, "GET", "/admin/roles")).find((one) => one.name === `Room for 10 MB ${stamp}`).id;
sql(`delete from "RoleAssignment" where "userId"='${maker.id}'`);
await api(admin, "PUT", `/admin/users/${maker.id}/roles`, { roleIds: ["role_audio_uploads", roleId] });
const team = await api(maker, "POST", "/teams", { name: `Uploads ${stamp}` });
const org = `org${stamp}`;
sql(`insert into "Organization"(id,name,slug,"updatedAt") values('${org}','Uploads ${stamp}','uploads-${stamp}',now())`);
sql(`insert into "OrganizationMembership"(id,"organizationId","userId",role,"updatedAt") values('om${stamp}','${org}','${maker.id}','ADMIN',now())`);

const send = async (who, path, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: res.status, body: await res.json().catch(() => null) };
};
/** Only the start of an upload that says it brings `size` bytes: the answer, if one comes without the rest. */
const announce = (who, path, size) =>
  new Promise((resolve) => {
    const request = http.request(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}`, "Content-Type": "multipart/form-data; boundary=x", "Content-Length": size } });
    const over = (answer) => (resolve(answer), clearTimeout(late), request.destroy());
    const late = setTimeout(() => over("it waits for the whole file"), 4000);
    request.on("response", (response) => over(response.statusCode)).on("error", () => undefined);
    request.write('--x\r\nContent-Disposition: form-data; name="file"; filename="a.mp4"\r\nContent-Type: video/mp4\r\n\r\n');
    request.write(Buffer.alloc(100_000));
  });
const used = async () => (await api(maker, "GET", "/users/me/storage")).usedBytes;
const teamUsed = async () => (await api(admin, "GET", "/admin/teams")).find((one) => one.id === team.id).usedBytes;
const waiting = () => (existsSync(join(tmpdir(), "oneverse-uploads")) ? readdirSync(join(tmpdir(), "oneverse-uploads")).length : 0);

// --- a quiz's files count
const quiz = await api(maker, "POST", "/quizzes", { name: `Uploads ${stamp}` });
const files = `/quizzes/${quiz.id}/files?kind=video`;
const video = randomBytes(8 * MB);
let r = await send(maker, files, video, "video/mp4", "one.mp4");
check("a file within the limit, kept", r.status === 201 && r.body.sizeBytes === 8 * MB, JSON.stringify(r.body));
const back = Buffer.from(await (await fetch(r.body.url)).arrayBuffer());
check("…the same bytes, by their hash", back.equals(video) && sql(`select "storageKey" from "QuizFile" where id='${r.body.id}'`) === createHash("sha256").update(video).digest("hex"));
check("…counted", (await used()) === 8 * MB, String(await used()));
r = await send(maker, files, video, "video/mp4", "two.mp4");
check("the next one is over the limit: refused, saying so", r.status === 413 && r.body.code === "STORAGE_LIMIT_EXCEEDED", JSON.stringify(r.body));

// --- refused before it's read
check("no room: refused before the file is sent", (await announce(maker, files, 50 * MB)) === 413);
check("too big for its kind: the same", (await announce(admin, `/quizzes/${quiz.id}/files?kind=picture`, 50 * MB)) === 413);
check("somewhere it can't go: the same", [403, 404].includes(await announce(stranger, files, 5 * MB)));
const deck = await api(maker, "POST", "/decks", { name: `Uploads ${stamp}` });
check("a deck's import: the same", (await announce(maker, `/decks/${deck.id}/import`, 50 * MB)) === 413);

// --- a screen part's and a brand's files count
const part = await api(maker, "POST", "/screen-parts", { kind: "background", name: `Mine ${stamp}`, document: { background: { kind: "waves", colors: ["#1e1b4b", "#f97316"] } } });
r = await send(maker, `/screen-parts/${part.id}/assets?kind=media`, randomBytes(MB), "video/mp4", "loop.mp4");
check("one's own screen part's file counts for them", r.status === 201 && (await used()) === 9 * MB, `${r.status} ${await used()}`);
const orgBrand = await api(maker, "POST", "/brands", { name: `Org ${stamp}`, organizationId: org });
r = await send(maker, `/brands/${orgBrand.id}/assets?kind=background`, randomBytes(MB / 2), "video/mp4", "loop.mp4");
check("an organisation's brand's, for whoever added it", r.status === 201 && (await used()) === 9.5 * MB, `${r.status} ${await used()}`);
r = await send(maker, `/brands/${orgBrand.id}/assets?kind=background`, randomBytes(MB), "video/mp4", "more.mp4");
check("…and is refused over their limit", r.status === 413, String(r.status));

// --- a team's, in its pool
const before = await used();
const teamQuiz = await api(maker, "POST", "/quizzes", { name: `Team ${stamp}`, teamId: team.id });
const teamPart = await api(maker, "POST", "/screen-parts", { kind: "background", name: `Team ${stamp}`, teamId: team.id, document: { background: { kind: "waves", colors: ["#1e1b4b", "#f97316"] } } });
const answers = [
  await send(maker, `/quizzes/${teamQuiz.id}/files?kind=video`, randomBytes(2 * MB), "video/mp4", "team.mp4"),
  await send(maker, `/screen-parts/${teamPart.id}/assets?kind=media`, randomBytes(3 * MB), "video/mp4", "team.mp4"),
];
check("a team's quiz's and screen part's files count in its pool, not for who added them", answers.every((one) => one.status === 201) && (await teamUsed()) === 5 * MB && (await used()) === before, `${answers.map((one) => one.status)} ${await teamUsed()} ${await used()}`);
check("Admin > Users says the same as the person's own page", (await api(admin, "GET", "/admin/users")).find((one) => one.id === maker.id).usedBytes === before);

// --- removed: its room back, and its object gone
const first = (await api(maker, "GET", `/quizzes/${quiz.id}`)).files[0];
r = await call(maker, "DELETE", `/quizzes/${quiz.id}/files/${first.id}`);
check("a file removed gives its room back", r.status === 204 && (await used()) === before - 8 * MB, `${r.status} ${await used()}`);

// --- nothing left behind
await new Promise((resolve) => {
  const request = http.request(`${API}${files}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}`, "Content-Type": "multipart/form-data; boundary=x", "Content-Length": 5 * MB } });
  request.on("error", resolve);
  request.write('--x\r\nContent-Disposition: form-data; name="file"; filename="a.mp4"\r\nContent-Type: video/mp4\r\n\r\n');
  request.write(Buffer.alloc(MB));
  setTimeout(() => (check("an upload on its way is on disk", waiting() === 1, String(waiting())), request.destroy()), 500);
  request.on("close", resolve);
});
await new Promise((done) => setTimeout(done, 500));
check("no temporary file left, even from an upload that stopped halfway", waiting() === 0, String(waiting()));
finish();
