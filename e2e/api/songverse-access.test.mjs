// Who has Songverse (issue #622): everyone on a server without organisations;
// with them, a global admin, a member of a team that uses it, or someone who
// turned on a Songverse of their own. Without it, Songverse's writes are
// refused (SONGVERSE_OFF) but what every member gets still works - the
// organisation's songs to read, the running order's search; the apps list
// offers Songverse to turn on. A team says which apps it uses: Songverse and
// Plan. The migration turns it on for everyone with songs of their own or in
// no team.
import { strToU8, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { API, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Songverse access global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Songverse access planner");
const host = await user("Songverse access host", { songverse: false });
const musician = await user("Songverse access musician", { songverse: false });
const solo = await user("Songverse access solo");
const me = async (who) => (await call(who, "GET", "/users/me")).body.songverse;
const song = (who, title, extra = {}) => call(who, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], ...extra });

try {
  // --- a server without organisations: everyone
  await call(admin, "DELETE", "/admin/organizations/settings");
  let r = await me(host);
  check("without organisations, everyone has Songverse", r?.has === true && r.from === "everyone" && r.personal === false, JSON.stringify(r));
  check("…and makes songs", (await song(host, "Alone")).status === 201);

  await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
  const org = (await call(planner, "POST", "/organizations", { name: `Songverse access church ${stamp}` })).body;
  const base = `/organizations/${org.id}`;
  const hosts = (await call(planner, "POST", `${base}/groups`, { name: `Hosts ${stamp}`, adminUserId: planner.id })).body;
  const music = (await call(planner, "POST", `${base}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: planner.id })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsa${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsa${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(host, hosts.id, 1);
  // The hosts' admin: they edit its sets.
  sql(`update "TeamMembership" set role='ADMIN' where id='tmsa1${stamp}'`);
  join(musician, music.id, 2);
  sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsa3${stamp}', '${org.id}', '${admin.id}', 'MEMBER', now(), now()) on conflict do nothing`);

  // --- how one has it
  r = await me(host);
  check("a group that only plans: no Songverse", r?.has === false && r.from === null, JSON.stringify(r));
  r = await me(musician);
  check("a team that uses Songverse: theirs", r?.has === true && r.from === "team", JSON.stringify(r));
  r = await me(admin);
  check("a global admin: theirs", r?.has === true && r.from === "admin", JSON.stringify(r));
  r = await me(solo);
  check("one's own turned on: theirs", r?.has === true && r.from === "personal" && r.personal === true, JSON.stringify(r));

  // --- without it
  r = await song(host, "Not mine to make");
  check("no Songverse: making a song is refused", r.status === 403 && r.body.code === "SONGVERSE_OFF", JSON.stringify(r.body));
  r = await call(host, "POST", "/songbooks", { name: `Host book ${stamp}`, kind: "SIMPLE" });
  check("…and a songbook", r.status === 403 && r.body.code === "SONGVERSE_OFF", JSON.stringify(r.body));
  const manifest = { format: "oneverse-archive", version: 3, createdAt: new Date().toISOString(), scope: { kind: "USER", id: "someone", name: "Someone" } };
  /** An archive imported as the host's own, once it's done (or failed). */
  const importOf = async (parts) => {
    const archive = new FormData();
    archive.append("scope", "user");
    archive.append("file", new Blob([zipSync(Object.fromEntries(Object.entries({ "manifest.json": manifest, ...parts }).map(([name, value]) => [name, strToU8(JSON.stringify(value))])))], { type: "application/zip" }), "archive.zip");
    const sent = await (await fetch(`${API}/archives/import`, { method: "POST", headers: { Authorization: `Bearer ${host.bearer}` }, body: archive })).json();
    for (let i = 0; i < 80; i++) {
      const row = (await call(host, "GET", `/archives/${sent.id}`)).body;
      if (["DONE", "FAILED"].includes(row.status)) return row;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return sent;
  };
  let imported = await importOf({ "songbooks.json": [{ id: "book", name: "Smuggled", kind: "SIMPLE", entries: [] }] });
  check("…and importing an archive with songs or songbooks (issue #808)", imported.status === "FAILED" && imported.error.includes("Songverse") && !(await call(host, "GET", "/songbooks")).body.some?.((book) => book.name === "Smuggled"), JSON.stringify(imported));
  imported = await importOf({ "decks.json": [{ id: "deck", name: `Host deck ${stamp}`, document: { $schema: "deck-document/v1", revision: 0, slides: [] } }] });
  check("…one with only presentations comes in (issue #849)", imported.status === "DONE" && imported.summary.created.decks === 1, JSON.stringify(imported));
  const orgSong = (await song(planner, "Organisation hymn", { organizationId: org.id })).body;
  r = await call(host, "POST", `/song-versions/${orgSong.id}/arrangements`, { name: "Mine" });
  check("…and an arrangement", r.status === 403 && r.body.code === "SONGVERSE_OFF", JSON.stringify(r.body));
  r = await call(host, "GET", `/song-versions/${orgSong.id}`);
  check("…the organisation's song still reads", r.status === 200 && r.body.canEdit === false, String(r.status));
  const set = (await call(planner, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: hosts.id })).body;
  r = await call(host, "GET", `/song-versions?q=${encodeURIComponent(`Organisation hymn ${stamp}`)}&addableTo=${set.id}`);
  check("…and the running order's search finds it", r.status === 200 && r.body.items.some((one) => one.id === orgSong.id), JSON.stringify(r.body).slice(0, 200));
  r = await call(host, "GET", "/users/me/apps");
  const songverse = r.body.find((link) => link.app === "songverse");
  if (songverse) check("…the apps offer Songverse to turn on", songverse.turnOn === true, JSON.stringify(r.body));
  check("…a member's apps don't", !(await call(musician, "GET", "/users/me/apps")).body.some((link) => link.turnOn));

  // --- turning it on, and off
  r = await call(host, "PATCH", "/users/me", { personalSongverse: true });
  check("they turn on their own", r.status === 200 && r.body.songverse?.has === true && r.body.songverse.from === "personal", JSON.stringify(r.body.songverse));
  const own = await song(host, "Now mine");
  check("…and make songs", own.status === 201, JSON.stringify(own.body).slice(0, 200));
  r = await call(host, "PATCH", "/users/me", { personalSongverse: false });
  check("…and turn it off", r.body.songverse?.has === false, JSON.stringify(r.body.songverse));
  r = await call(host, "GET", `/song-versions/${own.body.id}`);
  check("…their songs stay, to read", r.status === 200, String(r.status));
  r = await call(musician, "PATCH", "/users/me", { personalSongverse: true });
  check("a member turns on their own too: it says so", r.body.songverse?.from === "team" && r.body.songverse.personal === true, JSON.stringify(r.body.songverse));

  // --- which apps a team uses
  r = await call(planner, "POST", `${base}/groups`, { name: `Cleaning ${stamp}`, usesPlan: false, adminUserId: planner.id });
  const cleaning = r.body;
  check("a group made without Plan", r.status === 201, JSON.stringify(r.body));
  let teams = (await call(planner, "GET", "/teams?all=true")).body;
  check("…says so", teams.find((one) => one.id === cleaning.id)?.usesPlan === false && teams.find((one) => one.id === hosts.id)?.usesPlan === true, JSON.stringify(teams.map((one) => [one.name, one.usesPlan])));
  r = await call(planner, "PATCH", `/teams/${cleaning.id}/group`, { usesPlan: true, usesSongverse: true });
  check("its admin turns Plan and Songverse on", r.status === 200 && r.body.usesPlan === true && r.body.usesSongverse === true, JSON.stringify(r.body));
  check("…the organisation's page says so", (await call(planner, "GET", base)).body.teams.find((one) => one.id === cleaning.id)?.usesPlan === true);

  // --- the migration: on for those with their own songs, or in no team
  const migration = readFileSync(new URL("../../packages/db/prisma/migrations/20270227000000_apps_per_team/migration.sql", import.meta.url), "utf8");
  const update = migration.slice(migration.indexOf("UPDATE")).replace(/\s+/g, " ").trim();
  const loner = await user("Songverse access loner", { songverse: false });
  sql(`update "User" set "personalSongverse" = false where id in ('${host.id}', '${musician.id}', '${loner.id}')`);
  sql(update);
  const on = (who) => sql(`select "personalSongverse" from "User" where id='${who.id}'`) === "t";
  check("the migration: on for someone with songs of their own", on(host));
  check("…and for someone in no team", on(loner));
  check("…off for a team's member without songs of their own", !on(musician));
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();
