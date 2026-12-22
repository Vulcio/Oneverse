// Invite links with a maximum number of uses (issue #789): a team's and an
// organisation's let in no more than that, however many people open one at
// the same moment, and someone already in uses none.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Invites admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const people = [];
for (let i = 1; i <= 6; i++) people.push(await user(`Invites guest ${i}`));

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
try {
  const team = await api(admin, "POST", "/teams", { name: `Invites team ${stamp}` });
  const organization = await api(admin, "POST", "/organizations", { name: `Invites church ${stamp}` });
  for (const { what, base, join, table, column, id } of [
    { what: "team", base: `/teams/${team.id}/invite-links`, join: "/teams/join/", table: "TeamMembership", column: "teamId", id: team.id },
    { what: "organisation", base: `/organizations/${organization.id}/invite-links`, join: "/organizations/join/", table: "OrganizationMembership", column: "organizationId", id: organization.id },
  ]) {
    const link = await api(admin, "POST", base, { role: "MEMBER", maxUses: 2 });
    const members = () => Number(sql(`select count(*) from "${table}" where "${column}"='${id}' and "userId"<>'${admin.id}'`));
    const answers = await Promise.all(people.map((who) => call(who, "POST", `${join}${link.token}`)));
    const joined = people.filter((_, i) => answers[i].status < 300);
    check(`six people opening the ${what}'s link for two at once: two get in`, joined.length === 2 && members() === 2, JSON.stringify({ statuses: answers.map((one) => one.status), members: members() }));
    check("…the others told it's used up", answers.filter((one) => one.status === 403 && /usage limit/.test(one.body.message)).length === 4, JSON.stringify(answers.map((one) => one.body?.message)));
    const again = joined[0] && (await call(joined[0], "POST", `${join}${link.token}`));
    check("…someone already in opens it again: still in, no error", again?.status < 300, JSON.stringify(again));
    // The same person twice at once: in once, one use.
    const open = await api(admin, "POST", base, { role: "MEMBER", maxUses: 5 });
    const late = people.find((who) => !joined.includes(who));
    const twice = await Promise.all([1, 2, 3].map(() => call(late, "POST", `${join}${open.token}`)));
    const used = (await api(admin, "GET", base)).find((one) => one.id === open.id)?.usedCount;
    check(`the same person joining the ${what} three times at once: in, one use counted`, twice.every((one) => one.status < 300) && members() === 3 && used === 1, JSON.stringify({ statuses: twice.map((one) => one.status), members: members(), used }));
  }
} finally {
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();
