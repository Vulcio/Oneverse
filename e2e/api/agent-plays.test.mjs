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

// --- Past sets: one light set per date, songs in the order given, songs not in Songverse as requests (issue #1033)
const kept = await api(lead, "POST", "/setlists", { name: "Kept Sunday", teamId: team.id });
sql(`update "Setlist" set "eventDate"='${day(-161)}' where id='${kept.id}'`);
const setRows = [
  { date: day(-154), title: `Plays Chorus ${stamp}`, position: 2 },
  { date: day(-154), title: `Lost Hymn ${stamp}`, position: 3 },
  { date: day(-154), title: `Plays Hymn ${stamp}`, position: 1 },
  { date: day(-147), title: `Plays Anthem ${stamp}` },
  { date: day(-161), title: `Plays Anthem ${stamp}` },
];
const madeSets = await asLead.call("record_plays", { teamId: team.id, plays: setRows, asSets: true, requestMissing: true });
const setOn = (date) => sql(`select id from "Setlist" where "ownerTeamId"='${team.id}' and "eventDate"='${date}' and "playImportId" is not null`);
const sunday = setOn(day(-154));
check("asSets: a set for each new date, none on a date the team already has a set on", !madeSets.isError && madeSets.data?.setsMade === 2 && sunday && setOn(day(-147)) && !setOn(day(-161)), madeSets.text.slice(0, 400));
check("…its songs in the order given, the song not in Songverse as a request item", sql(`select string_agg(coalesce(s.title, i.request->>'title') || ':' || i.kind, ' | ' order by i.position) from "SetlistItem" i left join "SongVersion" s on s.id=i."songVersionId" where i."setlistId"='${sunday}'`) === `Plays Hymn ${stamp}:SONG | Plays Chorus ${stamp}:SONG | Lost Hymn ${stamp}:REQUEST`);
check("…light: no name, no event date of a calendar", sql(`select coalesce(name,'') || (select count(*) from "TeamEventDate" where "setlistId"='${sunday}') from "Setlist" where id='${sunday}'`) === "0");
check("…the plays point to their set", sql(`select count(*) from "SongPlay" where "setlistId"='${sunday}'`) === "3");
check("…archived: not in the team's current sets", !(await api(lead, "GET", "/setlists")).some?.((one) => one.id === sunday && !one.archived));
const lost = sql(`select id from "SongRequest" where "teamId"='${team.id}' and title='Lost Hymn ${stamp}'`);
check("(the lead declines the request: it wasn't a song)", (await call(lead, "POST", `/song-requests/${lost}/decline`, { reason: "WRONG_SONG" })).status < 300);
check("…it leaves the past set, and its imported play goes", sql(`select count(*) from "SetlistItem" where "setlistId"='${sunday}'`) === "2" && sql(`select count(*) from "SongPlay" where "songRequestId"='${lost}'`) === "0");
const setsUndone = await asLead.call("undo_play_import", { importId: madeSets.data?.importId });
check("undo_play_import takes its past sets back too; the team's own set stays", !setsUndone.isError && setsUndone.data?.setsRemoved === 2 && !setOn(day(-154)) && sql(`select count(*) from "Setlist" where id='${kept.id}'`) === "1", setsUndone.text);

// --- Past sets the organisation's (issue #1037): a church's services, the team changing them
const orgRow = [{ date: day(-140), title: `Plays Hymn ${stamp}` }];
const noOrg = await asLead.call("record_plays", { teamId: team.id, plays: orgRow, asSets: true, organizationSets: true });
check("organizationSets: refused for a team in no organisation", noOrg.isError, noOrg.text.slice(0, 200));
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const church = await api(lead, "POST", "/organizations", { name: `Plays church ${stamp}` });
await call(lead, "PUT", `/teams/${team.id}/organization`, { organizationId: church.id });
const orgSets = await asLead.call("record_plays", { teamId: team.id, plays: orgRow, asSets: true, organizationSets: true });
const churchSet = sql(`select id from "Setlist" where "ownerOrganizationId"='${church.id}' and "eventDate"='${day(-140)}' and "playImportId" is not null`);
check(
  "…else the past set is the organisation's, the team changing it",
  !orgSets.isError && orgSets.data?.setsMade === 1 && !!churchSet && sql(`select string_agg("teamId", ',') from "SetEditorTeam" where "setlistId"='${churchSet}'`) === team.id,
  orgSets.text.slice(0, 300),
);
check("…its play still the team's", sql(`select "teamId" from "SongPlay" where "setlistId"='${churchSet}'`) === team.id);
const orgUndone = await asLead.call("undo_play_import", { importId: orgSets.data?.importId });
check("…and taken back with its batch", !orgUndone.isError && orgUndone.data?.setsRemoved === 1 && !sql(`select id from "Setlist" where id='${churchSet}'`), orgUndone.text);
// A song not found is asked for in the organisation's Requests, like its sets (issue #1073), not the team's.
const orgMissing = await asLead.call("record_plays", { teamId: team.id, plays: [{ date: day(-133), title: `Church only ${stamp}` }], asSets: true, organizationSets: true, requestMissing: true });
const churchRequest = sql(`select concat_ws(',', coalesce("organizationId", '-'), coalesce("teamId", '-')) from "SongRequest" where title='Church only ${stamp}'`);
check("…a song not found is asked for in the organisation's Requests, not the team's", !orgMissing.isError && orgMissing.data?.requestsAsked === 1 && churchRequest === `${church.id},-`, `${churchRequest} ${orgMissing.text.slice(0, 300)}`);
check("…and its past set holds the request", sql(`select count(*) from "SetlistItem" i join "Setlist" s on s.id = i."setlistId" where s."ownerOrganizationId"='${church.id}' and s."eventDate"='${day(-133)}' and i.kind='REQUEST'`) === "1");
check("…taken back with its batch", !(await asLead.call("undo_play_import", { importId: orgMissing.data?.importId })).isError);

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
