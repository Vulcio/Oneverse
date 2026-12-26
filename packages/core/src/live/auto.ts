import type { SetAutoNext, SetlistItemTimer } from "../requests/sets.js";
import { slideKey, stepSlide, type ScreenSlide } from "../screens/index.js";
import { playbackOn } from "../sync/playback.js";
import { stageTimers, SYNC_MAIN_TIMER, type SyncAuto, type SyncPresenting, type SyncStage } from "../sync/index.js";

/**
 * A set that moves on by itself (issue #895), pure: what the server keeps
 * beside what's presented (`SyncAuto`), so the next slide or item comes at a
 * server time whatever device is open. A presentation plays by its slides'
 * own times (Slides' "After a time") unless its autoplay is off; an item
 * starts the next one after a time or once it's finished; a segment that
 * repeats goes back to its first item. Someone moving the screens wins: it's
 * worked out again from what they show.
 */

/** A set item as the timing needs it. `slides`: as the screens cut them; null when they aren't known here (a passage's), one slide. */
export interface AutoItem {
  id: string;
  slides: Pick<ScreenSlide, "lines" | "aside" | "deck">[] | null;
  autoplay: boolean;
  autoNext: SetAutoNext | null;
  timer: SetlistItemTimer | null;
  segment: { id: string; repeats: boolean } | null;
  /** Photos or tracks over and over (issue #906): after the last slide, the first - unless the next item starts once they're finished. */
  loops?: boolean;
}

/** An item without its slides, which are read only for the ones the timing needs. */
export type AutoRow = Omit<AutoItem, "slides">;

/** What starts the item after this one: what it says, else, in a segment that repeats, once it's finished. */
export function autoNextOf(item: AutoRow): SetAutoNext | null {
  return item.autoNext ?? (item.segment?.repeats ? { when: "finished" } : null);
}

/** Whether the next item waits for this one's own countdown (issue #269): it starts as the item comes up. */
export function autoWaitsForTimer(item: AutoRow): boolean {
  return autoNextOf(item)?.when === "finished" && item.timer?.kind === "countdown";
}

/** The items after `id`, in the order they'd be tried: in a segment that repeats, the rest of it, then from its first, `id` itself last. */
export function autoFollowing(items: readonly AutoRow[], id: string): string[] {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return [];
  const { segment } = items[index]!;
  if (!segment?.repeats) return items.slice(index + 1).map((item) => item.id);
  const own = items.filter((item) => item.segment?.id === segment.id).map((item) => item.id);
  const at = own.indexOf(id);
  return [...own.slice(at + 1), ...own.slice(0, at + 1)];
}

const presents = (item: Pick<AutoItem, "id" | "slides">, slide: number): SyncPresenting => ({ itemId: item.id, slide, black: false, ...(item.slides && { slideKey: slideKey(item.slides) }) });

/** When the stage's main countdown reaches zero (server time, ms); null while it's paused, or there's none. */
export function countdownEndsAt(stage: SyncStage | null): number | null {
  const timer = stageTimers(stage).find((one) => one.id === SYNC_MAIN_TIMER);
  if (!timer || timer.kind !== "countdown" || timer.startedAt === null) return null;
  return timer.startedAt - timer.elapsed + timer.duration * 1000;
}

/**
 * The timing for what's presented, at `now` (server time, ms), from what it
 * was (`before`): when the next move comes, and to what. Null: nothing here
 * moves on by itself. Held, black or its video paused, the time stops, and goes on from there.
 * `item`: the one presented; `next`: the one that follows it (autoFollowing,
 * the first with something to show), null at the end.
 */
export function autoTiming({ presenting, item, next, endsAt, before, now }: { presenting: SyncPresenting; item: AutoItem; next: Pick<AutoItem, "id" | "slides"> | null; endsAt: number | null; before: SyncAuto | null; now: number }): SyncAuto | null {
  const here = before?.itemId === presenting.itemId ? before : null;
  // Hold is for the item it was pressed on: moving to another lifts it.
  const held = here?.held === true;
  const shown = item.slides?.[presenting.slide];
  // Its video paused by whoever presents (issue #995): the set waits with it.
  const playback = playbackOn(presenting, shown);
  const paused = held || presenting.black || playback?.playing === false;
  const sameSlide = here?.slide === presenting.slide;
  // The time it stood still isn't counted: taken off as it goes on, or as another slide is shown meanwhile.
  const settled = here?.pausedAt !== undefined && (!paused || !sameSlide);
  const still = settled ? now - here!.pausedAt! : 0;
  const since = here ? here.since + still : now;
  const pausedAt = settled ? now : (here?.pausedAt ?? now);

  const slides = item.slides;
  const further = slides ? stepSlide(slides, presenting.slide, 1) : null;
  const step = further ?? (slides?.length && item.loops && autoNextOf(item)?.when !== "finished" ? 0 : null);
  const seconds = item.autoplay ? shown?.deck?.advance : undefined;
  // A slide whose video was moved or whose speed was changed lasts from where that put it.
  const asked = playback && playback.from === playback.to && seconds !== undefined ? playback : null;
  const played = asked ? (asked.position - (shown?.deck?.plays?.start ?? 0)) / asked.speed : 0;
  const slideSince = asked ? (asked.playing ? asked.at : pausedAt) - played * 1000 : here && sameSlide ? here.slideSince + still : now;
  const slideEnds = slideSince + ((seconds ?? 0) / (asked?.speed ?? 1)) * 1000;
  const moves: { at: number | null; to: SyncPresenting; item: boolean }[] = [];
  if (step !== null && seconds !== undefined) moves.push({ at: slideEnds, to: presents(item, step), item: false });
  const autoNext = autoNextOf(item);
  if (autoNext && next) {
    const to = presents(next, 0);
    if (autoNext.when === "after") moves.push({ at: since + autoNext.seconds * 1000, to, item: true });
    else if (item.timer?.kind === "countdown") moves.push({ at: endsAt, to, item: true });
    else if (step === null && seconds !== undefined) moves.push({ at: slideEnds, to, item: true });
  }
  // One slide shown again and again is that slide staying.
  const real = moves.filter((move) => move.to.itemId !== presenting.itemId || move.to.slide !== presenting.slide);
  if (real.length === 0) return null;
  const move = real.reduce((first, one) => (one.at !== null && (first.at === null || one.at < first.at) ? one : first));
  const waits = autoWaitsForTimer(item);
  return {
    itemId: presenting.itemId,
    slide: presenting.slide,
    since,
    slideSince,
    at: paused ? null : move.at,
    to: move.to,
    ...(move.item && { item: true as const }),
    ...(paused && { pausedAt, ...(move.at !== null && !(move.item && waits) && { left: Math.max(0, move.at - pausedAt) }) }),
    ...(held && { held: true as const }),
  };
}

/** Whether `auto` is still about what's presented, and its time has come. */
export function autoDue(auto: SyncAuto | null | undefined, presenting: SyncPresenting | null | undefined, now: number): boolean {
  return !!auto && !!presenting && auto.at !== null && auto.at <= now && !auto.held && !presenting.black && auto.itemId === presenting.itemId && auto.slide === presenting.slide;
}

/**
 * How much of the time to the next move has passed, 0 to 1, counted from
 * `from`: the slide's own start (`slideSince`), or the item's (`since`).
 * Standing still, it stays where it was; null when there's no time to count.
 */
export function autoProgress(auto: SyncAuto, from: number, now: number): number | null {
  const at = auto.at ?? (auto.pausedAt !== undefined && auto.left !== undefined ? auto.pausedAt + auto.left : null);
  if (at === null) return null;
  if (at <= from) return 1;
  return Math.min(1, Math.max(0, ((auto.pausedAt ?? now) - from) / (at - from)));
}
