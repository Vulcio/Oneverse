// Who may speak (issues #523, #559, #605). The Speaker role is gone: a
// "Preaching" group is one of the event's teams and leads its own part,
// taking guests - one of the admins' People, or someone without an account,
// with an email. A team that doesn't take guests leads with its own.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Speakers admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Speakers planner");
const preacher = await user("Speakers preacher");
const visitor = await user("Speakers visitor");
const musician = await user("Speakers musician");
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Speakers church ${stamp}` })).body;
  const music = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Music ${stamp}`, usesSongverse: true })).body;
  const preaching = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Preaching ${stamp}` })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('oms${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    if (teamId) sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tms${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(preacher, preaching.id, 1);
  join(musician, music.id, 2);
  join(visitor, null, 3);

  // A team's own event: its admins put anyone on a "Speaker" of its own.
  const own = (await call(planner, "POST", `/teams/${music.id}/events`, { title: "Practice", date: plus(4), startTime: "19:00", timeZone: "UTC", parts: [{ name: "Speaker", count: 1 }] })).body;
  let r = await call(planner, "POST", `/teams/${music.id}/events/${own.id}/dates/${plus(4)}/lineup`, { userId: musician.id, part: "name:speaker" });
  check("a team's own event: a member speaks", r.status === 201, JSON.stringify(r.body));

  // The organisation's event: Preaching is one of its teams, and takes guests to lead it (issue #605).
  const made = (await call(planner, "POST", `/organizations/${org.id}/events`, {
    title: "Sunday",
    date: plus(3),
    startTime: "10:00",
    timeZone: "UTC",
    hostUserId: planner.id,
    needs: [
      { teamId: music.id, parts: [{ part: "DRUMS", count: 1 }] },
      { teamId: preaching.id, parts: [], leaders: 3, takesGuests: true },
    ],
  })).body;
  const eventOf = async (teamId) => (await call(planner, "GET", `/teams/${teamId}/events`)).body.find((one) => one.organizationEventId === made.id);
  const event = await eventOf(music.id);
  const preach = await eventOf(preaching.id);
  check("Preaching's part: three leaders, guests too", preach?.leaders === 3 && preach.takesGuests === true, JSON.stringify(preach));
  const base = `/teams/${music.id}/events/${event.id}/dates/${plus(3)}`;
  const preachBase = `/teams/${preaching.id}/events/${preach.id}/dates/${plus(3)}`;
  r = await call(planner, "POST", `${preachBase}/lineup`, { userId: preacher.id, part: "LEAD" });
  check("a member of Preaching speaks", r.status === 201, JSON.stringify(r.body));
  r = await call(planner, "POST", `${preachBase}/lineup`, { guestName: "Pastor Jean", part: "LEAD" });
  check("a speaker without an account: not without an email", r.status === 400 && r.body.message.join().includes("guestEmail"), JSON.stringify(r.body));
  r = await call(planner, "POST", `${preachBase}/lineup`, { guestName: "Pastor Jean", guestEmail: "Jean@Example.org", part: "LEAD" });
  check("…but a guest from outside, without an account, with an email, does", r.status === 201 && r.body.guest === "external" && r.body.guestEmail === "jean@example.org", JSON.stringify(r.body));
  r = await call(planner, "POST", `${base}/lineup`, { guestName: "Someone", guestEmail: "someone@example.org", part: "DRUMS" });
  check("any guest without an account comes with an email", r.status === 201 && r.body.guestEmail === "someone@example.org", JSON.stringify(r.body));
  join(musician, preaching.id, 4);
  const seen = async (who) => (await call(who, "GET", `/teams/${preaching.id}/event-dates?from=${plus(3)}&to=${plus(3)}`)).body.find((one) => one.eventId === preach.id).lineup.find((place) => place.displayName === "Pastor Jean");
  check("the team's admins see the speaker's email", (await seen(planner))?.guestEmail === "jean@example.org");
  check("…its members don't", (await seen(musician))?.guestEmail === null, JSON.stringify(await seen(musician)));
  r = await call(planner, "POST", `${base}/lineup`, { guestName: "Pastor Jean", guestEmail: "jean@example.org", part: "LEAD" });
  check("a team that doesn't take guests: its leaders are its own", r.status === 400, JSON.stringify(r.body));
  r = await call(planner, "POST", `${base}/lineup`, { guestName: "Someone else", part: "DRUMS" });
  check("other parts: a guest by name alone, no", r.status === 400 && r.body.message.join().includes("guestEmail"), JSON.stringify(r.body));
  // An organisation's event (issues #523, #578): it can go without a set - a meeting.
  const meeting = (await call(planner, "POST", `/organizations/${org.id}/events`, { title: "Members' meeting", date: plus(5), startTime: "19:00", timeZone: "UTC", hostUserId: planner.id, withSet: false, needs: [{ teamId: music.id }] })).body;
  check("an organisation's event without a set", meeting.withSet === false, JSON.stringify(meeting));
  let dates = (await call(planner, "GET", `/teams/${music.id}/event-dates?from=${plus(5)}&to=${plus(5)}`)).body;
  check("…its date has none", dates.length === 1 && dates[0].setlistId === null && dates[0].withSet === false, JSON.stringify(dates));
  r = await call(planner, "PATCH", `/organizations/${org.id}/events/${meeting.id}`, { withSet: true });
  dates = (await call(planner, "GET", `/teams/${music.id}/event-dates?from=${plus(5)}&to=${plus(5)}`)).body;
  check("…and gets one when the event says so", r.status === 200 && !!dates[0].setlistId, JSON.stringify(dates));
  await call(admin, "DELETE", `/admin/organizations/${org.id}`);
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
await finish();
