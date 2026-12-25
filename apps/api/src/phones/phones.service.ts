import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { phoneItems, phonePlace, QUIZ_RUN_CODE_ALPHABET, type PhoneCredits, type PhoneItem, type PhoneLink, type PhoneLinkOpened, type PhonePlace, type SyncPresenting, type SyncStage } from "@oneverse/core";
import { createHash, randomInt } from "node:crypto";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { screenUrl } from "../common/utils/web-apps.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ScreensService } from "../screens/screens.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { countFollowers, endPhoneLink } from "./phone-channel.js";

/** A set's copy is read again after this long, for what no announcement says (a presentation edited, someone's access). */
const COPY_MS = 60_000;
/** One this recent isn't read again because the presenter's slides differ: it wouldn't say anything new. */
const FRESH_MS = 2_000;

type Songs = Awaited<ReturnType<SetlistsService["offlineCopy"]>>["songs"];
type SetCopy = { songs: Songs; credits: PhoneCredits; pages: Map<string, PhonePage> };

/** A set as its page is sent it, written out once for everyone who has it open. */
export interface PhonePage {
  /** The same for the same words and slides. */
  key: string;
  items: PhoneItem[];
}

const EMPTY: PhonePage = { key: "empty", items: [] };
/** Letters and digits nobody mixes up, 31 of them: some 59 bits, with the opens counted per address. */
const CODE_LENGTH = 12;

/**
 * A set's public page (issues #818, #933): its link, turned on by whoever
 * edits it or runs its screens, and the set as phoneItems() makes it public,
 * read as whoever turned the link on. The phones themselves are the sync
 * server's (sync/phone-followers.ts).
 */
@Injectable()
export class PhonesService {
  private readonly logger = new Logger("Phones");
  /** The sets phones have open on this instance, as read last. */
  private readonly copies = new Map<string, { at: number; copy: Promise<SetCopy | null> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly screens: ScreensService,
    private readonly setlists: SetlistsService,
  ) {}

  async get(user: AuthenticatedUser, setId: string): Promise<{ link: PhoneLink | null }> {
    await this.screens.assertCanWatch(user, setId);
    const link = await this.prisma.client.setPhoneLink.findUnique({ where: { setlistId: setId } });
    return { link: link && (await present(setId, link.code)) };
  }

  /** Turned on; already on, the same link, read from now on as whoever asks. */
  async start(user: AuthenticatedUser, setId: string): Promise<{ link: PhoneLink }> {
    await this.screens.assertCanWatch(user, setId);
    // Two people turning it on at once get the same link.
    const { count } = await this.prisma.client.setPhoneLink.createMany({ data: [{ setlistId: setId, code: newCode(), createdByUserId: user.id }], skipDuplicates: true });
    if (count === 0) await this.prisma.client.setPhoneLink.updateMany({ where: { setlistId: setId }, data: { createdByUserId: user.id } });
    this.forget(setId);
    const { code } = await this.prisma.client.setPhoneLink.findUniqueOrThrow({ where: { setlistId: setId } });
    return { link: await present(setId, code) };
  }

  async stop(user: AuthenticatedUser, setId: string): Promise<void> {
    await this.screens.assertCanWatch(user, setId);
    await endPhoneLink(this.prisma, setId);
  }

  /** What a link opens, for anyone who has it. */
  async open(typed: string): Promise<PhoneLinkOpened> {
    const link = await this.prisma.client.setPhoneLink.findUnique({
      where: { code: cleanCode(typed) },
      select: { setlist: { select: { name: true, eventDate: true, _count: { select: { eventDates: true } } } } },
    });
    if (!link) throw new NotFoundException({ code: "PHONE_LINK_NOT_FOUND", message: "This link doesn't open anything" });
    const { name, eventDate, _count } = link.setlist;
    return { set: { name, eventDate: eventDate?.toISOString().slice(0, 10) ?? null, fromEvent: _count.eventDates > 0 } };
  }

  /** The set a code opens; null once it's turned off. */
  async setOf(code: string): Promise<string | null> {
    return (await this.prisma.client.setPhoneLink.findUnique({ where: { code: cleanCode(code) }, select: { setlistId: true } }))?.setlistId ?? null;
  }

  /** A set's page, and where what's presented is on it. */
  async shown(setId: string, presenting: SyncPresenting | null, stage: SyncStage | null): Promise<{ page: PhonePage; at: PhonePlace }> {
    const cut = async () => {
      const copy = await this.copy(setId);
      if (!copy) return { page: EMPTY, at: {}, stale: false };
      const runs = presenting ? await this.prisma.client.quizRun.findMany({ where: { setlistId: setId, open: true }, select: { quizId: true, code: true } }) : [];
      const { at, stale } = phonePlace({ items: copy.songs, presenting, stage, quizCodes: Object.fromEntries(runs.map((run) => [run.quizId, run.code])) });
      return { page: pageOf(copy, at), at, stale };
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
    const link = await this.prisma.client.setPhoneLink.findUnique({ where: { setlistId: setId } });
    const reader = link && (await this.screens.reader(link.createdByUserId));
    if (!reader) return null;
    const { songs } = await this.setlists.offlineCopy(reader, setId, { withNotes: false, passages: "screen" });
    return { songs, credits: await this.screens.credits(songs.flatMap((one) => (one.song ? [one.song.id] : []))), pages: new Map() };
  }
}

/** The set as the page shows it; again with a hidden slide while it's presented. */
function pageOf(copy: SetCopy, at: PhonePlace): PhonePage {
  const opened = at.slideId && copy.songs.some((one) => (one.deck ?? one.quiz)?.document.slides.some((slide) => slide.id === at.slideId && slide.hidden)) ? at.slideId : "";
  const made = copy.pages.get(opened);
  if (made) return made;
  const items = phoneItems(copy.songs, copy.credits, opened || undefined);
  const page = { key: createHash("sha256").update(JSON.stringify(items)).digest("base64url"), items };
  copy.pages.set(opened, page);
  return page;
}

function newCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => QUIZ_RUN_CODE_ALPHABET[randomInt(QUIZ_RUN_CODE_ALPHABET.length)]).join("");
}

/** As kept, however it's written: in small letters, with its dashes. */
function cleanCode(typed: string): string {
  return typed.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

async function present(setId: string, code: string): Promise<PhoneLink> {
  const base = screenUrl()?.replace(/\/$/, "") ?? "";
  return { url: `${base}/m/${code.toLowerCase().match(/.{1,4}/g)!.join("-")}`, followers: await countFollowers(setId) };
}
