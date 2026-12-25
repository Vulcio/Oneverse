import { Logger } from "@nestjs/common";
import { phoneChanges, PHONES_MAX, type SyncPresenting, type SyncServerMessage, type SyncStage } from "@oneverse/core";
import { countFollowers, keepFollowers } from "../phones/phone-channel.js";
import type { PhonePage, PhonesService } from "../phones/phones.service.js";
import { PRESENCE_MS, type Connection, type SyncHub } from "./sync-connection.js";

/** A phone pings every 15 seconds; one not heard for this long is gone (asleep, out of the room). */
const PHONE_GONE_MS = PRESENCE_MS * 3;

/**
 * The phones with a set's public page open (issues #818, #933): connections
 * without an account, sent the set, then where what's presented is on it.
 * They aren't members of the set - nobody sees who they are, only how many.
 */
export class PhoneFollowers {
  private readonly logger = new Logger("Phones");
  /** Each set's sends, one after another, and those waiting to start (as SetSessions.queueBroadcast). */
  private readonly sends = new Map<string, Promise<void>>();
  private readonly waiting = new Set<string>();
  /** The sets showing a quiz whose code isn't known yet: it's starting. */
  private readonly starting = new Set<string>();
  /** The sets this instance said it has phones on. */
  private counted = new Set<string>();

  constructor(
    private readonly hub: SyncHub,
    private readonly phones: PhonesService,
    /** What the set's screens show now. */
    private readonly showing: (setId: string) => Promise<{ presenting: SyncPresenting | null; stage: SyncStage | null }>,
  ) {}

  async watch(connection: Connection, code: unknown) {
    const setId = typeof code === "string" && code.length <= 64 ? await this.phones.setOf(code) : null;
    if (!setId) return this.hub.send(connection, { type: "phone", at: {}, ended: true });
    if (connection.phone?.setId !== setId && (await countFollowers(setId)) >= PHONES_MAX) return this.hub.send(connection, { type: "error", code: "full", message: "Too many phones follow this set" });
    connection.phone = { setId, code: code as string, page: null, at: null };
    await this.count(setId);
    await this.changed(setId);
  }

  /** Its socket closed. */
  async left(connection: Connection) {
    if (connection.phone) await this.count(connection.phone.setId);
  }

  /** What's shown, or the set, may have changed. */
  changed(setId: string): Promise<void> {
    const before = this.sends.get(setId) ?? Promise.resolve();
    if (this.waiting.has(setId)) return before;
    if (this.on(setId).length === 0) return Promise.resolve();
    this.waiting.add(setId);
    const next = before
      .then(() => {
        this.waiting.delete(setId);
        return this.sendShown(setId);
      })
      .catch((err: unknown) => this.logger.error(`Can't send ${setId} to its phones: ${String(err)}`))
      .finally(() => {
        if (this.sends.get(setId) === next) this.sends.delete(setId);
      });
    this.sends.set(setId, next);
    return next;
  }

  /** The set itself changed: read again. */
  setChanged(setId: string) {
    this.phones.forget(setId);
    void this.changed(setId);
  }

  /** One of the set's quizzes changed: only its starting matters here, its phones follow the run themselves. */
  quizChanged(setId: string) {
    if (this.starting.has(setId)) void this.changed(setId);
  }

  /** The set's link was turned off, or another made: the phones of the one before are told. */
  async linkChanged(setId: string) {
    const followed = this.on(setId);
    if (followed.length === 0) return;
    const ended = new Set<string>();
    for (const code of new Set(followed.map((one) => one.phone!.code))) if ((await this.phones.setOf(code)) !== setId) ended.add(code);
    for (const connection of followed) {
      if (!connection.phone || !ended.has(connection.phone.code)) continue;
      this.hub.send(connection, { type: "phone", at: {}, ended: true });
      connection.phone = undefined;
      connection.socket.close(1000, "Ended");
    }
    await this.count(setId);
  }

  /** Every PRESENCE_MS: how many there are, those gone without a word dropped, and what no announcement said (a song or a presentation edited). */
  async keep() {
    const now = Date.now();
    const sets = new Set(this.counted);
    for (const connection of this.hub.connections()) {
      if (!connection.phone) continue;
      sets.add(connection.phone.setId);
      if (now - connection.lastMessageAt > PHONE_GONE_MS) connection.socket.terminate();
    }
    for (const setId of sets) {
      await this.linkChanged(setId);
      await this.count(setId);
      void this.changed(setId);
    }
  }

  private on(setId: string): Connection[] {
    return [...this.hub.connections()].filter((connection) => connection.phone?.setId === setId);
  }

  private async count(setId: string) {
    const count = this.on(setId).length;
    if (count > 0) this.counted.add(setId);
    else {
      this.counted.delete(setId);
      this.starting.delete(setId);
      this.phones.forget(setId);
    }
    await keepFollowers(setId, this.hub.instance, count).catch(() => undefined);
  }

  private async sendShown(setId: string) {
    const { presenting, stage } = await this.showing(setId);
    const { page, at } = await this.phones.shown(setId, presenting, stage);
    if (at.quiz && !at.quiz.code) this.starting.add(setId);
    else this.starting.delete(setId);
    // Written out once for all of them, not once each.
    const atKey = JSON.stringify(at);
    const message = (more: Pick<Extract<SyncServerMessage, { type: "phone" }>, "items" | "changes">) => JSON.stringify({ type: "phone", ...more, at } satisfies SyncServerMessage);
    const moved = message({});
    const whole = message({ items: page.items });
    const changed = new Map<string, string>();
    const since = (before: PhonePage | null) => {
      if (!before) return whole;
      if (!changed.has(before.key)) changed.set(before.key, message({ changes: phoneChanges(before.items, page.items) }));
      return changed.get(before.key)!;
    };
    for (const connection of this.on(setId)) {
      const phone = connection.phone!;
      if (connection.socket.readyState !== connection.socket.OPEN) continue;
      if (phone.page?.key !== page.key) connection.socket.send(since(phone.page));
      else if (phone.at !== atKey) connection.socket.send(moved);
      phone.page = page;
      phone.at = atKey;
    }
  }
}
