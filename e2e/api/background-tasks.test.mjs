// What someone starts and the server carries on with (issue #1098): listed
// while it runs, told once when it's over, done or failed - said by one page
// in a toast, else pushed to their devices a little later, with links the
// Worker can make though it's deployed without the apps' addresses. A weekly
// backup says nothing.
import { API, ONEVERSE, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { startFakePush } from "../lib/fake-push.mjs";

const push = await startFakePush();
const admin = await user("Tasks admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const me = await user("Tasks me");
const other = await user("Tasks other");
const tasks = (who) => api(who, "GET", "/users/me/tasks");
const until = async (ready, seconds = 15) => {
  for (let i = 0; i < seconds * 4; i++) {
    const found = await ready();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
};
const over = (who, task) => until(async () => (await tasks(who)).over.find((item) => item.data.task === task));

try {
  await call(admin, "POST", "/admin/notifications/vapid-keys");
  const phone = push.device("tasks");
  await call(me, "POST", "/users/me/push-subscriptions", { endpoint: phone.endpoint, keys: phone.keys, label: "Phone" });

  // --- a bulk upload, sent in two parts
  const book = await api(me, "POST", "/songbooks", { name: `Tasks book ${stamp}`, kind: "NUMBERED", abbreviation: "TB" });
  for (const number of [1, 2, 3]) {
    const song = await api(me, "POST", "/song-versions", { title: `Task ${number} ${stamp}`, language: "en", artists: ["Band"] });
    await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: song.id, entryCode: String(number) });
  }
  const send = async (who, numbers, part = {}) => {
    const form = new FormData();
    form.append("type", "CHORDPRO");
    for (const [name, value] of Object.entries(part)) form.append(name, value);
    for (const number of numbers) form.append("files", new Blob([`{title: ${number}}\n[G]Line ${number}\n`], { type: "text/plain" }), `${number}.cho`);
    const res = await fetch(`${API}/songbooks/${book.id}/bulk-upload`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const first = await send(me, [1, 2], { more: "true" });
  check("a first part: an upload to go on with", first.status === 201 && first.body.queued === 2 && !!first.body.bulkUploadId, JSON.stringify(first));
  const going = await until(async () => (await tasks(me)).running.find((task) => task.kind === "BULK_UPLOAD" && task.done === 2));
  check("…its files in, still going: more are coming", going?.total === 2 && going.subject === book.name && going.url === `/songbooks/${book.id}`, JSON.stringify(going));
  check("…nobody told yet", (await tasks(me)).over.length === 0);
  check("…nor anyone else's business", (await tasks(other)).running.length === 0);
  const second = await send(me, [3], { bulkUploadId: first.body.bulkUploadId });
  check("the last part goes in the same upload", second.body.bulkUploadId === first.body.bulkUploadId, JSON.stringify(second));
  const imported = await over(me, "BULK_UPLOAD");
  check("over: told how many, and where", imported?.kind === "TASK_DONE" && imported.data.done === 3 && imported.data.failed === 0 && imported.data.subject === book.name && imported.url === `/songbooks/${book.id}`, JSON.stringify(imported));
  check("…and no longer going", !(await tasks(me)).running.some((task) => task.kind === "BULK_UPLOAD"));
  const late = await send(me, [1], { bulkUploadId: first.body.bulkUploadId });
  check("nothing goes in one that's over", late.status === 404, JSON.stringify(late.body));

  // --- said by one page
  check("someone else can't take it", (await api(other, "POST", "/users/me/tasks/toasted", { ids: [imported.id] })).ids.length === 0);
  const taken = await Promise.all([1, 2].map(() => api(me, "POST", "/users/me/tasks/toasted", { ids: [imported.id] })));
  check("two tabs at once: one says it", taken.flatMap((one) => one.ids).length === 1, JSON.stringify(taken));
  check("…it stays in the bell, unread", (await api(me, "GET", "/users/me/notifications")).items.some((item) => item.id === imported.id && !item.read));

  // --- a backup, nobody there to see it
  await api(me, "POST", "/archives", { scope: "user" });
  const backup = await over(me, "ARCHIVE_EXPORT");
  check("one's own backup leads to Oneverse's settings", backup?.url === `${ONEVERSE}/settings/backups`, JSON.stringify(backup));
  const broken = new FormData();
  broken.append("scope", "user");
  broken.append("file", new Blob(["not a zip"], { type: "application/zip" }), "broken.zip");
  await fetch(`${API}/archives/import`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: broken });
  const failed = await over(me, "ARCHIVE_IMPORT");
  check("one that fails says so, and why", failed?.kind === "TASK_FAILED" && failed.data.subject === "broken.zip" && !!failed.data.note, JSON.stringify(failed));
  const pushed = await until(() => push.for(phone).length >= 2 && push.for(phone), 40);
  const said = (pushed ?? []).map((one) => one.message);
  check("not said in time: pushed to their devices, each in its words", said.some((message) => message.title === "Backup ready to download" && message.url === `${ONEVERSE}/settings/backups`) && said.some((message) => message.title === "The backup couldn't be imported" && message.body.startsWith("broken.zip")), JSON.stringify(said));
  check("…the one a page said isn't", !said.some((message) => message.title === "Files imported"), JSON.stringify(said));
  check("not by email unless they say so", (await api(me, "GET", "/users/me/notifications/settings")).kinds.TASK_DONE.email === false);

  // --- an upload whose tab was closed
  const left = await send(me, [1], { more: "true" });
  const job = await until(async () => (await tasks(me)).running.find((task) => task.id === left.body.bulkUploadId && task.done === 1));
  check("left halfway: still waits for its next part", !!job);
} finally {
  await call(admin, "DELETE", "/admin/notifications");
  await push.close();
}
finish();
