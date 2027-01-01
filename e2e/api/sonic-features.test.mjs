// What a Songverse Sonic server does, feature by feature (issue #1091): splitting recordings into stems and making
// sheet music from PDFs each have a right of their own, neither giving the other, and are turned on and off on their own
// - on the instance's server, and on a team's, whose songs then use the next server for the rest. The server and its
// converter are played by lib/fake-demucs.mjs.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { FAKE_DEMUCS_KEY, FAKE_DEMUCS_URL, startFakeDemucs, toneWav } from "../lib/fake-demucs.mjs";

const instance = await startFakeDemucs();
const teams = await startFakeDemucs({ port: 3996, key: "team-features-key" });
instance.scores.version = 18;
teams.scores.version = 21;
const admin = await user("Features admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const leader = await user("Features leader");
const singer = await user("Features singer");

async function upload(who, songId, type, name, bytes) {
  const form = new FormData();
  form.append("type", type);
  form.append("file", new Blob([bytes]), name);
  const response = await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
  return response.json();
}
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const newSong = async (who, more = {}) => {
  const song = await api(who, "POST", "/song-versions", { title: `Features ${stamp} ${Math.random()}`, language: "en", artists: ["Band"], content: "[G]Hi\n", contentFormat: "CHORDPRO", ...more });
  return { id: song.id, recording: await upload(who, song.id, "AUDIO", "Mix.wav", toneWav(300, 1)), sheet: await upload(who, song.id, "PDF", "Song.pdf", pdf) };
};
/** What someone may do with a song: split it (and on whose server), and the version of the converter they may use. */
const may = async (who, song) => {
  const stems = (await call(who, "GET", `/song-versions/${song.id}/stem-separations`)).body;
  const sheets = (await call(who, "GET", `/song-versions/${song.id}/sheet-conversions`)).body;
  return `${stems.available ? (stems.server?.kind ?? "instance") : stems.refusal} / ${sheets.converterVersion}`;
};
const is = async (what, who, song, expected) => {
  const got = await may(who, song);
  check(what, got === expected, `${got}, not ${expected}`);
};
const convert = (who, song) => call(who, "POST", `/song-versions/${song.id}/attachments/${song.sheet.id}/sheet-conversion`);
const settings = (data) => api(admin, "PUT", "/admin/stem-separation", data);

try {
  await call(admin, "DELETE", "/admin/stem-separation");
  await settings({ apiUrl: FAKE_DEMUCS_URL, apiKey: FAKE_DEMUCS_KEY });
  const roles = await api(admin, "GET", "/admin/roles");
  const role = (builtIn) => roles.find((one) => one.builtIn === builtIn);
  const [stemRole, sheetRole, audio] = [role("STEM_SEPARATION"), role("SHEET_CONVERSION"), role("AUDIO_UPLOADS")];
  check("a built-in role for each, allowing only its own", stemRole.canSeparateStems && !stemRole.canConvertSheets && sheetRole?.canConvertSheets && !sheetRole.canSeparateStems, JSON.stringify({ stemRole, sheetRole }));
  const give = (...given) => api(admin, "PUT", `/admin/users/${singer.id}/roles`, { roleIds: [audio, ...given].map((one) => one.id) });

  // --- On the instance's server
  const song = await newSong(singer);
  const book = await api(singer, "POST", "/songbooks", { name: `Features ${stamp}`, kind: "NUMBERED", abbreviation: `F${stamp}`.slice(0, 8) });
  await api(singer, "POST", `/songbooks/${book.id}/entries`, { songVersionId: song.id, entryCode: "1" });
  await is("no role: neither, even on one's own song", singer, song, "not-granted / null");
  let r = await convert(singer, song);
  check("…so making sheet music is refused", r.status === 403, JSON.stringify(r.body));
  r = await call(singer, "GET", `/songbooks/${book.id}/sheet-conversions`);
  check("…nor is a whole songbook's offered", r.status === 200 && r.body.available === false, JSON.stringify(r.body));
  r = await call(singer, "POST", `/songbooks/${book.id}/sheet-conversions`, { which: "missing" });
  check("…or taken", r.status === 403, JSON.stringify(r.body));
  await give(stemRole);
  await is("the stems role doesn't give sheet music", singer, song, "instance / null");
  await give(sheetRole);
  await is("the sheet music role doesn't give stems", singer, song, "not-granted / 18");
  r = await call(singer, "POST", `/song-versions/${song.id}/attachments/${song.recording.id}/separate`, { parts: "4" });
  check("…so splitting is refused", r.status === 403, JSON.stringify(r.body));
  r = await call(singer, "GET", `/songbooks/${book.id}/sheet-conversions`);
  check("…and the songbook's PDFs are offered", r.body.available === true && r.body.missing === 1, JSON.stringify(r.body));
  await give(stemRole, sheetRole);

  // --- Each turned on and off in Admin
  let summary = await api(admin, "GET", "/admin/stem-separation");
  check("both on until an admin says otherwise", summary.stemsEnabled && summary.sheetsEnabled, JSON.stringify(summary));
  await settings({ stemsEnabled: false });
  await is("stems off: sheet music still made", singer, song, "not-configured / 18");
  r = await call(admin, "POST", `/song-versions/${(await newSong(admin)).id}/attachments/${song.recording.id}/separate`, { parts: "4" });
  check("…and off for admins too", r.status === 400, JSON.stringify(r.body));
  await settings({ stemsEnabled: true, sheetsEnabled: false });
  await is("sheet music off: stems still split", singer, song, "instance / null");
  r = await convert(singer, song);
  check("…and a conversion refused", r.status === 400, JSON.stringify(r.body));
  await settings({ sheetsEnabled: true });

  // --- On a team's own server
  await settings({ ownServers: true, ownServersPrivate: true });
  const team = (await call(leader, "POST", "/teams", { name: `Features team ${stamp}` })).body;
  const link = (await call(leader, "POST", `/teams/${team.id}/invite-links`, {})).body;
  await call(singer, "POST", `/teams/join/${link.token}`);
  const shared = await newSong(leader, { teamId: team.id });
  await api(leader, "PUT", `/teams/${team.id}/sonic-server`, { apiUrl: teams.url, apiKey: teams.key });
  await is("its admin has both there", leader, shared, "team / 21");
  await is("the server's roles don't count on it", singer, shared, "not-granted / null");
  const own = await api(leader, "POST", `/teams/${team.id}/roles`, { name: "Sheets", canConvertSheets: true });
  await call(leader, "PUT", `/teams/${team.id}/members/${singer.id}/roles`, { roleIds: [own.id] });
  await is("its own role gives the one it allows", singer, shared, "not-granted / 21");
  await api(leader, "PUT", `/teams/${team.id}/sonic-server`, { sheetsEnabled: false });
  summary = await api(leader, "GET", `/teams/${team.id}/sonic-server`);
  check("read back: stems only", summary.server.stemsEnabled && !summary.server.sheetsEnabled, JSON.stringify(summary));
  await is("not used for sheet music: those go to the instance's, with its roles", singer, shared, "not-granted / 18");
  await is("…which the team's admin has none of", leader, shared, "team / null");
  await api(leader, "PUT", `/teams/${team.id}/sonic-server`, { stemsEnabled: false, sheetsEnabled: true });
  await is("not used for stems: split on the instance's", singer, shared, "instance / 21");
} finally {
  await call(admin, "DELETE", "/admin/stem-separation");
  await Promise.all([instance.close(), teams.close()]);
}
finish();
