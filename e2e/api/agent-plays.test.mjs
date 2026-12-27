// The songs teams sang (issue #1028, part of #464): each past event date's set goes in
// the play record once (the Worker's record-plays job), and past plays are imported
// through an AI app on the MCP - matched by id, CCLI or title, previewed with dryRun,
// one batch per call that can be taken back - by whoever runs the team. get_song and
// search_songs then say how often each of the person's teams sang a song.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { connect, registerApp } from "../lib/mcp-agent.mjs";

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const until = async (test, timeout = 20000) => {
  for (const start = Date.now(); Date.now() - start < timeout; await new Promise((resolve) => setTimeout(resolve, 300))) if (await test()) return true;
  return false;
};

const admin = await user("Plays Admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const lead = await user("Plays Lead");
const member = await user("Plays Member");
const team = await api(lead, "POST", "/teams", { name: `Plays band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmplays${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const song = (title, extra = {}) => api(lead, "POST", "/song-versions", { title, language: "en", artists: ["Plays Band"], teamId: team.id, content: `[Verse]\n[G]${title} words\n`, key: "G", ...extra });
const hymn = await song(`Plays Hymn ${stamp}`, { ccli: `77${stamp % 100000}` });
const anthem = await song(`Plays Anthem ${stamp}`);
const chorus = await song(`Plays Chorus ${stamp}`);

// --- A past date's set goes in the record
const type = await api(lead, "POST", `/teams/${team.id}/event-types`, { name: "Sunday service", parts: [] });
const event = await api(lead, "POST", `/teams/${team.id}/events`, { title: "Sunday", date: day(3), startTime: "10:00", timeZone: "UTC", typeId: type?.id });
const set = await api(lead, "POST", "/setlists", { name: "Past Sunday", teamId: team.id });
check("(the set gets two songs, the hymn up a tone)", (await call(lead, "POST", `/setlists/${set.id}/items`, { songVersionId: anthem.id })).status < 300 && (await call(lead, "POST", `/setlists/${set.id}/items`, { songVersionId: hymn.id, transposeSteps: 2 })).status < 300);
const past = day(-10);
sql(`insert into "TeamEventDate" (id, "eventId", date, "setlistId") values ('tedplays${stamp}', '${event.id}', '${past}', '${set.id}')`);
sql(`update "TeamEvent" set "typeId"='${type?.id}' where id='${event.id}'`);
const run = await call(admin, "POST", "/admin/jobs/run/record-plays");
check("record-plays runs now, for a global admin", run.status === 201 && run.body.queued === "record-plays", JSON.stringify(run.body));
check("…the past date's songs go in the record, in order, in the key played, with the event's type", await until(() => sql(`select count(*) from "SongPlay" where "eventDateId"='tedplays${stamp}'`) === "2"));
check("…the hymn second, in A", sql(`select position || ' ' || key || ' ' || "typeName" || ' ' || source from "SongPlay" where "eventDateId"='tedplays${stamp}' and "songVersionId"='${hymn.id}'`) === "2 A Sunday service SET");
check("…and the date marked, so a second run writes nothing more", sql(`select "playsRecordedAt" is not null from "TeamEventDate" where id='tedplays${stamp}'`) === "t");
await call(admin, "POST", "/admin/jobs/run/record-plays");
await new Promise((resolve) => setTimeout(resolve, 1500));
check("…as it doesn't", sql(`select count(*) from "SongPlay" where "eventDateId"='tedplays${stamp}'`) === "2");

// --- The agents
const app = await registerApp("Plays Agent");
const WRITE = "openid profile offline_access oneverse:read oneverse:write";
// Reading only first: once the person allowed more, a smaller ask isn't asked again.
const reader = await connect(await app.signIn(lead, "openid profile offline_access oneverse:read"));
const asLead = await connect(await app.signIn(lead, WRITE));
const asMember = await connect(await app.signIn(member, WRITE));
const readNames = (await reader.client.listTools()).tools.map((tool) => tool.name);
check("reading only: the imports listed, none recorded or taken back", readNames.includes("list_play_imports") && !readNames.includes("record_plays") && !readNames.includes("undo_play_import"), readNames.join(", "));
const names = (await asLead.client.listTools()).tools.map((tool) => tool.name);
check("allowed to write: record_plays and undo_play_import", names.includes("record_plays") && names.includes("undo_play_import"), names.join(", "));

const got = await asMember.call("get_song", { songId: hymn.id });
const mine = got.data?.playedByTeams?.find((one) => one.teamId === team.id);
check("get_song says how often each of the person's teams sang it", mine?.total === 1 && mine.last3Months === 1 && mine.lastPlayed === past, got.text.slice(-400));

// --- Importing past plays
const rows = [
  { date: day(-40), songId: chorus.id, eventType: "sunday SERVICE", key: "D" },
  { date: day(-40), ccli: `CCLI 77${stamp % 100000}` },
  { date: day(-70), title: `plays anthem ${stamp}!`, artist: "Plays Band" },
  { date: day(-70), title: "A Song Nobody Has Heard Of", eventType: "Youth night" },
  { date: day(2), songId: chorus.id },
  { date: past, songId: anthem.id },
];
const refused = await asMember.call("record_plays", { teamId: team.id, plays: rows, dryRun: true });
check("a member's agent can't record the team's plays", refused.isError && /admin/i.test(refused.text), refused.text);
const preview = await asLead.call("record_plays", { teamId: team.id, plays: rows, dryRun: true });
const outcomes = preview.data?.rows?.map((one) => one.outcome).join();
check("dryRun: matched by id, CCLI and title; unknown; a future date refused; one already recorded", !preview.isError && outcomes === "matched,matched,matched,unmatched,refused,alreadyRecorded" && preview.data.written === 0, preview.text.slice(0, 600));
check("…how each matched, the team's event type by its name", preview.data?.rows?.[1]?.song?.matchedBy === "ccli" && preview.data.rows[2].song?.matchedBy === "title" && preview.data.rows[0].eventType?.id === type?.id, JSON.stringify(preview.data?.rows?.slice(0, 3)));
check("…and nothing written", sql(`select count(*) from "SongPlay" where "teamId"='${team.id}'`) === "2");

const written = await asLead.call("record_plays", { teamId: team.id, plays: rows, note: "old-planner.xlsx" });
check("recorded: the matched rows and the unknown one by its title, as one batch", !written.isError && written.data?.written === 4 && written.data.importId, written.text.slice(0, 400));
check("…marked with the app, the person and the note", sql(`select "viaApp" || ' ' || note || ' ' || ("createdByUserId"='${lead.id}') from "SongPlayImport" where id='${written.data?.importId}'`) === "Plays Agent old-planner.xlsx true");
check("…the unknown song kept by title, its type as written", sql(`select "songVersionId" is null and "typeName"='Youth night' from "SongPlay" where "importId"='${written.data?.importId}' and title='A Song Nobody Has Heard Of'`) === "t");
const again = await asLead.call("record_plays", { teamId: team.id, plays: rows.slice(0, 2) });
check("sending the same rows again writes nothing", !again.isError && again.data?.written === 0 && again.data.alreadyRecorded === 2, again.text.slice(0, 300));

const counted = await asMember.call("get_song", { songId: hymn.id });
const counts = counted.data?.playedByTeams?.find((one) => one.teamId === team.id);
check("get_song counts the imported play too (twice now, both within 3 months)", counts?.total === 2 && counts.last3Months === 2, JSON.stringify(counts));
const found = await asMember.call("search_songs", { query: `Plays Anthem ${stamp}` });
const anthemFound = found.data?.songs?.find((one) => one.id === anthem.id);
check("search_songs says how often the team sang it in 6 months, and when last", anthemFound?.playedByTeams?.[0]?.last6Months === 2 && anthemFound.playedByTeams[0].lastPlayed === past, JSON.stringify(anthemFound));

// --- By songbook number, and songs not in Songverse asked for (brice's spreadsheet: JEM0850…)
const book = await api(lead, "POST", "/songbooks", { name: `Plays book ${stamp}`, kind: "NUMBERED", abbreviation: "PBK", teamId: team.id });
check("(the chorus is number 42 in the team's songbook PBK)", (await call(lead, "POST", `/songbooks/${book.id}/entries`, { songVersionId: chorus.id, entryCode: "42" })).status < 300);
const more = [
  { date: day(-100), songbook: "PBK0042", title: "Whatever the file calls it" },
  { date: day(-100), songbook: "XYZ0001", title: `Missing Psalm ${stamp}` },
  { date: day(-107), title: `missing psalm ${stamp}` },
];
const byBook = await asLead.call("record_plays", { teamId: team.id, plays: more, dryRun: true, requestMissing: true });
check("dryRun: a songbook number finds its song; the missing song is one request to ask", !byBook.isError && byBook.data?.rows?.[0]?.song?.id === chorus.id && byBook.data.rows[0].song.matchedBy === "songbook" && byBook.data.requestsToAsk === 1, byBook.text.slice(0, 500));
const asked = await asLead.call("record_plays", { teamId: team.id, plays: more, requestMissing: true });
const requestId = sql(`select id from "SongRequest" where "teamId"='${team.id}' and title='Missing Psalm ${stamp}'`);
check("with requestMissing: one request in the team's Library > Requests, saying how often it was sung", !asked.isError && asked.data?.requestsAsked === 1 && requestId && sql(`select note from "SongRequest" where id='${requestId}'`) === `XYZ0001 · Sung 2 times, ${day(-107)} to ${day(-100)} (imported past plays)`, asked.text.slice(0, 300));
check("…both its plays tied to it", sql(`select count(*) from "SongPlay" where "songRequestId"='${requestId}' and "songVersionId" is null`) === "2");
const psalm = await song(`Missing Psalm ${stamp}`);
check("(the lead adds the song and fulfils the request)", (await call(lead, "POST", `/song-requests/${requestId}/fulfil`, { songVersionId: psalm.id })).status < 300);
check("…its plays are the new song's now", sql(`select count(*) from "SongPlay" where "songRequestId"='${requestId}' and "songVersionId"='${psalm.id}'`) === "2");
check("…so get_song counts them", (await asMember.call("get_song", { songId: psalm.id })).data?.playedByTeams?.[0]?.total === 2);
check("(that batch taken back)", !(await asLead.call("undo_play_import", { importId: asked.data?.importId })).isError);

// --- A number of a songbook made from a catalogue that no one has started yet is started (brice's JEM songbook)
// Letters only, as songbook numbers in files are (JEM0850): the stamp spelt in letters.
const catAbbr = `CT${String(stamp % 100000).replace(/\d/g, (digit) => "ABCDEFGHIJ"[digit])}`;
const catalog = (await call(admin, "POST", "/songbook-catalogs", { name: `Plays catalogue ${stamp}`, abbreviation: catAbbr })).body;
await call(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { content: "Number,Title\n7,Catalogue Seven\n8,Catalogue Eight\n" });
const fromCatalog = (await call(lead, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id, teamId: team.id })).body;
const catRows = [
  { date: day(-120), songbook: `${catAbbr}0007`, title: "Catalogue Seven" },
  { date: day(-127), songbook: `${catAbbr} 7`, title: "Catalogue Seven" },
];
const catDry = await asLead.call("record_plays", { teamId: team.id, plays: catRows, dryRun: true });
check("dryRun: a number no one has started is listed as fromCatalog, to start once", !catDry.isError && catDry.data?.fromCatalog === 2 && catDry.data.songsToStart === 1 && catDry.data.rows[0].catalogEntry?.songbookId === fromCatalog.id && catDry.data.rows[0].catalogEntry.title === "Catalogue Seven", catDry.text.slice(0, 500));
check("…and nothing is started yet", sql(`select count(*) from "SongbookEntry" where "songbookId"='${fromCatalog.id}'`) === "0");
check("with startFromCatalog: false it stays unmatched", (await asLead.call("record_plays", { teamId: team.id, plays: catRows, dryRun: true, startFromCatalog: false })).data?.unmatched === 2);
const catWritten = await asLead.call("record_plays", { teamId: team.id, plays: catRows });
const seven = sql(`select "songVersionId" from "SongbookEntry" where "songbookId"='${fromCatalog.id}' and "entryCode"='7'`);
check("the import starts the song in that songbook, once", !catWritten.isError && catWritten.data?.songsStarted === 1 && seven && catWritten.data.rows[0].song?.id === seven, catWritten.text.slice(0, 400));
check("…and both plays are that song's", sql(`select count(*) from "SongPlay" where "songVersionId"='${seven}'`) === "2");
check("…the number not in the file stays unstarted", sql(`select count(*) from "SongbookEntry" where "songbookId"='${fromCatalog.id}'`) === "1");
check("(that batch taken back)", !(await asLead.call("undo_play_import", { importId: catWritten.data?.importId })).isError);

// --- Listing and taking back
const listed = await asLead.call("list_play_imports", { teamId: team.id });
check("list_play_imports shows the batch: by whom, through which app, how many, which days", listed.data?.imports?.[0]?.id === written.data?.importId && listed.data.imports[0].plays === 4 && listed.data.imports[0].viaApp === "Plays Agent" && listed.data.imports[0].from === day(-70), listed.text.slice(0, 400));
check("…only for those who run the team", (await asMember.call("list_play_imports", { teamId: team.id })).isError);
check("a member's agent can't take it back", (await asMember.call("undo_play_import", { importId: written.data?.importId })).isError);
const undone = await asLead.call("undo_play_import", { importId: written.data?.importId });
check("undo_play_import takes the batch back, the set's plays stay", !undone.isError && undone.data?.removed === 4 && sql(`select count(*) from "SongPlay" where "teamId"='${team.id}'`) === "2", undone.text);

await asLead.client.close();
await asMember.client.close();
await reader.client.close();
finish();
