// AI agents at an organisation's level (issue #957): whoami lists the
// person's organisations, get_organization its groups, members (names only),
// locations and event types, get_organization_calendar its dates with every
// group's part. Its admins' agents make and change its events for several
// groups at once, cancel or move one date for all of them, and add groups;
// a member's agent can't, and an outsider's sees nothing. Each group's
// line-up stays the group's tools' (assign_part with its teamEventId).
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { connect, registerApp } from "../lib/mcp-agent.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("orgagent global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const alice = await user("orgagent alice");
const drummer = await user("orgagent drummer");
const outsider = await user("orgagent outsider");
sql(`update "User" set instruments='{DRUMS}' where id='${drummer.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = (await call(alice, "POST", "/organizations", { name: `Agent church ${stamp}` })).body;
const music = (await call(alice, "POST", `/organizations/${org.id}/groups`, { name: `Agent music ${stamp}`, usesSongverse: true, adminUserId: alice.id })).body;
await call(drummer, "POST", `/teams/join/${(await call(alice, "POST", `/teams/${music.id}/invite-links`, {})).body.token}`);

const app = await registerApp("Organisation Agent");
const WRITE = "openid profile offline_access oneverse:read oneverse:write";

// --- What's there
{
  const { client } = await connect(await app.signIn(drummer, "openid profile offline_access oneverse:read"));
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  check("allowed to read only, the agent reads organisations but can't plan them", names.includes("get_organization") && names.includes("get_organization_calendar") && !names.includes("create_organization_event") && !names.includes("create_group"), names.join(", "));
  await client.close();
}
const asAlice = await connect(await app.signIn(alice, WRITE));
const asDrummer = await connect(await app.signIn(drummer, WRITE));
const asOutsider = await connect(await app.signIn(outsider, WRITE));
const names = (await asAlice.client.listTools()).tools.map((tool) => tool.name);
check("allowed to write, it has the organisation's tools, none that delete", ["create_organization_event", "update_organization_event", "change_organization_event_date", "create_group"].every((name) => names.includes(name)) && !names.some((name) => /delete/.test(name)), names.join(", "));

const me = await asAlice.call("whoami", {});
check("whoami lists the person's organisations with their role", me.data?.organizations?.some((one) => one.id === org.id && one.role === "ADMIN"), me.text.slice(0, 400));
const theirs = await asDrummer.call("whoami", {});
check("…a member's as a member", theirs.data?.organizations?.some((one) => one.id === org.id && one.role === "MEMBER"), theirs.text.slice(0, 400));

const seen = await asDrummer.call("get_organization", { organizationId: org.id });
check("get_organization gives a member its groups and members, without emails", !seen.isError && seen.data?.groups?.some((one) => one.id === music.id) && seen.data.members?.some((one) => one.userId === alice.id && one.role === "ADMIN") && !seen.text.includes("@"), seen.text.slice(0, 500));
const notIn = await asOutsider.call("get_organization", { organizationId: org.id });
check("someone outside it gets nothing", notIn.isError && /not found/i.test(notIn.text), notIn.text);

// --- Its admins make another group, and its events
const refusedGroup = await asDrummer.call("create_group", { organizationId: org.id, name: "Not theirs to make" });
check("a member's agent can't add groups", refusedGroup.isError, refusedGroup.text);
const welcome = await asAlice.call("create_group", { organizationId: org.id, name: `Agent welcome ${stamp}` });
check("create_group adds a group that only plans, with its address", !welcome.isError && welcome.data?.id && welcome.data.url?.endsWith(`/teams/${welcome.data.id}`), welcome.text.slice(0, 300));

const first = plus(6);
const event = {
  organizationId: org.id,
  title: "Agent Sunday service",
  date: first,
  startTime: "10:00",
  timeZone: "UTC",
  repeatEveryWeeks: 1,
  needs: [
    { teamId: music.id, parts: [{ part: "DRUMS", count: 1 }], callMinutes: 60 },
    { teamId: welcome.data?.id, parts: [{ name: "Greeter", count: 2 }] },
  ],
};
const refused = await asDrummer.call("create_organization_event", event);
check("a member's agent can't make the organisation's events", refused.isError && /admin/i.test(refused.text), refused.text);
const made = await asAlice.call("create_organization_event", event);
check("create_organization_event makes a weekly event for both groups, the person its host", !made.isError && made.data?.needs?.length === 2 && made.data.host?.id === alice.id && made.data.repeat?.everyWeeks === 1, made.text.slice(0, 500));
const eventId = made.data?.id;
const musicEvent = made.data?.needs?.find((one) => one.teamId === music.id)?.teamEventId;
const onCalendar = (await call(drummer, "GET", `/teams/${music.id}/events`)).body;
check("…the music group has it on its own calendar", onCalendar.some((one) => one.id === musicEvent && one.title === "Agent Sunday service"), JSON.stringify(onCalendar).slice(0, 300));

const calendar = await asDrummer.call("get_organization_calendar", { organizationId: org.id, from: first, to: plus(14) });
const firstDate = calendar.data?.dates?.find((one) => one.eventId === eventId && one.date === first);
check("get_organization_calendar shows its dates with each group's part and address", !calendar.isError && calendar.data.dates.filter((one) => one.eventId === eventId).length === 2 && firstDate?.groups?.some((one) => one.teamEventId === musicEvent && one.url?.endsWith(`/events/${musicEvent}/${first}`)), calendar.text.slice(0, 500));

const renamed = await asAlice.call("update_organization_event", { organizationId: org.id, eventId, title: "Agent Morning service" });
check("update_organization_event renames it for every group", !renamed.isError && (await call(drummer, "GET", `/teams/${music.id}/events`)).body.some((one) => one.id === musicEvent && one.title === "Agent Morning service"), renamed.text.slice(0, 300));
check("…a member's agent can't change it", (await asDrummer.call("update_organization_event", { organizationId: org.id, eventId, title: "Mine now" })).isError);

// --- One date, for every group
const second = plus(13);
const cancelled = await asAlice.call("change_organization_event_date", { organizationId: org.id, eventId, date: second, cancelled: true });
const dates = (await call(drummer, "GET", `/teams/${music.id}/event-dates?from=${first}&to=${second}`)).body.filter((one) => one.eventId === musicEvent);
check("change_organization_event_date cancels one date for the groups, not the others", !cancelled.isError && dates.map((one) => one.cancelled).join() === "false,true", cancelled.text.slice(0, 300) + JSON.stringify(dates).slice(0, 200));
const moved = await asAlice.call("change_organization_event_date", { organizationId: org.id, eventId, date: first, moveTo: plus(7) });
const after = (await call(drummer, "GET", `/teams/${music.id}/event-dates?from=${first}&to=${plus(8)}`)).body.filter((one) => one.eventId === musicEvent && !one.cancelled).map((one) => one.date);
check("…and moves one to another day", !moved.isError && after.includes(plus(7)) && !after.includes(first), moved.text.slice(0, 300) + after.join());

// --- The group's line-up, with the group's tools
const answered = await asDrummer.call("answer_event_date", { eventId: musicEvent, date: plus(7), answer: "AVAILABLE" });
check("the drummer answers the group's date", !answered.isError, answered.text.slice(0, 300));
const assigned = await asAlice.call("assign_part", { eventId: musicEvent, date: plus(7), part: "DRUMS", userId: drummer.id });
check("the organisation's admin fills the group's line-up with assign_part", !assigned.isError && assigned.data?.lineup?.some((one) => one.userId === drummer.id), assigned.text.slice(0, 400));

await asAlice.client.close();
await asDrummer.client.close();
await asOutsider.client.close();
await call(admin, "DELETE", "/admin/organizations/settings");
finish();
