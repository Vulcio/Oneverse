import { Logger } from "@nestjs/common";
import { PHONES_MAX, type PhoneContent, type PhonePlace, type SyncPresenting, type SyncServerMessage, type SyncStage } from "@oneverse/core";
import { countFollowers, keepFollowers } from "../phones/phone-channel.js";
import type { PhonesService } from "../phones/phones.service.js";
import { PRESENCE_MS, type Connection, type SyncHub } from "./sync-connection.js";

/** A phone pings every 15 seconds; one not heard for this long is gone (asleep, out of the room). */
const PHONE_GONE_MS = PRESENCE_MS * 3;

/**
 * The phones following sets (issue #818): connections without an account,
 * told what's shown each time it changes and nothing else. They aren't
 * members of the set - nobody sees who follows, only how many.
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

  async watch(connection: Connection, token: unknown) {
    const setId = typeof token === "string" && token.length <= 64 ? await this.phones.setOf(token) : null;
    if (!setId) return this.hub.send(connection, { type: "phone", content: { kind: "ended" }, at: {} });
    if (connection.phone?.setId !== setId && (await countFollowers(setId)) >= PHONES_MAX) return this.hub.send(connection, { type: "error", code: "full", message: "Too many phones follow this set" });
    connection.phone = { setId, token: token as string, content: null, at: null };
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

  /** The set's link was stopped, or another made: the phones of the one before are told it's over. */
  async linkChanged(setId: string) {
    const followed = this.on(setId);
    if (followed.length === 0) return;
    const token = await this.phones.tokenOf(setId);
    for (const connection of followed) {
      if (connection.phone?.token === token) continue;
      this.hub.send(connection, { type: "phone", content: { kind: "ended" }, at: {} });
      connection.phone = undefined;
      connection.socket.close(1000, "Ended");
    }
    await this.count(setId);
  }

  /** Every PRESENCE_MS: how many there are, those gone without a word dropped, links past their time ended. */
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
    const { content, at } = await this.phones.shown(setId, presenting, stage);
    if (content.kind === "quiz" && !content.code) this.starting.add(setId);
    else this.starting.delete(setId);
    // Written out once for all of them, not once each.
    const contentKey = JSON.stringify(content);
    const atKey = JSON.stringify(at);
    const whole = message(content, at);
    const moved = message(undefined, at);
    for (const connection of this.on(setId)) {
      const phone = connection.phone!;
      if (connection.socket.readyState !== connection.socket.OPEN) continue;
      if (phone.content !== contentKey) connection.socket.send(whole);
      else if (phone.at !== atKey) connection.socket.send(moved);
      phone.content = contentKey;
      phone.at = atKey;
    }
  }
}

function message(content: PhoneContent | undefined, at: PhonePlace): string {
  return JSON.stringify({ type: "phone", ...(content && { content }), at } satisfies SyncServerMessage);
}
