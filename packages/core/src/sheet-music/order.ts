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

/** The endings of one repeat, with the times through it so far and where it starts, once it's been played. */
interface EndingGroup {
  endings: Ending[];
  pass: number;
  from: number;
}

const highest = (endings: readonly Ending[]) => Math.max(...endings.flatMap((ending) => ending.numbers));

/**
 * The endings of each repeat: 1. and 2. are a group, a 1. after them starts
 * another. They usually touch; when a D.C. or a D.S. does the repeating, the
 * next one comes after it, further on.
 */
function endingGroups(bars: readonly BarSigns[]): EndingGroup[] {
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
    const between = before ? bars.slice(before.to, index) : [];
    const jumped = between.some((one) => one.daCapo || one.dalSegno !== undefined) && !between.some((one) => one.repeatStart || one.repeatEnd);
    if (before && jumped && Math.min(...ending.numbers) === highest(groups.at(-1)!) + 1) groups.at(-1)!.push(ending);
    else if (before && touches && Math.min(...ending.numbers) > Math.min(...before.numbers)) groups.at(-1)!.push(ending);
    else groups.push([ending]);
  });
  return groups.map((endings) => ({ endings, pass: 0, from: endings[0]!.from }));
}

/** The time through a repeat come back to after a D.C. or a D.S.: the next one its endings are for, else as the first. */
const timeAgain = (group: EndingGroup | undefined) => (group && group.pass > 0 && group.pass < highest(group.endings) ? group.pass + 1 : 1);

/** Two coda signs and no "to coda": the first one is where it's left. */
function withToCoda(bars: readonly BarSigns[]): readonly BarSigns[] {
  if (bars.some((bar) => bar.toCoda !== undefined)) return bars;
  const codas = bars.flatMap((bar, index) => (bar.coda !== undefined ? [index] : []));
  if (codas.length !== 2) return bars;
  return bars.map((bar, index) => (index === codas[0] ? { ...bar, coda: undefined, toCoda: bar.coda } : bar));
}

/**
 * The bars in the order they're played: repeats and their endings, D.C., D.S.,
 * Fine and the coda.
 *
 * - A repeat that doesn't say how many times is played as often as its
 *   endings ask, else once per verse written under it (`verses`), else twice.
 * - After a D.C. or D.S., repeats aren't taken again until there's a bar not
 *   played yet, and the endings go on where they were: the next time's one
 *   ("1, 3, 4" then "2, 5" asks for three more after a D.S.), else the last.
 * - "To coda" and Fine count after a D.C. or D.S. only, once nothing they'd
 *   leave out is still to be played.
 * - Each D.C. and D.S. is taken once, or as many times as the ending it's
 *   under is for ("2, 3").
 */
export function playedOrder(signs: readonly BarSigns[], verses: (from: number, to: number) => number): PlayedBar[] {
  const bars = withToCoda(signs);
  const groups = endingGroups(bars);
  const order: PlayedBar[] = [];
  const played = new Set<number>();
  const taken = new Map<number, number>();
  /** Every bar from one to another (not included) has been played. */
  const done = (from: number, to: number) => bars.slice(from, to).every((_, index) => played.has(from + index));
  // Where the repeat being played starts, and the time through it.
  let from = 0;
  let pass = 1;
  let replaying = false;
  /** The repeat taken again after a D.S., for the times its endings still have. */
  let again: EndingGroup | null = null;
  let at = 0;
  while (at < bars.length && order.length < MOST_BARS) {
    if (bars[at]!.repeatStart && !replaying && at !== from) {
      from = at;
      pass = 1;
    }
    if (replaying && !again) {
      const repeat = groups.find((group) => group.from === at && group.pass > 0);
      if (repeat) pass = timeAgain(repeat);
    }
    const reached = groups.find((group) => group.endings[0]!.from === at);
    if (reached) {
      const { endings } = reached;
      if (!replaying) reached.from = from;
      const more = !replaying || pass > reached.pass;
      const next = more ? (endings.find((ending) => ending.numbers.includes(pass)) ?? endings.filter((ending) => Math.min(...ending.numbers) <= pass).at(-1) ?? endings[0]!) : endings.at(-1)!;
      if (more) reached.pass = pass;
      at = next.from;
      again = replaying && more ? reached : null;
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
    const group = groups.find((one) => one.endings[0]!.from <= at && one.endings.at(-1)!.to >= at);
    if (bar.repeatEnd && (!replaying || (again && again === group))) {
      // An ending on its own is left at the last time through.
      const asked = group ? highest(group.endings) + (group.endings.length === 1 ? 1 : 0) : 0;
      const times = Math.max(bar.repeatEnd.times ?? 0, asked) || Math.max(2, verses(from, at));
      if (pass < times) {
        pass++;
        at = replaying && group ? group.from : from;
        continue;
      }
      if (!group) {
        from = at + 1;
        pass = 1;
      }
    }
    const under = group?.endings.filter((ending) => ending.from <= at).at(-1);
    if ((bar.daCapo || bar.dalSegno !== undefined) && (taken.get(at) ?? 0) < (under?.numbers.length ?? 1)) {
      taken.set(at, (taken.get(at) ?? 0) + 1);
      const segnos = bars.flatMap((one, index) => (one.segno !== undefined && index <= at ? [index] : []));
      const to = bar.daCapo ? 0 : (segnos.filter((index) => bars[index]!.segno === bar.dalSegno).at(-1) ?? segnos.at(-1));
      if (to !== undefined) {
        at = to;
        replaying = true;
        // Back in the middle of a repeat: the time through it is still the one its endings go on with.
        pass = timeAgain(groups.find((one) => one.endings[0]!.from >= to && one.from <= to));
        continue;
      }
    }
    if (group?.endings.at(-1)!.to === at) {
      from = at + 1;
      pass = 1;
    }
    at++;
  }
  return order;
}
