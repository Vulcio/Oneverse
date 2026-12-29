// Imports that can't be done, or stop halfway (issue #778): a PowerPoint that unpacks to far more than its size
// is refused with why; a deck whose import's job is gone says it failed, its import can be closed and another
// file imported; one still waiting for its job isn't given up on. An archive cut short doesn't hold up the next:
// an export taken up again is finished, an import says it stopped. A restore goes on top of what's saved now.
import { createRequire } from "node:module";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const { zipSync, strToU8 } = createRequire(new URL("../package.json", import.meta.url))("fflate");
const { Queue } = createRequire(new URL("../../apps/api/package.json", import.meta.url))("bullmq");
const redis = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
const archives = new Queue("archives", { connection: { host: redis.hostname, port: Number(redis.port || 6379) } });
const until = async (read, test) => {
  let last;
  for (let i = 0; i < 100; i++, await new Promise((done) => setTimeout(done, 250))) if (test((last = await read()))) return last;
  return last;
};
const maker = await user("Import maker");
const importFile = async (deckId, bytes, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }), name);
  const res = await fetch(`${API}/decks/${deckId}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  return { status: res.status, body: await res.json() };
};
const over = (deck) => ["done", "failed"].includes(deck.importing?.state);

// --- a PowerPoint that unpacks to far more than its size
const spaces = new Uint8Array(160 * 1024 * 1024).fill(32);
const bomb = zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "ppt/slides/slide1.xml": spaces }, { level: 1 });
const deck = await api(maker, "POST", "/decks", { name: `Imports ${stamp}` });
let r = await importFile(deck.id, bomb, "Bomb.pptx");
check("a small file, taken", r.status === 201 && bomb.length < 3 * 1024 * 1024, `${r.status} ${bomb.length}`);
let now = await until(() => api(maker, "GET", `/decks/${deck.id}`), over);
check("…refused once it unpacks to too much, with why", now.importing.state === "failed" && /too big once unpacked/.test(now.importing.error), JSON.stringify(now.importing));

// --- an import whose job is gone, as when its Worker stopped twice
const stuck = (age, state = "working") => {
  const fileId = `stuck${age}${stamp}`;
  sql(`insert into "DeckFile"(id,"deckId",kind,"storageKey","mimeType",filename,"sizeBytes","createdAt") values('${fileId}','${deck.id}','source','none${stamp}','application/pdf','Stuck.pdf',1,now()-interval '${age} seconds')`);
  sql(`update "Deck" set importing=jsonb_build_object('fileId','${fileId}','name','Stuck.pdf','state','${state}','done',3,'pages',9) where id='${deck.id}'`);
};
stuck(5, "waiting");
now = await api(maker, "GET", `/decks/${deck.id}`);
check("just asked for: still waiting", now.importing.state === "waiting", JSON.stringify(now.importing));
stuck(300);
now = await api(maker, "GET", `/decks/${deck.id}`);
check("its job gone: failed, and says so", now.importing.state === "failed" && /stopped before it finished/.test(now.importing.error), JSON.stringify(now.importing));
stuck(301);
r = await call(maker, "DELETE", `/decks/${deck.id}/import`);
check("it can be closed", r.status < 300 && (await api(maker, "GET", `/decks/${deck.id}`)).importing === null, String(r.status));
stuck(302);
r = await importFile(deck.id, bomb, "Again.pptx");
check("and another file imported", r.status === 201 && r.body.importing.name === "Again.pptx", JSON.stringify(r.body.importing ?? r.body));
await until(() => api(maker, "GET", `/decks/${deck.id}`), over);

// --- read again and again while it's done: never "done" with the deck as it was before its slides
const PptxGenJS = createRequire(new URL("../package.json", import.meta.url))("pptxgenjs");
const pptx = new PptxGenJS();
pptx.addSlide().addText("Quick", { x: 1, y: 1, w: 5, h: 1 });
const quick = await pptx.write({ outputType: "nodebuffer" });
let empty = 0;
for (let round = 0; round < 8; round++) {
  const one = await api(maker, "POST", "/decks", { name: `Quick ${round} ${stamp}` });
  await importFile(one.id, quick, "Quick.pptx");
  const readers = Array.from({ length: 6 }, async () => {
    for (let i = 0; i < 2000; i++) {
      const read = await api(maker, "GET", `/decks/${one.id}`);
      if (over(read)) return read.document.slides.length;
    }
    return 0;
  });
  empty += (await Promise.all(readers)).filter((slides) => slides !== 1).length;
}
check("a deck that says its import is done has its slides", empty === 0, `${empty} of 48 without`);

// --- a restore, on top of what's saved now
const slide = (name) => ({ id: `sld_${name}`, name, background: { color: "#000000" }, elements: [] });
const save = async (name) => {
  const { document } = await api(maker, "GET", `/decks/${deck.id}`);
  return call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...document, slides: [slide(name)] } });
};
await save("first");
// Long enough ago for the next one to be a step of its own.
sql(`update "DeckRevision" set "createdAt" = now() - interval '11 minutes' where "deckId" = '${deck.id}'`);
await save("second");
const revisions = await api(maker, "GET", `/decks/${deck.id}/history`);
const [restored] = await Promise.all([call(maker, "POST", `/decks/${deck.id}/history/${revisions[1].id}/restore`), save("third")]);
const names = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides.map((one) => one.name).join();
check("a restore beside a save: done, whichever came last", restored.status < 300 && restored.body.document.slides[0].name === "first" && ["first", "third"].includes(names), `${restored.status} ${names}`);

// --- archives cut short
const row = (id, kind) => sql(`insert into "ContentArchive"(id,kind,status,scope,"userId","requestedByUserId","createdAt","startedAt") values('${id}','${kind}','RUNNING','USER','${maker.id}','${maker.id}',now()-interval '10 minutes',now()-interval '10 minutes')`);
row(`gone${stamp}`, "EXPORT");
r = await call(maker, "POST", "/archives", { scope: "user" });
check("an export whose job is gone doesn't hold up a new one", r.status < 300 && r.body.id !== `gone${stamp}`, JSON.stringify(r.body));
check("…and says it stopped", (await api(maker, "GET", `/archives/${`gone${stamp}`}`)).status === "FAILED");
row(`again${stamp}`, "EXPORT");
row(`half${stamp}`, "IMPORT");
await archives.add("export", { archiveId: `again${stamp}` }, { jobId: `export-again${stamp}`, removeOnComplete: 100 });
await archives.add("import", { archiveId: `half${stamp}` }, { jobId: `import-half${stamp}`, removeOnComplete: 100 });
const ended = (id) => until(() => api(maker, "GET", `/archives/${id}`), (one) => one.status !== "RUNNING" && one.status !== "PENDING");
check("an export taken up again is made", (await ended(`again${stamp}`)).status === "DONE");
const half = await ended(`half${stamp}`);
check("an import taken up again says it stopped, rather than bring things in twice", half.status === "FAILED" && /stopped/.test(half.error), JSON.stringify(half));
await archives.close();
finish();
