// An organisation's sets (issue #1037): a church service is the organisation's,
// not one team's. Everyone in it opens it, nobody outside; the teams it names
// change it (their admins edit it, their members read it, it's in their lists);
// its admins and whoever has a role that manages its sets make it, give a set to
// it and back to a team, delete it and choose its teams. A team's song added to
// it is read there as shared by who added it. An organisation's event's set is
// the organisation's, its group changing it.
import { stamp, sql, check, user, call, api, finish } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("orgsets global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("orgsets boss");
const lead = await user("orgsets lead");
const musician = await user("orgsets musician");
const member = await user("orgsets member");
const planner = await user("orgsets planner");
const outsider = await user("orgsets outsider");
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(boss, "POST", "/organizations", { name: `Sets church ${stamp}` })).body;
const link = (await call(boss, "POST", `/organizations/${org.id}/invite-links`, {})).body;
for (const one of [lead, musician, member, planner]) await call(one, "POST", `/organizations/join/${link.token}`);
const music = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true, adminUserId: lead.id })).body;
await call(musician, "POST", `/teams/join/${(await call(lead, "POST", `/teams/${music.id}/invite-links`, { role: "MEMBER" })).body.token}`);
const youth = (await call(boss, "POST", `/organizations/${org.id}/groups`, { name: `Youth ${stamp}`, usesSongverse: true, adminUserId: boss.id })).body;
const elsewhere = (await call(outsider, "POST", "/teams", { name: `Elsewhere ${stamp}` })).body;

// --- a team's set given to the organisation
let r = await call(lead, "POST", "/setlists", { name: "Sunday service", teamId: music.id, eventDate: plus(5) });
const service = r.body;
check("Music's admin makes the team's set", r.status === 201 && service.teamId === music.id, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/setlists/${service.id}`, { organizationId: org.id });
check("a team's admin doesn't give it to the organisation", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/setlists/${service.id}`, { teamId: music.id, organizationId: org.id });
check("…a set has one owner", r.status === 400, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/setlists/${service.id}`, { organizationId: org.id });
check(
  "the organisation's admin gives it to the organisation: Music goes on changing it",
  r.status === 200 && r.body.organizationId === org.id && r.body.organizationName === org.name && r.body.teamId === null && r.body.editorTeams?.map((team) => team.id).join() === music.id,
  JSON.stringify(r.body).slice(0, 400),
);
check("…and they're offered where it can go, with the organisation's teams", r.body.organizations?.some((one) => one.id === org.id && one.teams.some((team) => team.id === youth.id)), JSON.stringify(r.body.organizations));

// --- who opens and changes it
const rights = async (who) => {
  const got = await call(who, "GET", `/setlists/${service.id}`);
  return got.status === 200 ? `${got.body.canEdit ? "edit" : "view"}${got.body.canManage ? "+manage" : ""}` : String(got.status);
};
check("its editing team's admin edits it, without giving it away or deleting it", (await rights(lead)) === "edit", await rights(lead));
check("its editing team's members read it", (await rights(musician)) === "view", await rights(musician));
check("everyone in the organisation reads it", (await rights(member)) === "view", await rights(member));
check("nobody outside it", (await rights(outsider)) === "404", await rights(outsider));
check("the organisation's admin manages it", (await rights(boss)) === "edit+manage", await rights(boss));
r = await call(lead, "DELETE", `/setlists/${service.id}`);
check("an editing team's admin doesn't delete it", r.status === 403, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/setlists/${service.id}`, { teamId: music.id });
check("…nor takes it back for the team", r.status === 403, JSON.stringify(r.body));
let listed = (await api(musician, "GET", "/setlists")).find((one) => one.id === service.id);
check("it's in the editing team's members' lists, the organisation's", listed?.organizationName === org.name && listed.isGuest === false && listed.canEdit === false, JSON.stringify(listed));
check("…and in its admin's", (await api(boss, "GET", "/setlists")).some((one) => one.id === service.id));
check("…not in every member's", !(await api(member, "GET", "/setlists")).some((one) => one.id === service.id));

// --- its songs
const own = (await call(lead, "POST", "/song-versions", { title: `Lead's song ${stamp}`, language: "en", artists: ["Test Artist"] })).body;
r = await call(lead, "POST", `/setlists/${service.id}/items`, { songVersionId: own.id });
const item = r.body.items?.find((one) => one.song?.id === own.id);
check("its editor adds a song of their own", r.status === 201 && !!item && item.sharedBy?.id === lead.id, JSON.stringify(r.body).slice(0, 400));
r = await call(member, "GET", `/setlists/${service.id}`);
check("…read there by everyone in the organisation, as shared by them", r.body.items?.find((one) => one.id === item.id)?.song?.id === own.id, JSON.stringify(r.body.items));
const hidden = (await call(outsider, "POST", "/song-versions", { title: `Not theirs ${stamp}`, language: "en", artists: ["Test Artist"] })).body;
r = await call(lead, "POST", `/setlists/${service.id}/items`, { songVersionId: hidden.id });
check("…not a song they can't see", r.status === 400 || r.status === 404, JSON.stringify(r.body));

// --- the teams that change it
r = await call(lead, "PATCH", `/setlists/${service.id}`, { editorTeamIds: [music.id, youth.id] });
check("its editing team's admin doesn't choose its teams", r.status === 403, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/setlists/${service.id}`, { editorTeamIds: [elsewhere.id] });
check("…nor can a team outside the organisation change it", r.status === 400, JSON.stringify(r.body));
r = await call(boss, "PATCH", `/setlists/${service.id}`, { editorTeamIds: [youth.id] });
check("its admin gives it to Youth to change instead", r.status === 200 && r.body.editorTeams?.map((team) => team.id).join() === youth.id, JSON.stringify(r.body.editorTeams));
check("…Music's admin reads it now, as everyone in the organisation", (await rights(lead)) === "view", await rights(lead));
check("…and it left Music's lists", !(await api(musician, "GET", "/setlists")).some((one) => one.id === service.id));
r = await call(boss, "PATCH", `/setlists/${service.id}`, { editorTeamIds: [music.id, youth.id] });
check("…both teams, then", r.status === 200 && r.body.editorTeams?.length === 2 && (await rights(lead)) === "edit", JSON.stringify(r.body.editorTeams));

// --- a role that manages its sets
const manages = (await call(boss, "POST", `/organizations/${org.id}/roles`, { name: "Service planner", canManageOrganizationSets: true })).body;
check("its admin makes a role that manages its sets", manages.canManageOrganizationSets === true, JSON.stringify(manages));
r = await call(planner, "POST", "/setlists", { name: "Easter", organizationId: org.id, editorTeamIds: [music.id], eventDate: plus(9) });
check("without it, a member makes none of its sets", r.status === 403, JSON.stringify(r.body));
await call(boss, "PUT", `/organizations/${org.id}/members/${planner.id}/roles`, { roleIds: [manages.id] });
r = await call(planner, "POST", "/setlists", { name: "Easter", organizationId: org.id, editorTeamIds: [music.id], eventDate: plus(9) });
const easter = r.body;
check("with it, they make one, Music changing it", r.status === 201 && easter.organizationId === org.id && easter.canManage === true, JSON.stringify(r.body));
check("…which Music's admin edits", (await call(lead, "GET", `/setlists/${easter.id}`)).body.canEdit === true);
r = await call(boss, "POST", `/teams/${music.id}/roles`, { name: "Not a team's", canManageOrganizationSets: true });
check("a team's own role can't manage an organisation's sets", r.status === 400 || r.status === 403, JSON.stringify(r.body));
r = await call(planner, "DELETE", `/setlists/${easter.id}`);
check("…and deletes one", r.status === 204 || r.status === 200, String(r.status));

// --- given back to a team
r = await call(boss, "PATCH", `/setlists/${service.id}`, { teamId: music.id });
check("its admin gives it back to Music", r.status === 200 && r.body.teamId === music.id && r.body.organizationId === null && r.body.editorTeams === undefined, JSON.stringify(r.body).slice(0, 300));
check("…it's Music's admin's to manage again", (await rights(lead)) === "edit+manage", await rights(lead));
check("…and others in the organisation no longer open it", (await rights(member)) === "404", await rights(member));

// --- an organisation's event's set
const event = (
  await call(boss, "POST", `/organizations/${org.id}/events`, {
    title: "Sunday service",
    date: plus(6),
    startTime: "10:00",
    durationMinutes: 120,
    timeZone: "UTC",
    hostUserId: boss.id,
    needs: [{ teamId: music.id, parts: [{ part: "DRUMS", count: 1 }] }, { teamId: youth.id }],
  })
).body;
const musicPart = (await api(boss, "GET", `/teams/${music.id}/events`)).find((one) => one.organizationEventId === event.id);
const date = (await api(boss, "GET", `/teams/${music.id}/event-dates?from=${plus(6)}&to=${plus(6)}`)).find((one) => one.eventId === musicPart?.id);
r = await call(boss, "GET", `/setlists/${date?.setlistId}`);
check(
  "an organisation's event's set is the organisation's, its first group changing it",
  r.status === 200 && r.body.organizationId === org.id && r.body.editorTeams?.[0]?.id === music.id,
  JSON.stringify({ status: r.status, organizationId: r.body?.organizationId, editorTeams: r.body?.editorTeams }),
);
check("…everyone in the organisation opens it", (await call(member, "GET", `/setlists/${date?.setlistId}`)).status === 200);

finish();
