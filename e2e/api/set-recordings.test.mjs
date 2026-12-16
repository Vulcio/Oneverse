// Recordings for oneself, a set or a team (issue #728): a take starts as its
// recorder's own; one of a set's people gives it to everyone in the set
// (SET); a team gets one only through its admins - a member's is asked, and
// an admin accepts or declines. A set's recordings are deleted a while after
// its last date (the team's choice, 90 days by default); the set is kept.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Band leader");
const member = await user("Band singer");
const listener = await user("Band drummer");
const team = (await call(admin, "POST", "/teams", { name: `Recorders ${stamp}` })).body;
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmrec1${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now()), ('tmrec2${stamp}', '${team.id}', '${listener.id}', 'MEMBER', now(), now())`);
const song = await api(admin, "POST", "/song-versions", { title: `Recorded ${stamp}`, language: "en", artists: ["Someone"], content: "[G]Sing\n", contentFormat: "CHORDPRO", tempo: 100, teamId: team.id });
const teamSet = (await call(admin, "POST", "/setlists", { name: `Rehearsal ${stamp}`, teamId: team.id })).body;
await call(admin, "POST", `/setlists/${teamSet.id}/items`, { songVersionId: song.id });
const ownSet = (await call(member, "POST", "/setlists", { name: `My practice ${stamp}` })).body;
await call(member, "POST", `/setlists/${ownSet.id}/items`, { songVersionId: song.id });
const files = (who) => api(who, "GET", `/song-versions/${song.id}/attachments`);
const sees = async (who, id) => (await files(who)).some((file) => file.id === id);

/** Half a second of a quiet tone, mono 16-bit WAV at 48 kHz: what the recorder sends. */
function takeWav() {
  const rate = 48000;
  const samples = new Int16Array(rate / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.round(3000 * Math.sin((2 * Math.PI * 440 * i) / rate));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.length * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length * 2, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

/** A take uploaded as the recorder does: processed by the Worker, which gives it a new id; resolves with the file once it's done. */
async function record(who, fields) {
  const form = new FormData();
  form.append("type", "AUDIO");
  form.append("stemPart", "VOCALS");
  form.append("process", "encode");
  form.append("recordingTempo", "100");
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  form.append("file", new Blob([takeWav()], { type: "audio/wav" }), "Recorded - Vocals.wav");
  const res = await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const body = await res.json().catch(() => null);
  if (res.status !== 201) return { status: res.status, body };
  for (let i = 0; i < 150; i++) {
    const done = (await files(who)).find((file) => file.multitrackId === fields.multitrackId && file.processing !== "PENDING");
    if (done) return { status: 201, body: done };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { status: 201, body };
}

const day = (date) => date.toISOString().slice(0, 10);
const inDays = (days) => day(new Date(Date.now() + days * 86_400_000));

// Just me: the default.
let r = await record(member, { multitrackId: `mtmine${stamp}` });
check("a take is its recorder's own", r.status === 201 && r.body.visibility === "PRIVATE" && r.body.origin === "RECORDED" && r.body.deletedOn === null, JSON.stringify(r.body));
check("(nobody else sees it)", !(await sees(admin, r.body.id)) && !(await sees(listener, r.body.id)));

// For everyone in a set.
r = await record(member, { multitrackId: `mtnoset${stamp}`, visibility: "SET" });
check("for a set, without a set: refused", r.status === 400 && String(r.body?.message).includes("set"), JSON.stringify(r.body));
r = await record(member, { multitrackId: `mtset${stamp}`, multitrackSetlistId: teamSet.id, visibility: "SET" });
const forSet = r.body;
check("for everyone in the team's set", r.status === 201 && forSet.visibility === "SET" && forSet.multitrackSetlistId === teamSet.id, JSON.stringify(r.body));
check("(deleted 90 days after it was made, the set having no date)", forSet.deletedOn === inDays(90), forSet.deletedOn);
check("the set's people hear it: its team's admin and members", (await sees(admin, forSet.id)) && (await sees(listener, forSet.id)));
r = await record(member, { multitrackId: `mtown${stamp}`, multitrackSetlistId: ownSet.id, visibility: "SET" });
check("for a set of one's own: only its owner's", r.status === 201 && r.body.visibility === "SET" && !(await sees(admin, r.body.id)) && !(await sees(listener, r.body.id)), JSON.stringify(r.body));
r = await call(member, "PATCH", `/song-versions/${song.id}/attachments/${r.body.id}`, { multitrackSetlistId: null });
check("taken out of its set: its recorder's own again", r.status === 200 && r.body.visibility === "PRIVATE", JSON.stringify(r.body));

// For a team: asked, unless one runs it.
const asked = (await record(member, { multitrackId: `mtask${stamp}` })).body;
r = await call(member, "PATCH", `/song-versions/${song.id}/attachments/${asked.id}`, { visibility: "TEAM", teamId: team.id });
check("a member's recording for the team is asked: still theirs", r.status === 200 && r.body.visibility === "PRIVATE" && r.body.askedTeamId === team.id && r.body.askedTeam?.name === team.name, JSON.stringify(r.body));
check("(the team's members don't hear it yet)", !(await sees(listener, asked.id)));
let seen = (await files(admin)).find((file) => file.id === asked.id);
check("the team's admin sees it, and may answer", !!seen && seen.canAnswerAsk === true, JSON.stringify(seen));
const bell = async (who, kind) => (await api(who, "GET", "/users/me/notifications?limit=100")).items?.find((item) => item.kind === kind && item.url === `/library/${song.id}`);
check("and is told", !!(await bell(admin, "RECORDING_ASKED")));
check("a member can't answer", (await call(listener, "POST", `/song-versions/${song.id}/attachments/${asked.id}/team-ask`, { accept: true })).status === 404);
check("nor its recorder", (await call(member, "POST", `/song-versions/${song.id}/attachments/${asked.id}/team-ask`, { accept: true })).status === 403);
r = await call(admin, "POST", `/song-versions/${song.id}/attachments/${asked.id}/team-ask`, { accept: true });
check("accepted: the team's", r.status === 200 && r.body.visibility === "TEAM" && r.body.visibleToTeamId === team.id && r.body.askedTeamId === null, JSON.stringify(r.body));
check("(its members hear it, its recorder is told)", (await sees(listener, asked.id)) && !!(await bell(member, "RECORDING_ASK_ACCEPTED")));

const declined = (await record(member, { multitrackId: `mtno${stamp}`, visibility: "TEAM", teamId: team.id })).body;
check("asked as it's recorded, the same", declined.visibility === "PRIVATE" && declined.askedTeamId === team.id, JSON.stringify(declined));
r = await call(admin, "POST", `/song-versions/${song.id}/attachments/${declined.id}/team-ask`, { accept: false });
check("declined: still its recorder's own", r.status === 200 && r.body.visibility === "PRIVATE" && r.body.askedTeamId === null && !!(await bell(member, "RECORDING_ASK_DECLINED")), JSON.stringify(r.body));
check("(and the admin no longer sees it)", !(await sees(admin, declined.id)));

const cancelled = (await record(member, { multitrackId: `mtcancel${stamp}`, visibility: "TEAM", teamId: team.id })).body;
r = await call(member, "PATCH", `/song-versions/${song.id}/attachments/${cancelled.id}`, { visibility: "PRIVATE" });
check("its recorder takes the ask back", r.status === 200 && r.body.askedTeamId === null && r.body.visibility === "PRIVATE", JSON.stringify(r.body));

r = await record(admin, { multitrackId: `mtadmin${stamp}`, visibility: "TEAM", teamId: team.id });
check("the team's admin gives theirs straight away", r.status === 201 && r.body.visibility === "TEAM" && r.body.askedTeamId === null && (await sees(listener, r.body.id)), JSON.stringify(r.body));

// How long a set's recordings are kept.
check("a member can't change it", (await call(member, "PATCH", `/teams/${team.id}`, { setRecordingDays: 1 })).status === 403);
r = await call(admin, "PATCH", `/teams/${team.id}`, { setRecordingDays: 30 });
check("the team's admin keeps them 30 days", r.status === 200 && r.body.setRecordingDays === 30, JSON.stringify(r.body));
seen = (await files(member)).find((file) => file.id === forSet.id);
check("(the recording says so)", seen?.deletedOn === inDays(30), seen?.deletedOn);
const later = inDays(10);
sql(`update "Setlist" set "eventDate" = '${later}' where id = '${teamSet.id}'`);
seen = (await files(member)).find((file) => file.id === forSet.id);
check("counted from the set's date when it's later", seen?.deletedOn === day(new Date(Date.parse(later) + 30 * 86_400_000)), seen?.deletedOn);

const runJob = async () => {
  const globalAdmin = await user("Recordings admin");
  sql(`update "User" set "isGlobalAdmin"=true where id='${globalAdmin.id}'`);
  return async () => {
    await api(globalAdmin, "POST", "/admin/jobs/run/forget-set-recordings");
    await new Promise((resolve) => setTimeout(resolve, 2500));
  };
};
const forget = await runJob();
await forget();
check("not yet: kept", await sees(member, forSet.id));
sql(`update "Setlist" set "eventDate" = '${inDays(-40)}' where id = '${teamSet.id}'`);
sql(`update "Attachment" set "createdAt" = now() - interval '40 days' where id = '${forSet.id}'`);
const keptMine = (await files(member)).find((file) => file.multitrackId === `mtmine${stamp}`);
await forget();
check("its time up: deleted", !(await sees(member, forSet.id)) && sql(`select count(*) from "Attachment" where id='${forSet.id}'`) === "0");
check("the set is kept, and the recorder's own takes", sql(`select count(*) from "Setlist" where id='${teamSet.id}'`) === "1" && (await sees(member, keptMine.id)));

finish();
