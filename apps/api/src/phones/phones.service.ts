import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { phoneItems, phonePlace, phoneShownKey, QUIZ_RUN_CODE_ALPHABET, type PhoneCredits, type PhoneItem, type PhoneLink, type PhoneLinkOpened, type PhonePlace, type SyncPresenting, type SyncStage, type UpdatePhoneLinkRequest } from "@oneverse/core";
import { createHash, randomInt } from "node:crypto";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { redis } from "../jobs/redis.js";
import { screenUrl } from "../common/utils/web-apps.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ScreensService } from "../screens/screens.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { countFollowers, endPhoneLink, PHONES_CHANNEL, readShown } from "./phone-channel.js";

/** A set's copy is read again after this long, for what no announcement says (a presentation edited, someone's access). */
const COPY_MS = 60_000;
/** One this recent isn't read again because the presenter's slides differ: it wouldn't say anything new. */
const FRESH_MS = 2_000;

type Songs = Awaited<ReturnType<SetlistsService["offlineCopy"]>>["songs"];
type SetCopy = { readAhead: boolean; songs: Songs; credits: PhoneCredits; pages: Map<string, PhonePage> };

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
    return { link: link && (await present(link)) };
  }

  /** Turned on; already on, the same link, read from now on as whoever asks. */
  async start(user: AuthenticatedUser, setId: string): Promise<{ link: PhoneLink }> {
    await this.screens.assertCanWatch(user, setId);
    // Two people turning it on at once get the same link.
    const { count } = await this.prisma.client.setPhoneLink.createMany({ data: [{ setlistId: setId, code: newCode(), createdByUserId: user.id }], skipDuplicates: true });
    if (count === 0) await this.prisma.client.setPhoneLink.updateMany({ where: { setlistId: setId }, data: { createdByUserId: user.id } });
    this.forget(setId);
    return { link: await present(await this.prisma.client.setPhoneLink.findUniqueOrThrow({ where: { setlistId: setId } })) };
  }

  /** Whether people read ahead of what's presented (issue #937): its phones are told at once. */
  async update(user: AuthenticatedUser, setId: string, { readAhead }: UpdatePhoneLinkRequest): Promise<{ link: PhoneLink }> {
    await this.screens.assertCanWatch(user, setId);
    const [link] = await this.prisma.client.setPhoneLink.updateManyAndReturn({ where: { setlistId: setId }, data: { readAhead } });
    if (!link) throw new NotFoundException({ code: "PHONE_LINK_NOT_FOUND", message: "This set has no public link" });
    await redis().publish(PHONES_CHANNEL, setId);
    return { link: await present(link) };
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

  /** A set's page, and where what's presented is on it: while something is, only what's been presented so far, unless its link lets people read ahead. */
  async shown(setId: string, presenting: SyncPresenting | null, stage: SyncStage | null): Promise<{ page: PhonePage; at: PhonePlace }> {
    const cut = async () => {
      const copy = await this.copy(setId);
      if (!copy) return { page: EMPTY, at: {}, stale: false };
      const runs = presenting ? await this.prisma.client.quizRun.findMany({ where: { setlistId: setId, open: true }, select: { quizId: true, code: true } }) : [];
      const { at, stale } = phonePlace({ items: copy.songs, presenting, stage, quizCodes: Object.fromEntries(runs.map((run) => [run.quizId, run.code])) });
      const opened = hiddenSlide(copy, at);
      const whole = pageOf(copy, opened);
      if (!presenting || copy.readAhead) return { page: whole, at, stale };
      // Of slides that aren't those the presenter has, only the item is known.
      const now = at.itemId ? [phoneShownKey(at.itemId, stale ? -1 : presenting.slide)] : [];
      const page = pageOf(copy, opened, [...new Set([...(await readShown(setId)), ...now])].sort());
      return { page, at: page.key === whole.key ? at : { ...at, rest: true as const }, stale };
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
    return { readAhead: link.readAhead, songs, credits: await this.screens.credits(songs.flatMap((one) => (one.song ? [one.song.id] : []))), pages: new Map() };
  }
}

/** The hidden slide being presented, if it's one. */
function hiddenSlide(copy: SetCopy, at: PhonePlace): string | undefined {
  return at.slideId && copy.songs.some((one) => (one.deck ?? one.quiz)?.document.slides.some((slide) => slide.id === at.slideId && slide.hidden)) ? at.slideId : undefined;
}

/** The set as the page shows it, with a hidden slide while it's presented; `shown`: only what's been presented. Written out once. */
function pageOf(copy: SetCopy, openedSlide: string | undefined, shown?: string[]): PhonePage {
  const which = JSON.stringify([openedSlide, shown]);
  const made = copy.pages.get(which);
  if (made) return made;
  const items = phoneItems(copy.songs, copy.credits, { openedSlide, shown: shown && new Set(shown) });
  const page = { key: createHash("sha256").update(JSON.stringify(items)).digest("base64url"), items };
  copy.pages.set(which, page);
  return page;
}

function newCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => QUIZ_RUN_CODE_ALPHABET[randomInt(QUIZ_RUN_CODE_ALPHABET.length)]).join("");
}

/** As kept, however it's written: in small letters, with its dashes. */
function cleanCode(typed: string): string {
  return typed.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

async function present({ setlistId, code, readAhead }: { setlistId: string; code: string; readAhead: boolean }): Promise<PhoneLink> {
  const base = screenUrl()?.replace(/\/$/, "") ?? "";
  return { url: `${base}/m/${code.toLowerCase().match(/.{1,4}/g)!.join("-")}`, followers: await countFollowers(setlistId), readAhead };
}
