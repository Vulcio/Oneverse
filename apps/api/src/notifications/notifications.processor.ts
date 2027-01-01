import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { announcementText, NOTIFICATIONS_KEPT_DAYS, notificationEmail, notificationPreferences, notificationPush, notificationUrl, quietHoursEnd, quietHoursOf, type AnnouncementTexts, type Messages, type NotificationData, type NotificationKind } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import en from "@oneverse/core/i18n/locales/en";
import fr from "@oneverse/core/i18n/locales/fr";
import type { Job, Queue } from "bullmq";
import { sendNotificationEmail } from "../auth/email.js";
import { JOB_WORKER_OPTIONS, NOTIFICATIONS_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { getEffectiveNotificationSettings, getPushConfigOrError, type PushConfig } from "./notification-settings.js";
import { announceNotifications, DELIVER_OPTIONS, type DeliverJob, type TestPushJob } from "./notifications.service.js";
import { pushSubject, sendPush, type PushPayload } from "./push-sender.js";
import { planShown } from "../access/plan-access.js";
import { announcementApp, announcementFrom, announcementKind, announcementRecipients } from "../announcements/announcement-recipients.js";
import type { AnnounceJob } from "../announcements/announcements.service.js";

const MESSAGES: Record<string, Messages> = { en, fr };

/** People given an announcement's notifications at a time (issue #536). */
const ANNOUNCE_BATCH = 500;

/** Where a notification leads, whole: a web address as it is, a page in its app. */
function linkOf(job: DeliverJob, app: string | null, url: string): string {
  return /^https?:\/\//.test(url) ? url : `${appUrl(job, app)}${url}`;
}

/** Old notifications deleted once a day (issue #149). */
export const CLEAN_UP_SCHEDULER_ID = "clean-up-notifications";

/** How long failing emails may hold a batch up before the rest of it waits for the next try. */
const EMAIL_FAILING_MS = 60_000;

/** How many people a batch reached, and why it didn't reach others. */
interface Delivered {
  reached: number;
  errors: string[];
}

type Rows = Awaited<ReturnType<NotificationsProcessor["load"]>>;

/** Where a notification's link goes (issue #241): Planiverse's address for its own, when it's deployed; Songverse's otherwise. */
function appUrl(job: DeliverJob, app: string | null): string {
  return app === "planiverse" && job.planiverseUrl ? job.planiverseUrl : job.webUrl;
}

/** The pages Oneverse has as Plan does (issue #948): one's calendar, a date, a series, a team, a set's running order. */
const ONEVERSE_PATHS = /^\/(calendar|events|series|teams|sets)(\/|$|[?#])/;

/**
 * Notifications sent out (issue #236), each batch made together:
 * - by email, one per person - when this server sends them (Admin >
 *   Notifications) and the person wants that kind by email, to an address
 *   they've verified;
 * - to their devices (web push), one push per person - when push is set
 *   up and they want that kind pushed; during their quiet hours, held
 *   until they end (a "push" job, delayed).
 * Each notification is marked once looked at for each, sent or not, so a
 * retried job never sends it twice: someone it couldn't email is left
 * unmarked, the others get theirs, and the job tries again (issue #776).
 * "test": a test push to someone's devices.
 * Why a push failed is kept on its device and logged (issue #237); a test
 * that reaches no device, and push that's set up but can't be used here (a
 * key this Worker can't decrypt), fail the job with the reason.
 */
@Processor(NOTIFICATIONS_QUEUE, JOB_WORKER_OPTIONS)
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async process(job: Job<DeliverJob | TestPushJob | AnnounceJob>): Promise<{ emailed: number; pushed: number } | { deleted: number } | { announced: number }> {
    if (job.name === CLEAN_UP_SCHEDULER_ID) return { deleted: await this.cleanUp() };
    if (job.name === "announce") return { announced: await this.announce(job.data as AnnounceJob) };
    if (job.name === "test") return { emailed: 0, pushed: await this.test(job.data as TestPushJob) };
    const data = job.data as DeliverJob;
    // Each on its own (issue #776): emails that fail don't hold back the pushes.
    const email = job.name === "deliver" ? await this.email(data) : { reached: 0, errors: [] };
    const push = await this.push(data, job.id);
    if (email.reached + push.reached > 0) this.logger.log(`Notifications: emailed ${email.reached}, pushed to ${push.reached} person(s)`);
    // Tried again (DELIVER_OPTIONS), for the people it didn't reach only: the others' are marked.
    const errors = [...email.errors, ...push.errors];
    if (errors.length > 0) throw new Error(`Not delivered to ${errors.length} person(s): ${[...new Set(errors)].slice(0, 3).join("; ")}`);
    return { emailed: email.reached, pushed: push.reached };
  }

  /** Old notifications deleted (issue #149): read ones after 90 days, unread ones after a year. */
  private async cleanUp(now = new Date()): Promise<number> {
    const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const { count } = await this.prisma.client.notification.deleteMany({
      where: { OR: [{ readAt: { not: null }, createdAt: { lt: ago(NOTIFICATIONS_KEPT_DAYS.read) } }, { createdAt: { lt: ago(NOTIFICATIONS_KEPT_DAYS.unread) } }] },
    });
    if (count > 0) this.logger.log(`Deleted ${count} old notification(s)`);
    return count;
  }

  /**
   * An announcement sent (issue #536): a notification for each person in its
   * audience who has none of it yet - a retried job carries on where it
   * stopped - in batches, each delivered like any other.
   */
  private async announce(job: AnnounceJob): Promise<number> {
    const announcement = await this.prisma.client.announcement.findUnique({
      where: { id: job.announcementId },
      include: { organization: { select: { name: true } }, team: { select: { name: true, usesSongverse: true } } },
    });
    // Taken back, or never sent: nothing to do.
    if (!announcement?.sentAt) return 0;
    const kind: NotificationKind = announcementKind(announcement);
    const data = { texts: announcement.texts, ...announcementFrom(announcement) } as Prisma.InputJsonValue;
    // Its teams (and the groups under them) as they are now, once.
    const recipients = await announcementRecipients(this.prisma.client, announcement);
    // Its link in English, else in its first language: each reader gets theirs (notificationUrl).
    const english = announcementText(announcement.texts as AnnouncementTexts, "en")?.url ?? null;
    const app = announcementApp(announcement);
    let made = 0;
    for (;;) {
      const users = await this.prisma.client.user.findMany({
        where: { ...recipients, notifications: { none: { announcementId: announcement.id } } },
        select: { id: true },
        orderBy: { id: "asc" },
        take: ANNOUNCE_BATCH,
      });
      if (users.length === 0) break;
      const rows = await this.prisma.client.notification.createManyAndReturn({
        data: users.map((user) => ({ userId: user.id, kind, data, url: english, app, announcementId: announcement.id })),
        select: { id: true },
      });
      made += rows.length;
      await announceNotifications(users.map((user) => user.id));
      await this.queue.add("deliver", { ids: rows.map((row) => row.id), webUrl: job.webUrl, planiverseUrl: job.planiverseUrl ?? null, oneverseUrl: job.oneverseUrl ?? null } satisfies DeliverJob, DELIVER_OPTIONS);
      if (users.length < ANNOUNCE_BATCH) break;
    }
    const total = await this.prisma.client.notification.count({ where: { announcementId: announcement.id } });
    await this.prisma.client.announcement.update({ where: { id: announcement.id }, data: { recipients: total } });
    this.logger.log(`Announcement ${announcement.id}: ${made} notification(s) made, ${total} in all`);
    return made;
  }

  private load(ids: string[], where: { emailedAt: null } | { pushedAt: null }) {
    return this.prisma.client.notification.findMany({
      where: { id: { in: ids }, ...where },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { email: true, emailVerified: true, isGlobalAdmin: true, locale: true, notificationSettings: true } } },
    });
  }

  private byUser(rows: Rows): Rows[] {
    const groups = new Map<string, Rows>();
    for (const row of rows) groups.set(row.userId, [...(groups.get(row.userId) ?? []), row]);
    return [...groups.values()];
  }

  /** Each person's email. One that fails is left to the job's next try, and the others go out (issue #776). */
  private async email(job: DeliverJob): Promise<Delivered> {
    const rows = await this.load(job.ids, { emailedAt: null });
    const { emailEnabled } = await getEffectiveNotificationSettings();
    const errors: string[] = [];
    let reached = 0;
    let failingMs = 0;
    for (const list of this.byUser(rows)) {
      // A mail server that hangs, rather than an address it refuses: the rest wait for the next try.
      if (failingMs > EMAIL_FAILING_MS) {
        errors.push("The email service doesn't answer");
        continue;
      }
      const started = Date.now();
      try {
        if (await this.emailPerson(job, list, emailEnabled)) reached += 1;
      } catch (error) {
        failingMs += Date.now() - started;
        errors.push(error instanceof Error ? error.message : String(error));
        this.logger.warn(`Notifications not emailed to user ${list[0]!.userId}: ${errors.at(-1)}`);
      }
    }
    return { reached, errors };
  }

  /** Someone's notifications of the batch in one email, if they want it; then marked. Whether one was sent. */
  private async emailPerson(job: DeliverJob, list: Rows, emailEnabled: boolean): Promise<boolean> {
    const user = list[0]!.user;
    const choices = notificationPreferences(user.notificationSettings);
    const wanted = emailEnabled && user.emailVerified ? list.filter((row) => choices[row.kind as NotificationKind]?.email) : [];
    if (wanted.length > 0) {
      const messages = MESSAGES[user.locale] ?? en;
      const email = notificationEmail(wanted.map((row) => ({ kind: row.kind as NotificationKind, data: row.data as NotificationData })), messages, user.locale);
      // One link: the first one's (they're about the same thing), else My calendar - in its app (issue #241).
      const linkFor = (row: (typeof wanted)[number]) => notificationUrl({ kind: row.kind as NotificationKind, data: row.data as NotificationData, url: row.url }, user.locale);
      const first = wanted.find((row) => linkFor(row)) ?? wanted[0]!;
      const path = linkFor(first) ?? "/calendar?of=me";
      const plans = first.app === "planiverse" && !!job.planiverseUrl;
      // Someone who runs nothing in Plan (issue #948) reads it in Oneverse, where their dates are.
      const own = plans && job.oneverseUrl && ONEVERSE_PATHS.test(path) && !(await planShown(this.prisma.client, { id: first.userId, isGlobalAdmin: user.isGlobalAdmin })) ? job.oneverseUrl : null;
      await sendNotificationEmail(user.email, {
        ...email,
        open: messages.notifications.email.open.replace("{{app}}", own || (job.oneverseUrl && path.startsWith(job.oneverseUrl)) ? "Oneverse" : plans ? "Oneverse Plan" : first.app === "slides" && first.url ? "Oneverse Slides" : "Songverse"),
        url: own ? `${own}${path}` : linkOf(job, first.app, path),
        why: messages.notifications.email.why,
        settingsUrl: `${own ?? appUrl(job, first.app)}/settings/notifications`,
      });
    }
    await this.prisma.client.notification.updateMany({ where: { id: { in: list.map((row) => row.id) } }, data: { emailedAt: new Date() } });
    return wanted.length > 0;
  }

  private async push(job: DeliverJob, jobId: string | undefined): Promise<Delivered> {
    const rows = await this.load(job.ids, { pushedAt: null });
    if (rows.length === 0) return { reached: 0, errors: [] };
    const setup = await getPushConfigOrError();
    const errors: string[] = [];
    let reached = 0;
    for (const list of this.byUser(rows)) {
      try {
        if (await this.pushPerson(job, jobId, list, setup)) reached += 1;
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    return { reached, errors };
  }

  /** Someone's notifications of the batch in one push to their devices, if they want it; then marked. Whether it reached one. */
  private async pushPerson(job: DeliverJob, jobId: string | undefined, list: Rows, { config, error }: Awaited<ReturnType<typeof getPushConfigOrError>>): Promise<boolean> {
    const user = list[0]!.user;
    const choices = notificationPreferences(user.notificationSettings);
    const wanted = config || error ? list.filter((row) => choices[row.kind as NotificationKind]?.push) : [];
    const all = wanted.length > 0 ? await this.prisma.client.pushSubscription.findMany({ where: { userId: list[0]!.userId } }) : [];
    // Its app's devices (issue #241: Planiverse's, Songverse's), or every one when they have none of that app's.
    const linkFor = (row: (typeof wanted)[number]) => notificationUrl({ kind: row.kind as NotificationKind, data: row.data as NotificationData, url: row.url }, user.locale);
    const first = wanted.find((row) => linkFor(row)) ?? wanted[0];
    const theirs = all.filter((device) => (device.app ?? null) === (first?.app ?? null));
    const devices = theirs.length > 0 ? theirs : all;
    // Set up, but this Worker can't use it: the job fails with why, these left to push once it can.
    if (devices.length > 0 && !config) throw new Error(error ?? "Push isn't set up");
    let reached = false;
    if (devices.length > 0) {
      const end = quietHoursEnd(quietHoursOf(user.notificationSettings), new Date());
      if (end) {
        // Quiet hours: held until they end, then looked at again (they may have changed).
        // Named after this job, so its next try doesn't hold them twice.
        await this.queue.add("push", { ids: list.map((row) => row.id), webUrl: job.webUrl, planiverseUrl: job.planiverseUrl ?? null, oneverseUrl: job.oneverseUrl ?? null } satisfies DeliverJob, { delay: Math.max(0, Date.parse(end) - Date.now()), jobId: `held-${jobId}-${list[0]!.id}`, ...DELIVER_OPTIONS });
        return false;
      }
      const messages = MESSAGES[user.locale] ?? en;
      const text = notificationPush(wanted.map((row) => ({ kind: row.kind as NotificationKind, data: row.data as NotificationData })), messages, user.locale);
      // The number on the app's icon (issue #407), as the bell counts it.
      const unread = await this.prisma.client.notification.count({ where: { userId: list[0]!.userId, readAt: null } });
      const sent = await this.toDevices(devices, { ...text, url: (first && linkFor(first)) ?? "/calendar?of=me", tag: wanted.length === 1 ? wanted[0]!.id : undefined, unread }, config!, job.webUrl);
      reached = sent.sent > 0;
    }
    await this.prisma.client.notification.updateMany({ where: { id: { in: list.map((row) => row.id) } }, data: { pushedAt: new Date() } });
    return reached;
  }

  /**
   * A push to each device: the ones the push service says are gone are
   * forgotten; why the others failed is kept on them and logged (a push
   * that works clears it). How many it reached, and the failures.
   */
  private async toDevices(devices: { id: string; endpoint: string; p256dh: string; auth: string }[], payload: PushPayload, config: PushConfig, webUrl: string): Promise<{ sent: number; errors: string[] }> {
    const subject = pushSubject(config, webUrl);
    let sent = 0;
    const errors: string[] = [];
    for (const device of devices) {
      const outcome = await sendPush(device, payload, config, subject);
      if (outcome.result === "gone") await this.prisma.client.pushSubscription.deleteMany({ where: { id: device.id } });
      if (outcome.result === "sent") {
        sent += 1;
        await this.prisma.client.pushSubscription.update({ where: { id: device.id }, data: { lastPushedAt: new Date(), lastError: null, lastErrorAt: null } });
      }
      if (outcome.result === "failed") {
        errors.push(outcome.error);
        this.logger.warn(`Push to device ${device.id} failed: ${outcome.error}`);
        await this.prisma.client.pushSubscription.update({ where: { id: device.id }, data: { lastError: outcome.error, lastErrorAt: new Date() } });
      }
    }
    return { sent, errors };
  }

  private async test(job: TestPushJob): Promise<number> {
    const { config, error } = await getPushConfigOrError();
    if (!config) throw new Error(error ?? "Push isn't set up");
    const user = await this.prisma.client.user.findUnique({ where: { id: job.userId }, select: { locale: true } });
    const devices = await this.prisma.client.pushSubscription.findMany({ where: { userId: job.userId } });
    const messages = MESSAGES[user?.locale ?? "en"] ?? en;
    const { sent, errors } = await this.toDevices(devices, { title: messages.notifications.testTitle, body: messages.notifications.testBody, url: "/settings/notifications", tag: "test" }, config, job.webUrl);
    // Reaching no device is a failure Admin > Background jobs shows, with why.
    if (sent === 0 && errors.length > 0) throw new Error(`The test push reached no device: ${errors.join("; ")}`);
    return sent;
  }
}

/** Registers the daily clean-up; upsertJobScheduler is idempotent, so every process registering it leaves one. */
@Injectable()
export class NotificationsScheduler implements OnModuleInit {
  constructor(@InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(CLEAN_UP_SCHEDULER_ID, { every: 24 * 60 * 60 * 1000 }, { name: CLEAN_UP_SCHEDULER_ID, opts: { removeOnComplete: 20, removeOnFail: 20 } });
  }
}
