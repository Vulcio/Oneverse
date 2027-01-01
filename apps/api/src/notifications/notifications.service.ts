import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ANNOUNCEMENT_KINDS, isPushEndpoint, TASK_NOTIFICATION_KINDS, type BackgroundTaskKind, notificationPreferences, quietHoursOf, withNotificationChanges, type CreatePushSubscriptionRequest, type NotificationData, type NotificationKind, type UpdateNotificationPreferencesRequest } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import type { Queue } from "bullmq";
import { NOTIFICATIONS_QUEUE } from "../jobs/jobs.constants.js";
import { planiverseUrl, songverseUrl, webAddresses } from "../common/utils/web-apps.js";
import { redis } from "../jobs/redis.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { getEffectiveNotificationSettings, getPushConfig, pushTestOrigins } from "./notification-settings.js";

/** A batch of notifications to send by email (and later push): the ones made together. */
export interface DeliverJob {
  ids: string[];
  /** The web apps' addresses, for the links in emails: the API knows them, the Worker may not. */
  webUrl: string;
  /** Planiverse's (issue #241), when it's deployed; jobs queued before it have none. */
  planiverseUrl?: string | null;
  /** Oneverse's (issue #948): where an email of Plan's opens for someone who doesn't have Plan. */
  oneverseUrl?: string | null;
}

/** A batch it didn't reach everyone with is tried again for the others (issue #776): after 30 s, then 1, 2 and 4 minutes. */
export const DELIVER_OPTIONS = { attempts: 5, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 100, removeOnFail: 100 };

/** The web app a notification is about (issue #241): Planiverse's, Oneverse Slides' (issue #921, its `url` whole), or null for Songverse. */
export type NotificationApp = "planiverse" | "slides" | null;

/** A test push to someone's devices. */
export interface TestPushJob {
  userId: string;
  webUrl: string;
}

/** The most devices someone turns notifications on for. */
const MAX_DEVICES = 20;

/** One notification for someone: its kind, details and where it leads. */
export interface NotificationInput {
  userId: string;
  kind: NotificationKind;
  data: NotificationData;
  url?: string | null;
  /** The team it's about: a group that only plans makes it Planiverse's (issue #241). */
  teamId?: string;
  /** Planiverse's whatever its team (an organisation's event). */
  app?: NotificationApp;
}

/** A background task that's over (issue #1098). */
export interface TaskOver {
  kind: BackgroundTaskKind;
  /** What it was about: a song's title, a songbook's or a file's name. */
  subject: string;
  failed?: boolean;
  /** Why it failed, or what to know. */
  note?: string | null;
  /** Of several: how many it did, and couldn't. */
  counts?: { done: number; failed: number };
  /** A path of Songverse's, or a whole address. */
  url: string | null;
  app?: NotificationApp;
}

/** How long a page has to say a finished task in a toast before it goes to one's devices (issue #1098). */
const TOAST_FIRST_MS = 20_000;

/**
 * What Songverse tells people (issue #236). A notification is stored as its
 * kind and details; each client puts it into words in the reader's language
 * (`notificationText` in @oneverse/core). Each person reads theirs, newest
 * first, and marks them read. Each batch made together is then sent by
 * email, as each person chooses, by the notifications job - never inside
 * the request.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue,
  ) {}

  /** Notifications sent: one each, to everyone but `except` (who made the change). */
  async notify(notifications: NotificationInput[], except: string | null = null, delay = 0): Promise<number> {
    const sent = notifications.filter((one) => one.userId !== except);
    if (sent.length === 0) return 0;
    const teamIds = [...new Set(sent.flatMap((one) => (one.teamId && !one.app ? [one.teamId] : [])))];
    const planning = new Set(
      teamIds.length > 0 ? (await this.prisma.client.team.findMany({ where: { id: { in: teamIds }, usesSongverse: false }, select: { id: true } })).map((team) => team.id) : [],
    );
    const appOf = (one: NotificationInput): NotificationApp => one.app ?? (one.teamId && planning.has(one.teamId) ? "planiverse" : null);
    const rows = await this.prisma.client.notification.createManyAndReturn({
      data: sent.map((one) => ({ userId: one.userId, kind: one.kind, data: one.data as Prisma.InputJsonValue, url: one.url ?? null, app: appOf(one) })),
      select: { id: true },
    });
    // Their bells, live (issue #27).
    await announceNotifications([...new Set(sent.map((one) => one.userId))]);
    // Already in the bell; the email can wait for the queue, but a queue that's down mustn't fail the change.
    const addresses = await webAddresses();
    await this.queue.add("deliver", { ids: rows.map((row) => row.id), webUrl: addresses.songverse, planiverseUrl: addresses.planiverse, oneverseUrl: addresses.oneverse } satisfies DeliverJob, { ...DELIVER_OPTIONS, delay }).catch((error: unknown) => {
      this.logger.warn(`Notifications not queued for email: ${error instanceof Error ? error.message : String(error)}`);
    });
    return sent.length;
  }

  /**
   * A background task is over (issue #1098): whoever started it is told, by
   * a toast where they are, else on their devices a little later. Never
   * fails the task: what it made is in.
   */
  async taskOver(userId: string | null, task: TaskOver): Promise<void> {
    if (!userId) return;
    const data: NotificationData = { task: task.kind, subject: task.subject, ...task.counts, ...(task.note && { note: task.note.slice(0, 300) }) };
    await this.notify([{ userId, kind: task.failed ? "TASK_FAILED" : "TASK_DONE", data, url: task.url, app: task.app }], null, TOAST_FIRST_MS).catch((error: unknown) => {
      this.logger.warn(`Not told that ${task.kind} is over: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /** Finished tasks no page has said yet, oldest first: today's, unread. */
  async tasksToToast(userId: string) {
    const rows = await this.prisma.client.notification.findMany({
      where: { userId, kind: { in: [...TASK_NOTIFICATION_KINDS] }, readAt: null, toastedAt: null, createdAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      orderBy: { createdAt: "asc" },
      take: 20,
    });
    return rows.map((row) => this.summary(row));
  }

  /** A page says these in a toast: each for one page only, and no longer for their devices or an email. */
  async toasted(userId: string, ids: string[]): Promise<{ ids: string[] }> {
    const now = new Date();
    const taken = await this.prisma.client.notification.updateManyAndReturn({ where: { userId, id: { in: ids }, kind: { in: [...TASK_NOTIFICATION_KINDS] }, toastedAt: null }, data: { toastedAt: now }, select: { id: true } });
    const mine = taken.map((row) => row.id);
    await this.prisma.client.notification.updateMany({ where: { id: { in: mine }, pushedAt: null }, data: { pushedAt: now } });
    await this.prisma.client.notification.updateMany({ where: { id: { in: mine }, emailedAt: null }, data: { emailedAt: now } });
    return { ids: mine };
  }

  private summary(row: { id: string; kind: string; data: Prisma.JsonValue; url: string | null; readAt: Date | null; createdAt: Date }) {
    return { id: row.id, kind: row.kind, data: row.data, url: row.url, read: !!row.readAt, createdAt: row.createdAt.toISOString() };
  }

  /** Someone's notifications, newest first: `limit` of them after `before` (the last one shown), and how many are unread. */
  async list(userId: string, before?: string, limit = 30, announcements = false) {
    const cursor = before ? await this.prisma.client.notification.findFirst({ where: { id: before, userId }, select: { createdAt: true, id: true } }) : null;
    const rows = await this.prisma.client.notification.findMany({
      // Only announcements (issue #536): Oneverse's home shows them as news (issue #538).
      where: { userId, ...(announcements ? { kind: { in: [...ANNOUNCEMENT_KINDS] } } : {}), ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    const items = rows.slice(0, limit);
    const [answers, invitationAnswers] = await Promise.all([this.connectionAnswers(items), this.invitationAnswers(userId, items)]);
    return {
      items: items.map((row) => {
        const item = this.summary(row);
        const connectionId = row.kind === "CONNECTION_REQUESTED" ? (row.data as NotificationData | null)?.connectionId : undefined;
        const answer = connectionId ? (answers.get(connectionId) ?? "gone") : undefined;
        if (answer && answer !== "waiting") return { ...item, data: { ...(row.data as object), connectionAnswer: answer } };
        const invitationId = row.kind === "TEAM_INVITED" ? (row.data as NotificationData | null)?.invitationId : undefined;
        const invitationAnswer = invitationId ? invitationAnswers.get(invitationId) : undefined;
        return invitationAnswer && invitationAnswer !== "waiting" ? { ...item, data: { ...(row.data as object), invitationAnswer } } : item;
      }),
      more: rows.length > limit,
      unread: await this.unread(userId),
    };
  }

  /**
   * How each request to connect among these was answered (issue #657), read from the request itself, so a
   * notification shows it wherever it was answered - on People, on another device - however old it is.
   * A request no longer there (withdrawn, or the connection removed since) is "gone".
   */
  private async connectionAnswers(rows: { kind: string; data: Prisma.JsonValue }[]) {
    const ids = rows.flatMap((row) => {
      const id = row.kind === "CONNECTION_REQUESTED" ? (row.data as NotificationData | null)?.connectionId : undefined;
      return typeof id === "string" ? [id] : [];
    });
    const answers = new Map<string, "waiting" | "accepted" | "declined">();
    if (ids.length === 0) return answers;
    const connections = await this.prisma.client.connection.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    for (const connection of connections) answers.set(connection.id, connection.status === "PENDING" ? "waiting" : connection.status === "ACCEPTED" ? "accepted" : "declined");
    return answers;
  }

  /**
   * How each team one was added to among these was answered (issue #766), the same way: waiting, declined,
   * or - the invitation gone - accepted if they're in the team, else gone (taken back).
   */
  private async invitationAnswers(userId: string, rows: { kind: string; data: Prisma.JsonValue }[]) {
    const asked = rows.flatMap((row) => {
      const data = row.kind === "TEAM_INVITED" ? (row.data as NotificationData | null) : null;
      return typeof data?.invitationId === "string" ? [{ id: data.invitationId, teamId: data.teamId ?? null }] : [];
    });
    const answers = new Map<string, "waiting" | "accepted" | "declined" | "gone">();
    if (asked.length === 0) return answers;
    const [invitations, memberships] = await Promise.all([
      this.prisma.client.teamMemberInvitation.findMany({ where: { id: { in: asked.map((one) => one.id) } }, select: { id: true, status: true } }),
      this.prisma.client.teamMembership.findMany({ where: { userId, teamId: { in: asked.flatMap((one) => (one.teamId ? [one.teamId] : [])) } }, select: { teamId: true } }),
    ]);
    const status = new Map(invitations.map((one) => [one.id, one.status]));
    const inTeams = new Set(memberships.map((one) => one.teamId));
    for (const one of asked) {
      const now = status.get(one.id);
      answers.set(one.id, now === "PENDING" ? "waiting" : now === "DECLINED" ? "declined" : one.teamId && inTeams.has(one.teamId) ? "accepted" : "gone");
    }
    return answers;
  }

  async unread(userId: string): Promise<number> {
    return this.prisma.client.notification.count({ where: { userId, readAt: null } });
  }

  /** These notifications, or all of them, marked read. */
  async markRead(userId: string, ids?: string[]): Promise<{ unread: number }> {
    await this.prisma.client.notification.updateMany({ where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    // Their other tabs' bells.
    await announceNotifications([userId]);
    return { unread: await this.unread(userId) };
  }

  /** One's choices of how each kind reaches them and their quiet hours; whether this server emails, and pushes (with its public key, to subscribe). */
  async preferences(userId: string) {
    const db = this.prisma.client;
    const user = await db.user.findUnique({ where: { id: userId }, select: { notificationSettings: true, isGlobalAdmin: true } });
    // Which sections to show (issue #540): "Teams you run" to those who run one.
    const [{ emailEnabled }, push, teams, organizations] = await Promise.all([
      getEffectiveNotificationSettings(),
      getPushConfig(),
      db.teamMembership.count({ where: { userId, role: "ADMIN" } }),
      db.organizationMembership.count({ where: { userId, role: "ADMIN" } }),
    ]);
    return {
      kinds: notificationPreferences(user?.notificationSettings),
      quiet: quietHoursOf(user?.notificationSettings),
      emailAvailable: emailEnabled,
      pushKey: push?.publicKey ?? null,
      runsTeams: teams + organizations > 0,
      serverAdmin: !!user?.isGlobalAdmin,
    };
  }

  /** Choices changed: what's left out stays as it was; quiet hours null: none. */
  async updatePreferences(userId: string, dto: UpdateNotificationPreferencesRequest) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { notificationSettings: true } });
    const stored = user?.notificationSettings;
    const quiet = dto.quiet === undefined ? quietHoursOf(stored) : dto.quiet;
    const next = { ...withNotificationChanges(stored, dto.kinds ?? {}), quiet };
    await this.prisma.client.user.update({ where: { id: userId }, data: { notificationSettings: next as unknown as Prisma.InputJsonValue } });
    return this.preferences(userId);
  }

  /** The devices one turned notifications on for, newest first. */
  async devices(userId: string) {
    const rows = await this.prisma.client.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
    return rows.map((row) => ({ id: row.id, endpoint: row.endpoint, label: row.label, createdAt: row.createdAt.toISOString(), lastPushedAt: row.lastPushedAt?.toISOString() ?? null, lastError: row.lastError, lastErrorAt: row.lastErrorAt?.toISOString() ?? null }));
  }

  /**
   * A device turned on: its browser's subscription, kept for this person (a
   * browser someone else used before moves over) - and the web app it was
   * turned on in, by the page's origin (issue #241): Planiverse's pushes go
   * to its devices first.
   */
  async addDevice(userId: string, dto: CreatePushSubscriptionRequest, origin?: string) {
    if (!(await getPushConfig())) throw new BadRequestException(["This server doesn't send notifications to devices"]);
    if (!isPushEndpoint(dto.endpoint, pushTestOrigins())) throw new BadRequestException(["endpoint must be a push service's address"]);
    const existing = await this.prisma.client.pushSubscription.findUnique({ where: { endpoint: dto.endpoint } });
    if (!existing || existing.userId !== userId) {
      const count = await this.prisma.client.pushSubscription.count({ where: { userId } });
      if (count >= MAX_DEVICES) throw new BadRequestException([`You can turn on notifications for ${MAX_DEVICES} devices at most: remove one first`]);
    }
    const planiverse = planiverseUrl();
    const app = planiverse && origin === new URL(planiverse).origin ? "planiverse" : null;
    const data = { userId, p256dh: dto.keys.p256dh, auth: dto.keys.auth, label: dto.label || null, app };
    const row = await this.prisma.client.pushSubscription.upsert({ where: { endpoint: dto.endpoint }, create: { endpoint: dto.endpoint, ...data }, update: data });
    return { id: row.id, endpoint: row.endpoint, label: row.label, createdAt: row.createdAt.toISOString(), lastPushedAt: row.lastPushedAt?.toISOString() ?? null, lastError: row.lastError, lastErrorAt: row.lastErrorAt?.toISOString() ?? null };
  }

  async removeDevice(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.client.pushSubscription.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException("Device not found");
  }

  /** A test notification to all one's devices, sent by the job, quiet hours or not. */
  async testPush(userId: string): Promise<void> {
    if (!(await getPushConfig())) throw new BadRequestException(["This server doesn't send notifications to devices"]);
    if ((await this.prisma.client.pushSubscription.count({ where: { userId } })) === 0) throw new BadRequestException(["Turn on notifications on a device first"]);
    await this.queue.add("test", { userId, webUrl: songverseUrl() } satisfies TestPushJob, { removeOnComplete: 100, removeOnFail: 100 });
  }
}

/** Where someone's notifications changing is announced (issue #27): SyncServer tells their connections, whose bells read the count again. */
export const NOTIFICATIONS_CHANNEL = "songverse:notifications:changed";

/** A Redis that's down mustn't fail what changed them. */
export async function announceNotifications(userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  await redis()
    .publish(NOTIFICATIONS_CHANNEL, JSON.stringify(userIds))
    .catch(() => undefined);
}
