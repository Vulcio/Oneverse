import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { normalizeQuizRunCode, PHONE_LINK_DAYS, phoneShown, type PhoneCredits, type PhoneLink, type PhoneLinkOpened, type SyncPresenting, type SyncStage } from "@oneverse/core";
import { randomBytes } from "node:crypto";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { screenUrl } from "../common/utils/web-apps.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { newJoinCode } from "../quizzes/join-code.js";
import { ScreensService } from "../screens/screens.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { countFollowers, endPhoneLink } from "./phone-channel.js";

/** A set's copy is read again after this long, for what no announcement says (a presentation edited, someone's access). */
const COPY_MS = 60_000;
/** One this recent isn't read again because the presenter's slides differ: it wouldn't say anything new. */
const FRESH_MS = 2_000;

type SetCopy = { songs: Awaited<ReturnType<SetlistsService["offlineCopy"]>>["songs"]; credits: PhoneCredits };

/**
 * A set followed on phones (issue #818): its link, turned on by whoever runs
 * its screens, and what a phone with it may see - only what's shown now, as
 * phoneShown() cuts it out of the set, read as whoever shared it. The phones
 * themselves are the sync server's (sync/phone-followers.ts).
 */
@Injectable()
export class PhonesService {
  private readonly logger = new Logger("Phones");
  /** The sets phones follow on this instance, as read last. */
  private readonly copies = new Map<string, { at: number; copy: Promise<SetCopy | null> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly screens: ScreensService,
    private readonly setlists: SetlistsService,
  ) {}

  async get(user: AuthenticatedUser, setId: string): Promise<{ link: PhoneLink | null }> {
    await this.screens.assertCanWatch(user, setId);
    const link = await this.working({ setlistId: setId });
    return { link: link && (await present(setId, link.code)) };
  }

  /** Turned on; already on, the same link, read from now on as whoever asks. */
  async start(user: AuthenticatedUser, setId: string): Promise<{ link: PhoneLink }> {
    await this.screens.assertCanWatch(user, setId);
    const on = await this.working({ setlistId: setId });
    if (on) {
      await this.prisma.client.setPhoneLink.updateMany({ where: { setlistId: setId }, data: { createdByUserId: user.id } });
      this.forget(setId);
      return { link: await present(setId, on.code) };
    }
    // One past its time.
    await endPhoneLink(this.prisma, setId);
    const code = await newJoinCode(this.prisma.client);
    if (!code) throw new ConflictException("No code is free: try again");
    const expiresAt = new Date(Date.now() + PHONE_LINK_DAYS * 24 * 60 * 60 * 1000);
    // Two people sharing it at once get the same link.
    await this.prisma.client.setPhoneLink.createMany({ data: [{ setlistId: setId, code, token: randomBytes(24).toString("base64url"), createdByUserId: user.id, expiresAt }], skipDuplicates: true });
    const made = await this.working({ setlistId: setId });
    if (!made) throw new ConflictException("No code is free: try again");
    return { link: await present(setId, made.code) };
  }

  async stop(user: AuthenticatedUser, setId: string): Promise<void> {
    await this.screens.assertCanWatch(user, setId);
    await endPhoneLink(this.prisma, setId);
  }

  /** What a code opens, for anyone who has it. */
  async open(typed: string): Promise<PhoneLinkOpened> {
    const link = await this.working({ code: normalizeQuizRunCode(typed) });
    if (!link) throw new NotFoundException({ code: "PHONE_LINK_NOT_FOUND", message: "Nothing is shared with this code" });
    const set = await this.prisma.client.setlist.findUniqueOrThrow({ where: { id: link.setlistId }, select: { name: true, eventDate: true, _count: { select: { eventDates: true } } } });
    return { set: { name: set.name, eventDate: set.eventDate?.toISOString().slice(0, 10) ?? null, fromEvent: set._count.eventDates > 0 }, token: link.token };
  }

  /** The set a phone's token follows; null once it's stopped. */
  async setOf(token: string): Promise<string | null> {
    return (await this.working({ token }))?.setlistId ?? null;
  }

  /** The token that follows a set now; null: none does. */
  async tokenOf(setId: string): Promise<string | null> {
    return (await this.working({ setlistId: setId }))?.token ?? null;
  }

  /** What the phones on a set show now. */
  async shown(setId: string, presenting: SyncPresenting | null, stage: SyncStage | null): Promise<Pick<ReturnType<typeof phoneShown>, "content" | "at">> {
    const cut = async () => {
      const copy = presenting ? await this.copy(setId) : null;
      const runs = copy ? await this.prisma.client.quizRun.findMany({ where: { setlistId: setId, open: true }, select: { quizId: true, code: true } }) : [];
      return phoneShown({ items: copy?.songs ?? [], credits: copy?.credits ?? {}, presenting: copy ? presenting : null, stage, quizCodes: Object.fromEntries(runs.map((run) => [run.quizId, run.code])) });
    };
    const shown = await cut();
    if (!shown.stale || Date.now() - (this.copies.get(setId)?.at ?? 0) < FRESH_MS) return shown;
    this.forget(setId);
    return cut();
  }

  /** The set changed, or no phone follows it any more: read again when it's next shown. */
  forget(setId: string) {
    this.copies.delete(setId);
  }

  private copy(setId: string): Promise<SetCopy | null> {
    const kept = this.copies.get(setId);
    if (kept && Date.now() - kept.at < COPY_MS) return kept.copy;
    const copy = this.read(setId).catch((err: unknown) => {
      this.logger.warn(`Can't read the set ${setId} for its phones: ${String(err)}`);
      return null;
    });
    this.copies.set(setId, { at: Date.now(), copy });
    return copy;
  }

  /** The set as the screens may show it, read as whoever shared it; null when they no longer can. */
  private async read(setId: string): Promise<SetCopy | null> {
    const link = await this.working({ setlistId: setId });
    const reader = link && (await this.screens.reader(link.createdByUserId));
    if (!reader) return null;
    const { songs } = await this.setlists.offlineCopy(reader, setId, { withNotes: false, passages: "screen" });
    return { songs, credits: await this.screens.credits(songs.flatMap((one) => (one.song ? [one.song.id] : []))) };
  }

  private working(where: { setlistId?: string; code?: string; token?: string }) {
    return this.prisma.client.setPhoneLink.findFirst({ where: { ...where, expiresAt: { gt: new Date() } } });
  }
}

async function present(setId: string, code: string): Promise<PhoneLink> {
  const path = `/m/${code}`;
  const base = screenUrl()?.replace(/\/$/, "") ?? "";
  return { code, url: `${base}${path}`, followers: await countFollowers(setId) };
}
