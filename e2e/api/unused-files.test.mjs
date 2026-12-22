// Stored files go once nothing uses them, and only then (issue #794). Deleting a team, an organisation or a
// person deletes their brands' files, series' pictures and archives. A file stored while another with the same
// bytes is being deleted stays. And what was left behind all the same is found by the Worker when an admin asks
// (Admin > Storage > Unused files): a report first, nothing deleted until they say so, then only what it lists.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { API, STORAGE_DIR, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Unused files admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const lead = await user("Unused files lead");

const stored = (key) => existsSync(path.join(STORAGE_DIR, key));
const picture = () => sharp(randomBytes(40 * 40 * 3), { raw: { width: 40, height: 40, channels: 3 } }).png().toBuffer();
const send = async (method, address, bytes) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "image/png" }), "picture.png");
  const res = await fetch(`${API}${address}`, { method, headers: { Authorization: `Bearer ${lead.bearer}` }, body: form });
  return { status: res.status, body: await res.json().catch(() => undefined) };
};
const archiveOf = async (scope) => {
  const { id } = await api(lead, "POST", "/archives", scope);
  for (let i = 0; i < 60; i++) {
    const key = sql(`select "storageKey" from "ContentArchive" where id='${id}' and status='DONE'`);
    if (key) return key;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The archive wasn't made");
};
/** A brand with a background, a series with a picture, an archive: the keys they're stored under. */
const filesOf = async (kind, id) => {
  const owner = { [`${kind}Id`]: id };
  const brand = await api(lead, "POST", "/brands", { name: `Unused ${stamp}`, ...owner });
  await send("POST", `/brands/${brand.id}/assets?kind=background`, await picture());
  const series = await api(lead, "POST", `/${kind}s/${id}/series`, { name: `Unused ${stamp}` });
  await send("PUT", `/series/${series.id}/avatar`, await picture());
  return {
    brand: sql(`select "storageKey" from "BrandAsset" where "brandId"='${brand.id}'`),
    series: sql(`select "avatarStorageKey" from "EventSeries" where id='${series.id}'`),
    archive: await archiveOf({ scope: kind, id }),
  };
};

// --- what goes with a team, an organisation, a person
const org = await api(lead, "POST", "/organizations", { name: `Unused church ${stamp}` });
const team = await api(lead, "POST", "/teams", { name: `Unused band ${stamp}` });
const ofTeam = await filesOf("team", team.id);
const ofOrg = await filesOf("organization", org.id);
check("a brand's file, a series' picture and an archive are stored", [ofTeam, ofOrg].every((files) => Object.values(files).every((key) => key && stored(key))), JSON.stringify([ofTeam, ofOrg]));

let r = await call(lead, "DELETE", `/teams/${team.id}`);
check("a deleted team's files go with it", r.status < 300 && Object.values(ofTeam).every((key) => !stored(key)), `${r.status} left: ${Object.keys(ofTeam).filter((name) => stored(ofTeam[name]))}`);
check("…its organisation's stay", Object.values(ofOrg).every(stored));
r = await call(lead, "DELETE", `/organizations/${org.id}`);
if (r.status >= 300) r = await call(admin, "DELETE", `/admin/organizations/${org.id}`);
check("a deleted organisation's too", r.status < 300 && Object.values(ofOrg).every((key) => !stored(key)), `${r.status} left: ${Object.keys(ofOrg).filter((name) => stored(ofOrg[name]))}`);
const theirs = await archiveOf({ scope: "user" });
r = await call(admin, "POST", `/admin/users/${lead.id}/delete`, { contentAction: "delete" });
check("a deleted person's archive", r.status < 300 && !stored(theirs), String(r.status));

// --- stored again while it's being deleted
const uploader = await user("Unused files uploader");
lead.bearer = uploader.bearer;
const band = await api(uploader, "POST", "/teams", { name: `Same bytes ${stamp}` });
const brand = await api(uploader, "POST", "/brands", { name: `Same bytes ${stamp}`, teamId: band.id });
const add = (bytes) => send("POST", `/brands/${brand.id}/assets?kind=background`, bytes);
const idOf = (key) => sql(`select id from "BrandAsset" where "brandId"='${brand.id}' and "storageKey"='${key}'`);
let lost = 0;
let refused = 0;
for (let round = 0; round < 40; round++) {
  const bytes = await picture();
  const key = createHash("sha256").update(bytes).digest("hex");
  await add(bytes);
  const first = idOf(key);
  // The deletion a little later each round: somewhere on the way, it falls between the file's storing and its row.
  const [added, gone] = await Promise.all([add(bytes), new Promise((resolve) => setTimeout(resolve, round / 2)).then(() => call(uploader, "DELETE", `/brands/${brand.id}/assets/${first}`))]);
  if (gone.status >= 300 || added.status >= 300) refused++;
  if (idOf(key) && !stored(key)) lost++;
  for (const id of idOf(key).split("\n").filter(Boolean)) await call(uploader, "DELETE", `/brands/${brand.id}/assets/${id}`);
  if (round === 39) check("…and gone once the last one is", !stored(key));
}
check("a file sent while another with the same bytes is deleted is kept", lost === 0 && refused === 0, `${lost} of 40 lost, ${refused} refused`);

// --- the report
const leave = (bytes, days, name = createHash("sha256").update(bytes).digest("hex")) => {
  const file = path.join(STORAGE_DIR, name);
  writeFileSync(file, bytes);
  const when = new Date(Date.now() - days * 86_400_000);
  utimesSync(file, when, when);
  return name;
};
const report = async () => (await api(admin, "GET", "/admin/storage/unused-files"))?.report;
const settled = async (state) => {
  for (let i = 0; i < 60; i++) {
    const now = await report();
    if (now?.state === state) return now;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return report();
};
const old = leave(randomBytes(3_000_000), 30);
const later = leave(randomBytes(5_000), 20);
const recent = leave(randomBytes(4_000_000), 2);
const foreign = leave(randomBytes(6_000_000), 30, `someone-elses-${stamp}.bin`);
const usedBytes = await picture();
await add(usedBytes);
const used = leave(usedBytes, 30);

check("only a global admin asks", (await call(uploader, "GET", "/admin/storage/unused-files")).status === 403 && (await call(uploader, "POST", "/admin/storage/unused-files/look")).status === 403 && (await call(uploader, "POST", "/admin/storage/unused-files/delete", { reportId: "x" })).status === 403);
r = await call(admin, "POST", "/admin/storage/unused-files/look");
check("looked for by the Worker", r.status === 204, `${r.status} ${JSON.stringify(r.body)}`);
const found = await settled("ready");
const names = (found?.largest ?? []).map((file) => file.key);
check("the report: how many, their size, the largest first", found?.state === "ready" && found.files >= 2 && found.bytes >= 3_005_000 && found.checkedFiles > found.files && names.includes(old), JSON.stringify(found));
check("one stored this week isn't in it, nor one that's used, nor what isn't Oneverse's", names.length > 0 && !names.includes(recent) && !names.includes(used) && !names.includes(foreign), JSON.stringify(names));
check("nothing is deleted by looking", [old, later, recent, used, foreign].every(stored));

// --- the deletion
r = await call(admin, "POST", "/admin/storage/unused-files/delete", { reportId: "another" });
check("only the report that was read can be deleted", r.status === 409 && stored(old), `${r.status} ${JSON.stringify(r.body)}`);
// Used again since the report.
sql(`insert into "BrandAsset" select (jsonb_populate_record(b, jsonb_build_object('id', 'unused${stamp}', 'storageKey', '${later}'))).* from "BrandAsset" b where "brandId"='${brand.id}' limit 1`);
const afterwards = leave(randomBytes(7_000), 30);
r = await call(admin, "POST", "/admin/storage/unused-files/delete", { reportId: found?.id ?? "none" });
check("deleted when the admin says so", r.status === 204, `${r.status} ${JSON.stringify(r.body)}`);
const done = await settled("deleted");
check("what the report lists is gone", done?.state === "deleted" && !stored(old) && done.deletedFiles === found.files - 1, JSON.stringify(done));
check("one that's used since stays", stored(later));
check("…and everything it didn't list", [recent, used, foreign, afterwards].every(stored));
r = await call(admin, "POST", "/admin/storage/unused-files/delete", { reportId: found?.id ?? "none" });
check("a report is deleted once", r.status === 409, String(r.status));

finish();
