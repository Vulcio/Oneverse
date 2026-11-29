// Who leads (issues #520, #559, #605): since #605 the Host and the music
// leader are gone - each team on an event leads it through its own leading
// place (LEAD). A member of the team or its organisation, never a guest
// unless the team takes guests (a visiting speaker); a member offers to
// lead their own team's date, never another's. "Présidence" is a group on
// the organisation's event like any other, and leads its own part of it.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Org hosts admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const orgAdmin = await user("Org hosts planner");
const presider = await user("Org hosts presider");
const visitor = await user("Org hosts visitor");
const musician = await user("Org hosts musician");
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(orgAdmin, "POST", "/organizations", { name: `Hosts church ${stamp}` })).body;
  const music = (await call(orgAdmin, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true })).body;
  const presidency = (await call(orgAdmin, "POST", `/organizations/${org.id}/groups`, { name: `Présidence ${stamp}` })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omh${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    if (teamId) sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmh${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(presider, presidency.id, 1);
  join(musician, music.id, 2);
  join(visitor, null, 3);

  // A team's own event: its admins put whoever they like on its leading place.
  const own = (await call(orgAdmin, "POST", `/teams/${music.id}/events`, { title: "Rehearsal", date: plus(4), startTime: "19:00", timeZone: "UTC" })).body;
  const ownBase = `/teams/${music.id}/events/${own.id}/dates/${plus(4)}`;
  let r0 = await call(musician, "PUT", `${ownBase}/answer`, { answer: "AVAILABLE", wishes: ["LEAD"] });
  check("leading isn't a wish: one takes the place", r0.status === 400, JSON.stringify(r0.body));
  r0 = await call(orgAdmin, "POST", `${ownBase}/lineup`, { guestName: "Visiting pastor", part: "LEAD" });
  check("…never a guest, unless the team takes guests", r0.status === 400, JSON.stringify(r0.body));
  r0 = await call(orgAdmin, "POST", `${ownBase}/lineup`, { userId: visitor.id, part: "LEAD" });
  check("…someone of the team's organisation, yes", r0.status === 201, JSON.stringify(r0.body));
  await call(orgAdmin, "DELETE", `${ownBase}/lineup/${r0.body.id}`);
  r0 = await call(orgAdmin, "POST", `${ownBase}/lineup`, { userId: musician.id, part: "LEAD" });
  check("…and any member", r0.status === 201, JSON.stringify(r0.body));
  r0 = await call(orgAdmin, "PATCH", `/teams/${music.id}/events/${own.id}`, { leaders: 2, takesGuests: true });
  r0 = await call(orgAdmin, "POST", `${ownBase}/lineup`, { guestName: "Visiting pastor", guestEmail: "pastor@example.org", part: "LEAD" });
  check("a team that takes guests: a guest leads", r0.status === 201 && r0.body.guest === "external", JSON.stringify(r0.body));

  // The organisation's event: Présidence is one of its groups, with its own leading place.
  const made = (await call(orgAdmin, "POST", `/organizations/${org.id}/events`, {
    title: "Sunday",
    date: plus(3),
    startTime: "10:00",
    timeZone: "UTC",
    hostUserId: orgAdmin.id,
    needs: [
      { teamId: music.id, parts: [{ part: "DRUMS", count: 1 }] },
      { teamId: presidency.id, parts: [], leaders: 1, required: true },
    ],
  })).body;
  const events = async (teamId) => (await call(orgAdmin, "GET", `/teams/${teamId}/events`)).body.find((one) => one.organizationEventId === made.id);
  const event = await events(music.id);
  const presiding = await events(presidency.id);
  check("the organisation's event: one per group, Présidence required", !!event && presiding?.required === true && presiding.leaders === 1, JSON.stringify(presiding));
  let r = await call(presider, "POST", "/users/me/open-places", { teamId: presidency.id, eventId: presiding.id, date: plus(3), part: "LEAD" });
  check("a member of Présidence leads its part", r.status === 201 && r.body.partKey === "LEAD", `${r.status} ${JSON.stringify(r.body)}`);
  r = await call(presider, "POST", "/users/me/open-places", { teamId: music.id, eventId: event.id, date: plus(3), part: "LEAD" });
  check("…not the music group's: that one's its own members'", r.status === 400, JSON.stringify(r.body));
  r = await call(musician, "POST", "/users/me/open-places", { teamId: music.id, eventId: event.id, date: plus(3), part: "LEAD" });
  check("…who lead it", r.status === 201, JSON.stringify(r.body));
  const roles = await call(orgAdmin, "POST", `/organizations/${org.id}/roles`, { name: "Hosts", canHost: true });
  check("no role hosts any more", roles.status === 400, JSON.stringify(roles.body));
  await call(admin, "DELETE", `/admin/organizations/${org.id}`);
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
await finish();
