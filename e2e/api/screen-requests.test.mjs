// An organisation's screens (issue #623): only its allowed teams put a set on
// one or borrow it, and its approving team - with the organisation's admins -
// always may; being in the organisation isn't enough. Another team asks for
// one of its dates: approved, it uses the screen during that date only; a
// date approved for later doesn't open it now; declined, with a note, it may
// ask again. The migration allows the teams whose sets were on a screen.
import { readFileSync } from "node:fs";
import { API, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Screen requests global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const head = await user("Screen requests organiser");
const media = await user("Screen requests media");
const musician = await user("Screen requests musician");
const greeter = await user("Screen requests greeter");
const outsider = await user("Screen requests outsider");

const anonymous = async (method, path, body) => {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const pair = async (who, body) => {
  const pairing = (await anonymous("POST", "/screens/pairings")).body;
  return call(who, "POST", `/screens/pairings/${pairing.code}/confirm`, body);
};
const listed = async (who, id) => (await call(who, "GET", "/screens")).body.find((one) => one.id === id);
const notified = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);
const utc = (ms) => new Date(ms).toISOString();

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(head, "POST", "/organizations", { name: `Screens church ${stamp}` })).body;
  const base = `/organizations/${org.id}`;
  const group = async (name) => (await call(head, "POST", `${base}/groups`, { name: `${name} ${stamp}`, usesSongverse: true, adminUserId: head.id })).body;
  const mediaTeam = await group("Media");
  const music = await group("Music");
  const welcome = await group("Welcome");
  let n = 0;
  const join = (who, team) => {
    n++;
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsr${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsr${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(media, mediaTeam);
  join(musician, music);
  join(greeter, welcome);
  sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsrx${stamp}', '${org.id}', '${outsider.id}', 'MEMBER', now(), now()) on conflict do nothing`);
  const setOf = async (who) => (await call(who, "POST", "/setlists", { name: `Set ${Math.random().toString(36).slice(2, 8)} ${stamp}` })).body;
  const [musicSet, greeterSet, mediaSet] = [await setOf(musician), await setOf(greeter), await setOf(media)];

  // --- allowed teams and the approving team
  let r = await pair(head, { owner: { kind: "organization", id: org.id }, name: `Lobby TV ${stamp}`, mode: "LYRICS", setMode: "DAY" });
  check("the organisation's admin pairs its screen", r.status === 201 && r.body.owner.kind === "organization", JSON.stringify(r.body).slice(0, 200));
  const lobby = r.body;
  check("…no team allowed yet", Array.isArray(lobby.allowedTeams) && lobby.allowedTeams.length === 0 && lobby.approvingTeam === null);
  r = await call(musician, "PATCH", `/screens/${lobby.id}`, { setlistId: musicSet.id });
  check("being in the organisation isn't enough to put a set on it", r.status === 404, String(r.status));
  r = await call(musician, "PATCH", `/screens/${lobby.id}`, { allowedTeamIds: [music.id] });
  check("…nor to choose its teams", r.status === 404, String(r.status));
  r = await call(head, "PATCH", `/screens/${lobby.id}`, { allowedTeamIds: [music.id], approvingTeamId: mediaTeam.id });
  check("its admin allows Music, and Media approves", r.status === 200 && r.body.allowedTeams.map((team) => team.id).join() === music.id && r.body.approvingTeam?.id === mediaTeam.id, JSON.stringify(r.body).slice(0, 300));
  const other = (await call(outsider, "POST", "/teams", { name: `Elsewhere ${stamp}` })).body;
  r = await call(head, "PATCH", `/screens/${lobby.id}`, { allowedTeamIds: [other.id] });
  check("…only the organisation's teams", r.status === 400, String(r.status));

  r = await call(musician, "PATCH", `/screens/${lobby.id}`, { setlistId: musicSet.id });
  check("an allowed team's member puts their set on it", r.status === 200 && r.body.setlistId === musicSet.id, String(r.status));
  check("…listed as theirs to use", (await listed(musician, lobby.id))?.canUse === true);
  r = await call(media, "POST", `/screens/${lobby.id}/borrow`, { setlistId: mediaSet.id, hours: 1 });
  check("the approving team's member borrows it", r.status === 201, String(r.status));
  await call(media, "POST", `/screens/${lobby.id}/give-back`);

  const seen = await listed(greeter, lobby.id);
  check("another team's member still sees it, not theirs to use", seen?.canUse === false && seen.askAs?.some((team) => team.id === welcome.id), String(JSON.stringify(seen)).slice(0, 300));
  r = await call(greeter, "PATCH", `/screens/${lobby.id}`, { setlistId: greeterSet.id });
  check("…so they don't put a set on it", r.status === 404, String(r.status));
  r = await call(greeter, "POST", `/screens/${lobby.id}/borrow`, { setlistId: greeterSet.id });
  check("…nor borrow it", r.status === 404, String(r.status));
  check("…and it isn't offered to borrow", !(await call(greeter, "GET", `/screens/borrowable?setlistId=${greeterSet.id}`)).body.some((one) => one.id === lobby.id));

  // --- asking for a date
  const now = Date.now();
  const started = utc(now - 10 * 60_000);
  const today = (await call(head, "POST", `/teams/${welcome.id}/events`, { title: "Welcome now", date: started.slice(0, 10), startTime: started.slice(11, 16), durationMinutes: 120, timeZone: "UTC" })).body;
  const later = utc(now + 3 * 86_400_000).slice(0, 10);
  const soon = (await call(head, "POST", `/teams/${welcome.id}/events`, { title: "Welcome later", date: later, startTime: "10:00", timeZone: "UTC" })).body;
  const musicEvent = (await call(head, "POST", `/teams/${music.id}/events`, { title: "Music later", date: later, startTime: "10:00", timeZone: "UTC" })).body;

  r = await call(greeter, "GET", `/screens/for-date?eventId=${soon.id}&date=${later}`);
  check("the date's page lists the organisation's screens", r.status === 200 && r.body.some((one) => one.id === lobby.id && one.allowed === false && one.request === null), JSON.stringify(r.body));
  r = await call(musician, "GET", `/screens/for-date?eventId=${musicEvent.id}&date=${later}`);
  check("…an allowed team's date says so", r.body.find((one) => one.id === lobby.id)?.allowed === true, JSON.stringify(r.body));
  r = await call(outsider, "GET", `/screens/for-date?eventId=${soon.id}&date=${later}`);
  check("…for the team's members only", r.status === 404, String(r.status));
  r = await call(musician, "POST", `/screens/${lobby.id}/requests`, { eventId: musicEvent.id, date: later });
  check("an allowed team doesn't ask", r.status === 400, JSON.stringify(r.body));
  r = await call(greeter, "POST", `/screens/${lobby.id}/requests`, { eventId: soon.id, date: utc(now + 4 * 86_400_000).slice(0, 10) });
  check("…nor for a day the event isn't on", r.status === 400, JSON.stringify(r.body));

  r = await call(greeter, "POST", `/screens/${lobby.id}/requests`, { eventId: soon.id, date: later });
  check("a Welcome member asks for the lobby TV on a later date", r.status === 201 && r.body.status === "REQUESTED", JSON.stringify(r.body));
  r = await call(greeter, "POST", `/screens/${lobby.id}/requests`, { eventId: soon.id, date: later });
  check("…once", r.status === 400, String(r.status));
  check("the approving team is told", (await notified(media, "SCREEN_REQUESTED")).some((one) => one.data?.what === lobby.name && one.data?.team === welcome.name), "");
  check("…not the organisation's other teams", (await notified(musician, "SCREEN_REQUESTED")).length === 0);
  const waiting = (await call(media, "GET", "/screens/requests")).body;
  const asked = waiting.find((one) => one.screenId === lobby.id && one.date === later);
  check("…who see it waiting", !!asked && asked.team === welcome.name && asked.requestedBy === "Screen requests greeter", JSON.stringify(waiting));
  check("…as does the organisation's admin", (await call(head, "GET", `/screens/requests?organizationId=${org.id}`)).body.some((one) => one.id === asked?.id));
  r = await call(musician, "POST", `/screens/requests/${asked.id}/approve`);
  check("someone else doesn't answer it", r.status === 403, String(r.status));
  r = await call(media, "POST", `/screens/requests/${asked.id}/approve`);
  check("the approving team approves it", r.status === 204, String(r.status));
  check("…whoever asked is told", (await notified(greeter, "SCREEN_REQUEST_APPROVED")).some((one) => one.data?.what === lobby.name && one.url === `/events/${soon.id}/${later}`));
  r = await call(greeter, "POST", `/screens/${lobby.id}/borrow`, { setlistId: greeterSet.id });
  check("approved for a later date: still not theirs today", r.status === 404, String(r.status));

  r = await call(greeter, "POST", `/screens/${lobby.id}/requests`, { eventId: today.id, date: started.slice(0, 10) });
  const nowRequest = (await call(media, "GET", `/screens/requests?teamId=${mediaTeam.id}`)).body.find((one) => one.eventId === today.id);
  await call(media, "POST", `/screens/requests/${nowRequest.id}/approve`);
  check("approved for the date on now: listed as theirs", (await listed(greeter, lobby.id))?.canUse === true);
  check("…it's offered to borrow", (await call(greeter, "GET", `/screens/borrowable?setlistId=${greeterSet.id}`)).body.some((one) => one.id === lobby.id));
  r = await call(greeter, "POST", `/screens/${lobby.id}/borrow`, { setlistId: greeterSet.id, hours: 1 });
  check("…they borrow it", r.status === 201 && r.body.setlistId === greeterSet.id, JSON.stringify(r.body).slice(0, 200));
  await call(greeter, "POST", `/screens/${lobby.id}/give-back`);

  // --- declined, and asked again
  const stage = (await pair(head, { owner: { kind: "organization", id: org.id }, name: `Stage monitor ${stamp}`, mode: "LYRICS", setMode: "DAY" })).body;
  await call(head, "PATCH", `/screens/${stage.id}`, { allowedTeamIds: [music.id] });
  r = await call(greeter, "POST", `/screens/${stage.id}/requests`, { eventId: soon.id, date: later });
  check("without an approving team, the organisation's admins are told", r.status === 201 && (await notified(head, "SCREEN_REQUESTED")).some((one) => one.data?.what === stage.name));
  check("…not the other teams'", !(await notified(media, "SCREEN_REQUESTED")).some((one) => one.data?.what === stage.name));
  const stageRequest = (await call(head, "GET", "/screens/requests")).body.find((one) => one.screenId === stage.id);
  r = await call(media, "POST", `/screens/requests/${stageRequest.id}/decline`, { note: "Music needs it" });
  check("…so the approving team of another screen can't answer it", r.status === 403, String(r.status));
  r = await call(head, "POST", `/screens/requests/${stageRequest.id}/decline`, { note: "Music needs it" });
  check("the admin declines it, saying why", r.status === 204, String(r.status));
  check("…whoever asked is told, with the note", (await notified(greeter, "SCREEN_REQUEST_DECLINED")).some((one) => one.data?.what === stage.name && one.data?.note === "Music needs it"));
  r = await call(greeter, "GET", `/screens/for-date?eventId=${soon.id}&date=${later}`);
  check("…the date's page says so", r.body.find((one) => one.id === stage.id)?.request?.status === "DECLINED" && r.body.find((one) => one.id === stage.id)?.request?.note === "Music needs it" && r.body.find((one) => one.id === lobby.id)?.request?.status === "APPROVED", JSON.stringify(r.body));
  check("…and the screen's tile", (await listed(greeter, stage.id))?.requests?.some((one) => one.status === "DECLINED" && one.note === "Music needs it"));
  r = await call(head, "POST", `/screens/requests/${stageRequest.id}/approve`);
  check("an answered request isn't answered again", r.status === 400, String(r.status));
  r = await call(greeter, "POST", `/screens/${stage.id}/requests`, { eventId: soon.id, date: later });
  check("they may ask again", r.status === 201 && r.body.status === "REQUESTED", JSON.stringify(r.body));

  // --- given to the organisation by a team, that team stays allowed; given back, none
  const teamScreen = (await pair(head, { owner: { kind: "team", id: welcome.id }, name: `Welcome desk ${stamp}`, mode: "LYRICS", setMode: "DAY" })).body;
  r = await call(head, "PATCH", `/screens/${teamScreen.id}`, { owner: { kind: "organization", id: org.id } });
  check("a team's screen given to the organisation: the team stays allowed", r.status === 200 && r.body.allowedTeams.some((team) => team.id === welcome.id), JSON.stringify(r.body).slice(0, 300));
  r = await call(head, "PATCH", `/screens/${teamScreen.id}`, { owner: { kind: "team", id: welcome.id } });
  check("…given back, it has none", r.status === 200 && r.body.allowedTeams.length === 0 && sql(`select count(*) from "_ScreenAllowedTeams" where "A"='${teamScreen.id}'`) === "0");

  // --- the migration: the teams whose sets were on a screen
  const musicTeamSet = (await call(head, "POST", "/setlists", { name: `Music set ${stamp}`, teamId: music.id })).body;
  const used = (await pair(head, { owner: { kind: "organization", id: org.id }, name: `Old projector ${stamp}`, mode: "LYRICS", setMode: "DAY" })).body;
  const unused = (await pair(head, { owner: { kind: "organization", id: org.id }, name: `Old monitor ${stamp}`, mode: "LYRICS", setMode: "DAY" })).body;
  sql(`update "Screen" set "setlistId"='${musicTeamSet.id}' where id='${used.id}'`);
  const migration = readFileSync(new URL("../../packages/db/prisma/migrations/20270228000000_organization_screens/migration.sql", import.meta.url), "utf8");
  const inserts = migration.slice(migration.indexOf("INSERT INTO")).replace(/--[^\n]*\n/g, " ").replace(/\s+/g, " ").split(";").map((one) => one.trim()).filter(Boolean);
  check("the migration allows teams in two steps", inserts.length === 2 && inserts.every((one) => one.includes(`WHERE s."ownerOrganizationId" IS NOT NULL`)));
  for (const insert of inserts) sql(insert.replace(`WHERE s."ownerOrganizationId" IS NOT NULL`, `WHERE s."ownerOrganizationId" = '${org.id}' AND s.id IN ('${used.id}', '${unused.id}')`));
  const allowedOf = (id) => sql(`select string_agg("B", ',' order by "B") from "_ScreenAllowedTeams" where "A"='${id}'`);
  check("the migration: a screen showing a team's set is allowed to that team", allowedOf(used.id) === music.id, allowedOf(used.id));
  check("…one no team used, to the organisation's Songverse teams", allowedOf(unused.id) === [mediaTeam.id, music.id, welcome.id].sort().join(","), allowedOf(unused.id));
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();
