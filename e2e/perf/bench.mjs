// The API at library scale (issue #341): makes a catalogue of SONGS songs
// (50,000 by default) by copying a few hundred real ones in the database,
// a team with members, sets and a songbook, then times the pages people
// open most - how long, how many database queries and how much database
// time each takes. Run against a local stack with pg_stat_statements
// (shared_preload_libraries), not in CI: it fills the database.
//
//   node perf/bench.mjs              # seed if needed, then measure
//   SONGS=5000 node perf/bench.mjs   # a smaller library
//   BUDGET=1 node perf/bench.mjs     # fail when a page is over its budget
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { API, api, call, sql, user } from "../lib/harness.mjs";

const SONGS = Number(process.env.SONGS ?? 50_000);
const BASE = 300;
const RUNS = 15;
const DB = process.env.DATABASE_URL?.replace(/\?.*$/, "") ?? "postgresql://postgres:postgres@localhost:5432/songverse_e2e";
/** What a query answers. Not waited for with execSync: a long one would leave fetch with a connection the API has closed. */
const psql = (query) =>
  new Promise((resolve, reject) => {
    const child = spawn("psql", [DB, "-v", "ON_ERROR_STOP=1", "-qtA"], { stdio: ["pipe", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (part) => (out += part));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`psql ended with ${code}`))));
    child.stdin.end(query);
  });

// Chords for 1 to 6m in G, and 40 ways to order four of them: songs share progressions, as real ones do.
const CHORDS = ["G", "Am", "Bm", "C", "D", "Em"];
const progression = (n) => [n % 6, (n * 5 + 3) % 6, (n * 7 + (n >> 2)) % 6, (n * 11 + 4 + (n >> 3)) % 6].map((degree) => CHORDS[degree]);
const chart = (i) => {
  const [a, b, c, d] = progression(i % 40);
  const [e, f, g, h] = progression((i * 7) % 40);
  return `{start_of_verse: Verse 1}
[${a}]Amazing grace how [${b}]sweet the sound ${i}
That [${c}]saved a wretch like [${d}]me
{end_of_verse}
{start_of_chorus}
[${e}]My chains are [${f}]gone, I've been set [${g}]free ${i}
[${h}]My God, my [${e}]Saviour has [${f}]ransomed [${g}]me
{end_of_chorus}
{start_of_verse: Verse 2}
[${a}]'Twas grace that taught my [${b}]heart to fear
And [${c}]grace my fears re[${d}]lieved
{end_of_verse}
{chorus}
`;
};

// --- the library: BASE songs made through the API, half the team's, then copied as catalogue songs.
const owner = await user("Bench owner");
const members = [];
for (let i = 0; i < 4; i++) members.push(await user(`Bench member ${i}`));
const team = await api(owner, "POST", "/teams", { name: `Bench team ${Date.now()}` });
for (const member of members) sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tm${member.id}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const songs = [];
for (let i = 0; i < BASE; i++) {
  const song = await api(owner, "POST", "/song-versions", { title: `Bench song ${i} grace`, artists: [`Bench artist ${i % 40}`], key: "G", language: "en", content: chart(i), contentFormat: "CHORDPRO", ...(i % 2 ? { teamId: team.id } : {}) });
  songs.push(song.id);
}
const have = Number(await psql(`select count(*) from "SongVersion" where "ownerScope"='GLOBAL'`));
const copies = Math.ceil(Math.max(0, SONGS - have) / BASE);
if (copies > 0) {
  const columns = (table, skip) => psql(`select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_name='${table}' and column_name not in (${skip.map((name) => `'${name}'`).join(",")}) and is_generated='NEVER'`);
  const songColumns = await columns("SongVersion", ["id", "workId", "title", "ownerScope", "ownerUserId", "ownerTeamId", "publicationState", "language"]);
  const creditColumns = await columns("VersionContributor", ["id", "songVersionId", "source"]);
  const from = (prefix, list) => list.split(",").map((column) => `${prefix}.${column}`).join(",");
  const ids = songs.map((id) => `'${id}'`).join(",");
  // Titles, artists and languages as varied as a real catalogue's: about 5,000 artists, "grace" in one title in twelve.
  await psql(`BEGIN;
CREATE TEMP TABLE words AS SELECT array['Amazing','Holy','River','Mountain','Faithful','Mercy','Morning','Light','Shelter','Glory','Hosanna','Anchor','Cornerstone','Ocean','Kingdom','Promise','Wonder','Freedom','Redeemer','Gloire','Lumière','Saint','Esprit','Chant'] AS a, array['grace','of love','forever','tonight','over me','in the valley','rises','for you','at the cross','sans fin','du matin','we sing'] AS b;
CREATE TEMP TABLE copy AS SELECT s.id AS old, 'b' || n || '_' || s.id AS new, 'bw' || n || '_' || s.id AS work, n FROM "SongVersion" s, generate_series(1, ${copies}) n WHERE s.id IN (${ids});
INSERT INTO "Work" (id, "createdAt", "updatedAt") SELECT work, now(), now() FROM copy;
INSERT INTO "SongVersion" (id, "workId", title, "ownerScope", "publicationState", language, ${songColumns}) SELECT copy.new, copy.work, a[1 + abs(hashtext(copy.new)) % 24] || ' ' || b[1 + abs(hashtext(copy.work)) % 12] || ' ' || (abs(hashtext(copy.new || 'n')) % 400), 'GLOBAL', 'APPROVED', (array['en','en','en','fr','es'])[1 + abs(hashtext(copy.new || 'l')) % 5], ${from("s", songColumns)} FROM copy JOIN "SongVersion" s ON s.id = copy.old CROSS JOIN words;
INSERT INTO "VersionContributor" (id, "songVersionId", source, ${creditColumns}) SELECT 'bc' || copy.new || c.id, copy.new, 'Bench artist ' || (abs(hashtext(copy.new || 'a')) % 5000), ${from("c", creditColumns)} FROM copy JOIN "VersionContributor" c ON c."songVersionId" = copy.old;
INSERT INTO "SongVersionTag" (id, "songVersionId", "tagId") SELECT 'bt' || copy.new, copy.new, tag.ids[1 + abs(hashtext(copy.new || 't')) % cardinality(tag.ids)] FROM copy, (SELECT array_agg(id) AS ids FROM (SELECT id FROM "Tag" WHERE scope = 'GLOBAL' ORDER BY id LIMIT 40) t) tag WHERE cardinality(tag.ids) > 0;
COMMIT;`);
  // As autovacuum leaves a library that has been there a while: counted from the index alone.
  for (const table of ["SongVersion", "VersionContributor", "SongVersionTag"]) await psql(`VACUUM ANALYZE "${table}"`);
}
console.log(`${await psql(`select count(*) from "SongVersion"`)} songs`);

// --- sets and a songbook: 8 songs a set, as a team plans them.
const sets = [];
for (let i = 0; i < 6; i++) {
  const set = await api(owner, "POST", "/setlists", { name: `Bench set ${i}`, teamId: team.id });
  for (const id of songs.filter((_, n) => n % 2).slice(i * 8, i * 8 + 8)) await api(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: id });
  sets.push(set.id);
}
const book = await api(owner, "POST", "/songbooks", { name: "Bench book", kind: "SIMPLE", teamId: team.id });
for (const id of songs.filter((_, n) => n % 2).slice(0, 100)) await api(owner, "POST", `/songbooks/${book.id}/entries`, { songVersionId: id });

// What perf/pages.mjs opens in a browser (issue #343).
writeFileSync(new URL("./ids.json", import.meta.url), JSON.stringify({ owner, members, team, songs, sets, songbook: book.id }));

const member = members[0];
const set = sets[0];
const item = (await call(member, "GET", `/setlists/${set}`)).body.items[0].id;
const song = songs[1];
const tag = await psql(`select "tagId" from "SongVersionTag" group by 1 order by count(*) desc limit 1`);
// Each page, and the most it should take (ms, median) at 50,000 songs on a laptop: above it, something got slower.
const pages = [
  ["library list", "/song-versions?pageSize=50", 90],
  ["library list, page 40", "/song-versions?pageSize=50&page=40", 250],
  ["library sorted by title", "/song-versions?pageSize=50&sort=title", 90],
  ["library search", "/song-versions?q=grace&pageSize=50", 150],
  ["library search, one artist's name", "/song-versions?q=bench%20artist%204321&pageSize=50", 150],
  ["library search, a misspelt title", "/song-versions?q=amazng%20graice&pageSize=50", 300],
  ["library search, nothing found", "/song-versions?q=zzqxv&pageSize=50", 300],
  ["library by artist", "/song-versions?artist=Bench%20artist%20432&pageSize=50", 60],
  ["library by language, by title", "/song-versions?language=fr&sort=title&pageSize=50", 80],
  ["library by tag", `/song-versions?tagId=${tag}&pageSize=50`, 80],
  ["library, the last page", `/song-versions?pageSize=50&page=${Math.floor(SONGS / 50)}`, 300],
  ["library search in the words", "/song-versions?q=chains%20are&in=lyrics&pageSize=50", 350],
  ["library stats", "/song-versions/stats", 200],
  ["artists", "/song-versions/artists", 250],
  ["library home", "/library/home", 100],
  ["artist page", "/artists/detail?name=Bench%20artist%20432", 80],
  ["names while typing a credit", "/song-versions/credits?q=artist%2043", 150],
  ["same title, while adding a song", "/song-versions/matches?title=Amazing%20grace%2012", 100],
  ["chord progression", `/progressions/search?q=${encodeURIComponent("1 4 2m 4")}`, 300],
  ["songs to add to a set", `/setlists/${set}/song-candidates?q=grace`, 150, owner],
  ["song page", `/song-versions/${song}`, 40],
  ["songs with chords like a song's", `/progressions/songs/${song}`, 250],
  ["song's neighbours", `/song-versions/${song}/neighbors`, 200],
  ["sets", "/setlists", 40],
  ["set page", `/setlists/${set}`, 60],
  ["set's song", `/setlists/${set}/items/${item}/song`, 50],
  ["set kept offline", `/setlists/${set}/offline`, 150],
  ["songbook", `/songbooks/${book.id}`, 80],
];
const hasStats = await (async () => {
  try {
    await psql("select pg_stat_statements_reset()");
    return true;
  } catch {
    console.log("(no pg_stat_statements: queries not counted)");
    return false;
  }
})();
const rows = [];
/** Times `run` RUNS times, after once to warm up, and counts what it asks the database. */
async function measure(page, budget, run) {
  const status = await run(-1);
  if (hasStats) await psql("select pg_stat_statements_reset()");
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    await run(i);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const [queries, dbMs] = hasStats ? (await psql(`select coalesce(sum(calls), 0), coalesce(sum(total_exec_time), 0) from pg_stat_statements where query not like '%pg_stat_statements%'`)).split("|").map(Number) : [NaN, NaN];
  rows.push({ page, status, "p50 ms": Math.round(times[RUNS >> 1]), "p90 ms": Math.round(times[Math.floor(RUNS * 0.9)]), queries: +(queries / RUNS).toFixed(1), "db ms": +(dbMs / RUNS).toFixed(1), budget });
}
for (const [name, path, budget, who = member] of pages) await measure(name, budget, async () => (await call(who, "GET", path)).status);
// What people save: the owner's songs, which nobody else is reading here.
const made = [];
await measure("add a song", 150, async (i) => {
  const { status, body } = await call(owner, "POST", "/song-versions", { title: `Bench new ${i}`, artists: ["Bench artist 7"], key: "G", language: "en", content: chart(i), contentFormat: "CHORDPRO" });
  made.push(body.id);
  return status;
});
await measure("save a song", 100, async (i) => (await call(owner, "PATCH", `/song-versions/${made[0]}`, { title: `Bench saved ${i}` })).status);
await measure("delete a song", 100, async () => (await call(owner, "DELETE", `/song-versions/${made.pop()}`)).status);
console.table(rows);
const over = rows.filter((row) => row.status >= 300 || row["p50 ms"] > row.budget);
if (over.length) console.log(`Over budget: ${over.map((row) => row.page).join(", ")}`);
if (process.env.BUDGET && over.length) process.exit(1);
