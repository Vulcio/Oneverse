// Songs asked for in a set (issue #621): someone planning it who can't find
// a song - a host, from the running order - asks for it with its title and
// artist (a link and a note if they help); a Requested line goes in the set
// and its music leaders are told. They put the song in its place or decline
// it, and who asked is told either way. The organisation's "Song requests per
// set" limits how many one set takes, every request counted (empty: no
// limit, 0: none). The running order's search finds what the host can read.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);
const admin = await user("Song requests global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Song requests planner");
const leader = await user("Song requests leader");
const presider = await user("Song requests presider");
const techie = await user("Song requests techie");
const outsider = await user("Song requests outsider");

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Requests church ${stamp}` })).body;
  const base = `/organizations/${org.id}`;
  const hosts = (await call(planner, "POST", `${base}/groups`, { name: `Hosts ${stamp}` })).body;
  const music = (await call(planner, "POST", `${base}/groups`, { name: `Music ${stamp}`, usesSongverse: true })).body;
  const media = (await call(planner, "POST", `${base}/groups`, { name: `Media ${stamp}`, usesSongverse: true })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsr${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsr${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(presider, hosts.id, 1);
  join(leader, music.id, 2);
  join(techie, media.id, 3);

  // An organisation's event whose set the hosts edit too.
  const date = plus(5);
  const event = (
    await call(planner, "POST", `${base}/events`, {
      title: "Sunday",
      date,
      startTime: "10:00",
      timeZone: "UTC",
      hostUserId: planner.id,
      needs: [
        { teamId: hosts.id, parts: [], editsSet: true },
        { teamId: music.id, parts: [{ part: "DRUMS", count: 1 }] },
        { teamId: media.id, editsSet: false },
      ],
    })
  ).body;
  const partOf = (teamId) => event.needs.find((one) => one.teamId === teamId).teamEventId;
  await call(planner, "POST", `/teams/${music.id}/events/${partOf(music.id)}/dates/${date}/lineup`, { userId: leader.id, part: "LEAD" });
  await call(planner, "POST", `/teams/${hosts.id}/events/${partOf(hosts.id)}/dates/${date}/lineup`, { userId: presider.id, part: "LEAD" });
  const setlistId = (await call(planner, "GET", `/teams/${music.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === partOf(music.id))?.setlistId;
  const set = async (who) => (await call(who, "GET", `/setlists/${setlistId}`)).body;
  check("the host and the music leader edit the date's set", (await set(presider)).canEdit === true && (await set(leader)).canEdit === true);

  // --- the running order's search: what the host can read
  const book = (await call(planner, "POST", "/songbooks", { name: `Church songs ${stamp}`, abbreviation: "CS", kind: "NUMBERED", organizationId: org.id })).body;
  const orgSong = (await call(planner, "POST", "/song-versions", { title: `Great is thy faithfulness ${stamp}`, language: "en", artists: ["Chisholm"], organizationId: org.id })).body;
  await call(planner, "POST", `/songbooks/${book.id}/entries`, { songVersionId: orgSong.id, entryCode: "7" });
  const elsewhere = (await call(outsider, "POST", "/song-versions", { title: `Great is someone else's ${stamp}`, language: "en", artists: ["Nobody"] })).body;
  let r = await call(presider, "GET", `/song-versions?q=${encodeURIComponent(`Great is ${stamp}`)}&addableTo=${setlistId}`);
  const found = r.body.items?.map((one) => one.id) ?? [];
  check("the host, outside Songverse's teams, finds the organisation's song", r.status === 200 && found.includes(orgSong.id), JSON.stringify(r.body).slice(0, 300));
  check("…not a song they can't read", !found.includes(elsewhere.id));
  r = await call(presider, "GET", `/songbook-entries?q=${encodeURIComponent("CS 7")}&addableTo=${setlistId}`);
  check("…by its songbook number too", r.status === 200 && r.body.some((hit) => hit.songVersionId === orgSong.id), JSON.stringify(r.body).slice(0, 300));
  r = await call(presider, "POST", `/setlists/${setlistId}/items`, { songVersionId: orgSong.id });
  check("…and puts it in the set", r.status === 201 || r.status === 200, JSON.stringify(r.body).slice(0, 200));

  // --- asking for a song
  const ask = (who, request) => call(who, "POST", `/setlists/${setlistId}/items`, { request });
  r = await ask(presider, { artist: "Hillsong United" });
  check("a request needs its title", r.status === 400 && r.body.message.some((line) => line.includes("title")), JSON.stringify(r.body));
  r = await ask(presider, { title: "Oceans", artist: "Hillsong United", link: "javascript:alert(1)" });
  check("…and a link that's a web address", r.status === 400, JSON.stringify(r.body));
  r = await ask(techie, { title: "Oceans", artist: "Hillsong United" });
  check("someone who only views the set doesn't ask", r.status === 403, String(r.status));
  r = await ask(presider, { title: `Oceans ${stamp}`, artist: "Hillsong United", link: "https://example.com/oceans", note: "For the offering" });
  const oceans = r.body.items?.find((item) => item.kind === "REQUEST");
  check(
    "the host asks for a song: a Requested line",
    r.status === 201 && oceans?.request?.title === `Oceans ${stamp}` && oceans.request.artist === "Hillsong United" && oceans.request.link === "https://example.com/oceans" && oceans.request.note === "For the offering" && oceans.request.requestedBy?.id === presider.id,
    JSON.stringify(oceans ?? r.body).slice(0, 400),
  );
  check("…the set says how many it asked, no limit", r.body.songRequests?.limit === null && r.body.songRequests?.count === 1, JSON.stringify(r.body.songRequests));
  const told = await notes(leader, "SONG_REQUESTED");
  check("…the music leader is told", told.length === 1 && told[0].url === `/sets/${setlistId}` && told[0].data?.song === `Oceans ${stamp} (Hillsong United)`, JSON.stringify(told));
  check("…not who asked, nor who only views it", (await notes(presider, "SONG_REQUESTED")).length === 0 && (await notes(techie, "SONG_REQUESTED")).length === 0);
  check("…everyone who opens the set sees the line", (await set(techie)).items.some((item) => item.id === oceans.id && item.request?.title === `Oceans ${stamp}`));

  // --- the organisation's limit
  r = await call(presider, "PATCH", base, { songRequestsPerSet: 2 });
  check("only the organisation's admins set the limit", r.status === 403, String(r.status));
  r = await call(planner, "PATCH", base, { songRequestsPerSet: 101 });
  check("…a number up to 100", r.status === 400, JSON.stringify(r.body));
  r = await call(planner, "PATCH", base, { songRequestsPerSet: 2 });
  check("its admin limits each set to 2 requests", r.status === 200 && r.body.songRequestsPerSet === 2, JSON.stringify(r.body).slice(0, 200));
  r = await ask(presider, { title: `Way maker ${stamp}`, artist: "Sinach" });
  const waymaker = r.body.items?.find((item) => item.request?.title === `Way maker ${stamp}`);
  check("a second request goes in", r.status === 201 && !!waymaker && r.body.songRequests.limit === 2 && r.body.songRequests.count === 2, JSON.stringify(r.body.songRequests));
  r = await ask(presider, { title: `Goodness of God ${stamp}`, artist: "Bethel" });
  check("…a third is refused", r.status === 409 && r.body.code === "SONG_REQUEST_LIMIT" && r.body.limit === 2, JSON.stringify(r.body));

  // --- put in its place
  const position = (await set(leader)).items.findIndex((item) => item.id === oceans.id);
  const song = (await call(leader, "POST", "/song-versions", { title: `Oceans ${stamp}`, language: "en", artists: ["Hillsong United"], teamId: music.id })).body;
  r = await call(techie, "POST", `/setlists/${setlistId}/items/${oceans.id}/answer`, { songVersionId: song.id });
  check("someone who only views the set doesn't answer", r.status === 403, String(r.status));
  r = await call(leader, "POST", `/setlists/${setlistId}/items/${oceans.id}/answer`, { songVersionId: song.id });
  const items = r.body.items ?? [];
  check("the leader puts the song in its place", r.status === 200 && !items.some((item) => item.id === oceans.id) && items[position]?.song?.id === song.id, JSON.stringify(items.map((item) => item.song?.title ?? item.kind)));
  const added = await notes(presider, "SONG_REQUEST_ADDED");
  check("…and the host is told", added.length === 1 && added[0].data?.song === `Oceans ${stamp} (Hillsong United)`, JSON.stringify(added));
  r = await call(leader, "POST", `/setlists/${setlistId}/items/${waymaker.id}/answer`, { songVersionId: elsewhere.id });
  check("a song that can't go in the set doesn't answer it", r.status === 403 || r.status === 400 || r.status === 404, String(r.status));
  check("…the request still there", (await set(leader)).items.some((item) => item.id === waymaker.id));

  // --- declined
  r = await call(leader, "POST", `/setlists/${setlistId}/items/${waymaker.id}/answer`, { note: "We don't know it yet" });
  check("the leader declines the other one", r.status === 200 && !r.body.items.some((item) => item.id === waymaker.id), JSON.stringify(r.body).slice(0, 200));
  const declined = await notes(presider, "SONG_REQUEST_DECLINED");
  check("…the host is told, with the note", declined.length === 1 && declined[0].data?.note === "We don't know it yet", JSON.stringify(declined));
  r = await call(leader, "POST", `/setlists/${setlistId}/items/${waymaker.id}/answer`, {});
  check("…once: it's gone", r.status === 404, String(r.status));
  r = await ask(presider, { title: `Goodness of God ${stamp}`, artist: "Bethel" });
  check("answered requests still count toward the limit", r.status === 409, JSON.stringify(r.body));

  // --- off, and no limit again
  r = await call(planner, "PATCH", base, { songRequestsPerSet: 0 });
  r = await ask(presider, { title: `Goodness of God ${stamp}`, artist: "Bethel" });
  check("0: the organisation takes no requests", r.status === 403, JSON.stringify(r.body));
  r = await call(planner, "PATCH", base, { songRequestsPerSet: null });
  r = await ask(presider, { title: `Goodness of God ${stamp}`, artist: "Bethel" });
  check("empty: no limit", r.status === 201 && r.body.songRequests.limit === null && r.body.songRequests.count === 3, JSON.stringify(r.body.songRequests ?? r.body));
  const goodness = r.body.items.find((item) => item.kind === "REQUEST");
  r = await call(presider, "DELETE", `/setlists/${setlistId}/items/${goodness.id}`);
  check("who asked takes their request out like any line", r.status === 200, String(r.status));

  // --- two music leaders answering at once (issue #789): the song goes in once
  r = await ask(presider, { title: `At once ${stamp}`, artist: "Both" });
  const contested = r.body.items.find((item) => item.kind === "REQUEST");
  const had = r.body.items.length;
  const answers = await Promise.all([1, 2, 3].map(() => call(leader, "POST", `/setlists/${setlistId}/items/${contested.id}/answer`, { songVersionId: song.id })));
  const left = (await set(leader)).items;
  check("answered three times at once: one goes through, the song put once", answers.filter((one) => one.status === 200).length === 1 && answers.every((one) => [200, 404, 409].includes(one.status)) && left.length === had && !left.some((item) => item.kind === "REQUEST"), JSON.stringify({ statuses: answers.map((one) => one.status), had, now: left.length }));

  // Its artist may not be known (issue #796).
  r = await ask(presider, { title: `Trad ${stamp}`, artist: " " });
  const trad = r.body.items?.find((item) => item.request?.title === `Trad ${stamp}`);
  check("a song asked for without its artist", !!trad && !trad.request.artist, JSON.stringify(r.body).slice(0, 300));
  check("…told by its title alone", (await notes(leader, "SONG_REQUESTED")).some((one) => one.data?.song === `Trad ${stamp}`));
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();
