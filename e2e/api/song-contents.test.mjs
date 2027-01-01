// What each song has (issue #1102): words and chords in its chart, a PDF or sheet music in its files, a video in its links - of what the viewer sees - and the library narrowed by it.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const owner = await user("Contents owner");
const mate = await user("Contents mate");
const team = await api(owner, "POST", "/teams", { name: `Contents ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('contents-${stamp}', '${team.id}', '${mate.id}', 'MEMBER', now())`);

const song = (title, content) => api(owner, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], teamId: team.id, ...(content && { content }) });
const attach = async (songId, type, name, bytes, visibility) => {
  const form = new FormData();
  form.append("type", type);
  form.append("visibility", visibility);
  form.append("file", new Blob([bytes], { type: type === "PDF" ? "application/pdf" : "application/xml" }), name);
  const response = await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${owner.bearer}` }, body: form });
  if (!response.ok) throw new Error(`attach ${name}: ${response.status} ${await response.text()}`);
};
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
const SHEET = '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1"><note><rest/><duration>4</duration></note></measure></part></score-partwise>';

const full = await song("Full", "[G]Happy [D]day\n");
await attach(full.id, "PDF", "full.pdf", PDF, "SONG");
await attach(full.id, "MUSICXML", "full.musicxml", SHEET, "SONG");
await call(owner, "POST", `/song-versions/${full.id}/references`, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "Live", visibility: "SONG" });
const words = await song("Words", "Only words here\n");
await attach(words.id, "PDF", "mine.pdf", PDF, "PRIVATE");
await call(owner, "POST", `/song-versions/${words.id}/references`, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "Mine", visibility: "PRIVATE" });
const empty = await song("Empty");

const list = async (who, filter = "") => (await call(who, "GET", `/song-versions?q=${stamp}${filter}`)).body.items;
const has = async (who, id) => {
  const contents = (await list(who)).find((one) => one.id === id)?.contents;
  return contents && Object.keys(contents).filter((key) => contents[key]).join();
};
check("a song with everything", (await has(owner, full.id)) === "lyrics,chords,pdf,sheet,video", await has(owner, full.id));
check("its teammate sees the same", (await has(mate, full.id)) === "lyrics,chords,pdf,sheet,video", await has(mate, full.id));
check("words alone, with a PDF and a video of one's own", (await has(owner, words.id)) === "lyrics,pdf,video", await has(owner, words.id));
check("someone else's private PDF and video don't show", (await has(mate, words.id)) === "lyrics", await has(mate, words.id));
check("a song with nothing", (await has(owner, empty.id)) === "", String(await has(owner, empty.id)));

const found = async (who, filter) => (await list(who, `&contents=${filter}`)).map((one) => one.title.split(" ")[0]).sort().join();
for (const [who, name, expected] of [
  [owner, "owner", { chords: "Full", lyricsOnly: "Words", pdf: "Full,Words", sheet: "Full", video: "Full,Words", noChart: "Empty" }],
  [mate, "teammate", { chords: "Full", lyricsOnly: "Words", pdf: "Full", sheet: "Full", video: "Full", noChart: "Empty" }],
]) {
  for (const [filter, titles] of Object.entries(expected)) check(`${name}: filter ${filter}`, (await found(who, filter)) === titles, await found(who, filter));
}
check("an unknown filter is refused", (await call(owner, "GET", "/song-versions?contents=nope")).status === 400);

await api(owner, "PATCH", `/song-versions/${words.id}`, { content: "[C]Now with chords\n" });
check("chords added: it says so at once", (await has(owner, words.id)) === "lyrics,chords,pdf,video" && (await found(owner, "lyricsOnly")) === "", await has(owner, words.id));

const home = (await call(owner, "GET", "/library/home")).body;
check("on the Library's home too", home.newest.find((one) => one.id === full.id)?.contents?.sheet === true);
const smart = await call(owner, "POST", "/smart-lists", { name: "To finish", filters: { contents: "noChart" } });
check("kept in a smart list", smart.status === 201 && smart.body.filters.contents === "noChart", JSON.stringify(smart.body));
finish();
