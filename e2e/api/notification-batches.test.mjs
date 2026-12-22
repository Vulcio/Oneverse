// A batch of notifications (issue #776): four people signed up for a cancelled date are emailed; the mail
// server refuses one address. The other three get theirs, everyone's are looked at for push, and the job tries
// again: the one left out gets it once the address works, nobody gets it twice.
import { createRequire } from "node:module";
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { startFakeSmtp } from "../lib/fake-smtp.mjs";

// The queue itself, to bring the next try forward rather than wait for it.
const { Queue } = createRequire(new URL("../../apps/api/package.json", import.meta.url))("bullmq");
const redis = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
const queue = new Queue("notifications", { connection: { host: redis.hostname, port: Number(redis.port || 6379) } });
const until = async (test, timeout = 15000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((done) => setTimeout(done, 200))) {
    const found = await test();
    if (found) return found;
  }
  return null;
};

const smtp = await startFakeSmtp();
const admin = await user("Batch admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const people = [];
for (const name of ["one", "refused", "three", "four"]) people.push(await user(`Batch ${name}`));
const emails = people.map((person) => person.email);
smtp.refused.add(emails[1]);

try {
  await api(admin, "PUT", "/admin/auth", { emailProvider: "smtp", emailFrom: "e2e@example.com", smtpHost: "127.0.0.1", smtpPort: smtp.port, smtpSecure: false });
  await api(admin, "PUT", "/admin/notifications", { emailEnabled: true });
  const team = await api(admin, "POST", "/teams", { name: `Batch ${stamp}` });
  const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const event = await api(admin, "POST", `/teams/${team.id}/events`, { title: `Batch ${stamp}`, date, startTime: "10:00", timeZone: "UTC" });
  for (const [index, person] of people.entries()) {
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('nb${index}${stamp}', '${team.id}', '${person.id}', 'MEMBER', now(), now())`);
    await api(person, "PUT", `/teams/${team.id}/events/${event.id}/dates/${date}/answer`, { answer: "AVAILABLE" });
  }
  const got = () => smtp.received.flatMap((mail) => mail.to).filter((to) => emails.includes(to));
  const cancelled = await call(admin, "PATCH", `/teams/${team.id}/events/${event.id}/dates/${date}`, { cancelled: true });
  check("the date is cancelled", cancelled.status === 200, JSON.stringify(cancelled.body));

  const ours = `"userId" in (${people.map((person) => `'${person.id}'`).join()}) and kind='EVENT_DATE_CANCELLED'`;
  const waiting = await until(async () => (await queue.getDelayed()).find((job) => job.name === "deliver" && job.attemptsMade === 1 && /1 person/.test(job.failedReason ?? "") && sql(`select count(*) from "Notification" where ${ours} and id in (${job.data.ids.map((id) => `'${id}'`).join()})`) === "4"));
  check("the other three got their email", got().toSorted().join() === emails.filter((_, index) => index !== 1).toSorted().join(), JSON.stringify(got()));
  check("the refused one was tried once", smtp.refusals.length === 1, JSON.stringify(smtp.refusals));
  check("the job waits to try again, with why", /no such user/.test(waiting?.failedReason ?? ""), String(waiting?.failedReason));
  check("everyone's were looked at for push", sql(`select count(*) from "Notification" where ${ours} and "pushedAt" is not null`) === "4");
  check("only the refused one's isn't emailed", sql(`select "userId" from "Notification" where ${ours} and "emailedAt" is null`) === people[1].id);

  smtp.refused.clear();
  await waiting?.promote();
  await until(() => got().length >= 4);
  await until(async () => (await queue.getJob(waiting?.id))?.finishedOn);
  check("tried again: the last one got theirs, nobody twice", got().toSorted().join() === emails.toSorted().join(), JSON.stringify(got()));
  check("nothing left to email", sql(`select count(*) from "Notification" where ${ours} and "emailedAt" is null`) === "0");
} finally {
  await call(admin, "DELETE", "/admin/auth/email").catch(() => {});
  await call(admin, "DELETE", "/admin/notifications").catch(() => {});
  await queue.close();
  smtp.server.close();
}
finish();
