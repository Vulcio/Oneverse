// The shir.fr plugin (issue #925), against a stand-in with made-up songs:
// off until an admin turns it on, its songs then in Find chords beside the
// Song provider plugin's, a chart taken with its details and shir.fr's
// name, saved as a song with its sections and key change; asked again only
// for what changed, and its songs kept when it stops answering.
import { api, call, check, finish, sql, user } from "../lib/harness.mjs";
import { startFakeShir } from "../lib/fake-shir.mjs";

const shir = await startFakeShir();
const admin = await user("Shir admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const someone = await user("Shir singer");
const plugins = async () => (await api(admin, "GET", "/admin/plugins")).plugins;
const search = (title) => call(someone, "GET", `/plugins/chords/search?${new URLSearchParams({ title })}`);

try {
  await api(admin, "DELETE", "/admin/plugins/shir-fr");
  await api(admin, "DELETE", "/admin/plugins/song-provider");
  // No music services: what shir.fr has is what's found.
  await api(admin, "PUT", "/admin/metadata", { providers: [] });

  let found = (await plugins()).find((one) => one.id === "shir-fr");
  check("built in, and off until turned on", found?.builtIn === true && found.enabled === false && found.provides.join() === "chords", JSON.stringify(found));
  check("off: Find chords doesn't look there", !(await api(someone, "GET", "/plugins/chords")).providers.includes("shir.fr"));
  check("off: nor are its songs read", (await call(someone, "GET", `/plugins/chords/shir-fr/songs/${encodeURIComponent("Chante la rivière")}`)).status === 404);
  check("only an admin tests it", (await call(someone, "POST", "/admin/plugins/shir-fr/test")).status === 403);

  await api(admin, "PUT", "/admin/plugins/shir-fr", { enabled: true });
  let r = await call(admin, "POST", "/admin/plugins/shir-fr/test");
  check("tested: how many songs, and when they last changed", r.status === 200 && r.body.ok && r.body.songs === 2 && r.body.updatedAt === "2020-09-12T06:52:06.000Z", JSON.stringify(r.body));
  r = await call(someone, "GET", "/plugins/chords");
  check("on: Find chords says it looks there", r.body.available && r.body.providers.includes("shir.fr"), JSON.stringify(r.body));

  r = await search("chante la riviere");
  const [first, second] = r.body.songs ?? [];
  check(
    "found without its accents, two songs of one title apart, each with its writers and songbook numbers",
    r.status === 200 && r.body.songs.length === 2 && [first, second].some((song) => song.artists.join() === "Jeanne Essai,Paul Exemple" && song.versions[0].name === "JEM9991 ASA999" && song.versions[0].key === "G"),
    JSON.stringify(r.body),
  );
  check("found by a line of its lyrics", (await search("marche encore marche encore")).body.songs?.length === 1);
  check("nothing for what it doesn't have", (await search("Nomatch zzz")).body.songs?.length === 0);

  const id = "Chante la rivière — Jeanne Essai – Paul Exemple";
  r = await call(someone, "GET", `/plugins/chords/shir-fr/songs/${encodeURIComponent(id)}?version=chart`);
  const chart = r.body;
  check(
    "its chart, with its details, shir.fr's name in its copyright and what its use needs",
    r.status === 200 && chart.providerName === "shir.fr" && chart.writers.join() === "Jeanne Essai,Paul Exemple" && chart.artists.length === 0 && chart.key === "G" && chart.copyright === "1999 Example Music / LTC (River Song) · shir.fr" && /LTC, SACEM/.test(chart.rights) && chart.url.startsWith("http://shir.fr/wiki/"),
    JSON.stringify(chart),
  );
  check("a song it doesn't have", (await call(someone, "GET", "/plugins/chords/shir-fr/songs/Rien")).status === 404);
  r = await call(someone, "POST", "/metadata/lookup", { sources: [{ provider: "song_providers", id: `shir-fr:${id}` }] });
  check("looked up again for Auto detect's review: its writers, no artist", r.status < 300 && r.body.composers?.join() === "Jeanne Essai,Paul Exemple" && r.body.artist === null, JSON.stringify(r.body));

  r = await call(someone, "POST", "/song-versions", { title: chart.title, language: "fr", content: chart.content, contentFormat: "CHORDPRO", copyright: chart.copyright });
  const song = r.body.id ? await api(someone, "GET", `/song-versions/${r.body.id}`) : null;
  const doc = song?.documentJson;
  check(
    "saved as a song: verse, chorus and bridge, the last chorus the same one a tone higher",
    doc?.sections.map((section) => section.type).join() === "verse,chorus,bridge" && doc.flow.length === 4 && doc.flow[3].sectionId === doc.sections[1].id && doc.flow[3].keyChange?.steps === 2,
    JSON.stringify(r.body.message ?? doc?.flow),
  );

  const asked = shir.requests.length;
  await search("rivière");
  check("its songs aren't asked for at every search", shir.requests.length === asked);
  await api(admin, "POST", "/admin/plugins/shir-fr/test");
  check("asked again: only for what changed", shir.requests.at(-1).ifNoneMatch === '"songs-1"');

  shir.down = true;
  r = await call(admin, "POST", "/admin/plugins/shir-fr/test");
  check("not answering: said to the admin", r.status === 200 && r.body.ok === false && /503/.test(r.body.message), JSON.stringify(r.body));
  check("and the songs already read still found", (await search("rivière")).body.songs?.length === 2);
} finally {
  await api(admin, "DELETE", "/admin/plugins/shir-fr");
  await api(admin, "DELETE", "/admin/metadata");
  await shir.close();
}
finish();
