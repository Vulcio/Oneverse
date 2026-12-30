/** What a bar says about where to go after it, or whether it's played at all. */
export interface BarSigns {
  /** |: starts here. */
  repeatStart?: boolean;
  /** :| ends here, played this many times when the file says so. */
  repeatEnd?: { times: number | null };
  /** The times its ending is for (1., 2., 3.-4.), on every bar under its bracket; the bar it starts at says so. */
  ending?: { numbers: number[]; starts: boolean };
  segno?: string;
  coda?: string;
  toCoda?: string;
  fine?: boolean;
  daCapo?: boolean;
  dalSegno?: string;
}

/** A bar as it comes up: which one, and the time through it (a hymn's verse). */
export interface PlayedBar {
  bar: number;
  pass: number;
}

/** Far past any song: signs that lead round in circles stop here. */
const MOST_BARS = 5000;

interface Ending {
  from: number;
  to: number;
  numbers: number[];
}

/** The endings of each repeat, one after the other: 1. and 2. are a group, a 1. after them starts another. */
function endingGroups(bars: readonly BarSigns[]): Ending[][] {
  const groups: Ending[][] = [];
  bars.forEach((bar, index) => {
    if (!bar.ending) return;
    const before = groups.at(-1)?.at(-1);
    const touches = before?.to === index - 1;
    if (!bar.ending.starts && before && touches) {
      before.to = index;
      return;
    }
    const ending = { from: index, to: index, numbers: bar.ending.numbers };
    if (before && touches && Math.min(...ending.numbers) > Math.min(...before.numbers)) groups.at(-1)!.push(ending);
    else groups.push([ending]);
  });
  return groups;
}

/**
 * The bars in the order they're played: repeats and their endings, D.C., D.S.,
 * Fine and the coda.
 *
 * - A repeat that doesn't say how many times is played as often as its
 *   endings ask, else once per verse written under it (`verses`), else twice.
 * - After a D.C. or D.S., repeats aren't taken again until there's a bar not
 *   played yet, and the endings go on where they were: the first one not
 *   played, else the last.
 * - "To coda" and Fine count after a D.C. or D.S. only, once nothing they'd
 *   leave out is still to be played.
 * - Each D.C. and D.S. is taken once.
 */
export function playedOrder(bars: readonly BarSigns[], verses: (from: number, to: number) => number): PlayedBar[] {
  const groups = endingGroups(bars);
  const order: PlayedBar[] = [];
  const played = new Set<number>();
  const taken = new Set<number>();
  /** Every bar from one to another (not included) has been played. */
  const done = (from: number, to: number) => bars.slice(from, to).every((_, index) => played.has(from + index));
  // Where the repeat being played starts, and the time through it.
  let from = 0;
  let pass = 1;
  let replaying = false;
  let at = 0;
  while (at < bars.length && order.length < MOST_BARS) {
    if (bars[at]!.repeatStart && !replaying && at !== from) {
      from = at;
      pass = 1;
    }
    const endings = groups.find((group) => group[0]!.from === at);
    if (endings) {
      const next = replaying ? (endings.find((ending) => !played.has(ending.from)) ?? endings.at(-1)!) : (endings.filter((ending) => Math.min(...ending.numbers) <= pass).at(-1) ?? endings[0]!);
      at = next.from;
    }
    if (replaying && !played.has(at)) replaying = false;
    const bar = bars[at]!;
    order.push({ bar: at, pass });
    played.add(at);
    if (replaying && bar.fine && done(at, bars.length)) break;
    if (replaying && bar.toCoda !== undefined) {
      const coda = bars.findIndex((one, index) => index > at && one.coda !== undefined);
      if (coda > 0 && done(at, coda)) {
        at = from = coda;
        pass = 1;
        replaying = false;
        continue;
      }
    }
    const group = groups.find((one) => one[0]!.from <= at && one.at(-1)!.to >= at);
    if (bar.repeatEnd && !replaying) {
      const numbers = group?.flatMap((ending) => ending.numbers) ?? [];
      // An ending on its own is left at the last time through.
      const asked = group ? Math.max(...numbers) + (group.length === 1 ? 1 : 0) : 0;
      const times = Math.max(bar.repeatEnd.times ?? 0, asked) || Math.max(2, verses(from, at));
      if (pass < times) {
        pass++;
        at = from;
        continue;
      }
      if (!group) {
        from = at + 1;
        pass = 1;
      }
    }
    if ((bar.daCapo || bar.dalSegno !== undefined) && !taken.has(at)) {
      taken.add(at);
      const signs = bars.flatMap((one, index) => (one.segno !== undefined && index <= at ? [index] : []));
      const to = bar.daCapo ? 0 : (signs.filter((index) => bars[index]!.segno === bar.dalSegno).at(-1) ?? signs.at(-1));
      if (to !== undefined) {
        at = to;
        replaying = true;
        continue;
      }
    }
    if (group?.at(-1)!.to === at) {
      from = at + 1;
      pass = 1;
    }
    at++;
  }
  return order;
}
