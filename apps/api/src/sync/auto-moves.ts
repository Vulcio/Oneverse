import { autoFollowing, autoNextOf, autoTiming, autoWaitsForTimer, countdownEndsAt, readAutoNext, readItemTimer, readSetMedia, setMediaLoops, type AutoRow, type SetlistItemTimer, type SyncAuto, type SyncPresenting, type SyncStage } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";
import { setItemsCut } from "./cue-items.js";

/** A set's items as its own moves need them (issue #895), in order; a song asked for (issue #621) isn't one yet. */
async function autoRows(prisma: PrismaService, setId: string): Promise<(AutoRow & { deck: boolean; unplanned: boolean })[]> {
  const items = await prisma.client.setlistItem.findMany({
    where: { setlistId: setId, kind: { not: "REQUEST" } },
    orderBy: { position: "asc" },
    select: { id: true, deckId: true, deck: { select: { setMedia: true } }, autoplay: true, autoNext: true, timer: true, unplanned: true, segment: { select: { id: true, repeats: true } } },
  });
  // One put up only for now (issue #1025) is in no segment: nothing leads to it, or on from it.
  return items.map(({ deckId, deck, ...item }) => ({ ...item, segment: item.unplanned ? null : item.segment, deck: deckId !== null, loops: setMediaLoops(readSetMedia(deck?.setMedia)), autoNext: readAutoNext(item.autoNext), timer: readItemTimer(item.timer) }));
}

/** What the set does next by itself, from what's presented; see autoTiming. `startTimer`: starts the countdown the next item waits for, as this one comes up, and gives the stage with it. */
export async function autoMove(
  prisma: PrismaService,
  setId: string,
  { presenting, before, cameUp, stage, startTimer }: { presenting: SyncPresenting; before: SyncAuto | null; cameUp: boolean; stage: () => Promise<SyncStage | null>; startTimer: (timer: SetlistItemTimer) => Promise<SyncStage | null> },
): Promise<SyncAuto | null> {
  const rows = await autoRows(prisma, setId);
  const row = rows.find((one) => one.id === presenting.itemId);
  if (!row) return null;
  const goesOn = autoNextOf(row);
  const plays = row.deck && row.autoplay;
  if (!goesOn && !plays) return null;
  const waits = autoWaitsForTimer(row);
  const following = goesOn ? autoFollowing(rows.filter((one) => !one.unplanned || one === row), row.id) : [];
  // Its own slides when their times count; the next item's, past a presentation with nothing in it.
  const cut = new Map<string, Awaited<ReturnType<typeof setItemsCut>>[number]>();
  const read = async (id: string) => {
    if (!cut.has(id)) for (const item of await setItemsCut(prisma, setId, [id])) cut.set(id, item);
    return cut.get(id)?.slides ?? null;
  };
  const slides = plays ? await read(row.id) : null;
  let next: { id: string; slides: typeof slides } | null = null;
  for (const id of following) {
    const own = await read(id);
    if (own?.length === 0) continue;
    next = { id, slides: own };
    break;
  }
  const running = waits ? (cameUp ? await startTimer(row.timer!) : await stage()) : null;
  return autoTiming({ presenting, item: { ...row, slides }, next, endsAt: countdownEndsAt(running), before, now: Date.now() });
}

/** Whether an item's countdown starts as it comes on the screens (the next one waits for it), rather than as the leader opens it. */
export async function startsOnScreens(prisma: PrismaService, setId: string, itemId: string): Promise<boolean> {
  const row = (await autoRows(prisma, setId)).find((one) => one.id === itemId);
  return !!row && autoWaitsForTimer(row);
}
