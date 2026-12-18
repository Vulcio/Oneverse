/**
 * The order sheet music is played in (issue #747): its bars as written, and
 * what's written once to be played more than once - repeats, the endings
 * of each pass, a D.S. back to the segno or D.C. to the start - played
 * through. Each time a bar is played is counted: verses stacked under a
 * staff are sung one per pass.
 */

export interface FormBar {
  /** A repeat starts with it, or ends with it. */
  startRepeat: boolean;
  endRepeat: boolean;
  /** The ending it's in (bars of one ending share it) and the passes that ending is played on. */
  ending: number | null;
  passes: number[];
  segno: boolean;
  /** After it, back to the segno or the start, once; stopping at "Fin" if it says so. */
  jump: { to: "segno" | "start"; toFine: boolean } | null;
  fine: boolean;
  /** How many verses are stacked under it: a repeat with no ending is played as many times. */
  verses: number;
}

/** Each bar as it's played: its place in `bars` and how many times it was played before (in an ending, the endings were arrived at before: its pass of the repeat). */
export interface PlayedBar {
  bar: number;
  pass: number;
}

/**
 * The bars in the order they're played. A repeat's end goes back to its
 * start once, or once per verse stacked in it; within endings, as many
 * times as their passes say. Arriving at endings the nth time plays the
 * one marked for pass n (the last one past them all). A D.S. or D.C. is
 * taken once, and repeats already played aren't played again after it.
 * Stacked verses and no repeat at all: the song again for each verse, from
 * the first staff with verses stacked under it.
 */
export function playBars(bars: FormBar[]): PlayedBar[] {
  const played: PlayedBar[] = [];
  if (bars.length === 0) return played;
  const verses = Math.max(...bars.map((bar) => bar.verses));
  const implicit = verses > 1 && !bars.some((bar) => bar.endRepeat || bar.jump);
  const visits = new Array<number>(bars.length).fill(0);
  const repeated = new Map<number, number>();
  const arrivals = new Map<number, number>();
  const segno = bars.findIndex((bar) => bar.segno);
  // (Repeated whole, from where the verses are stacked: what comes before is the first verse's.)
  let repeatStart = implicit ? bars.findIndex((bar) => bar.verses > 1) : 0;
  let jumped: { toFine: boolean } | null = null;
  // The endings that start at `start`, and where each begins.
  const group = (start: number) => {
    const starts: number[] = [];
    let end = start;
    for (; end < bars.length && bars[end]!.ending !== null; end++) if (end === start || bars[end]!.ending !== bars[end - 1]!.ending) starts.push(end);
    return { starts, end };
  };
  let arrived = 0;
  let i = 0;
  for (let steps = 0; i < bars.length && steps < bars.length * 12; steps++) {
    const bar = bars[i]!;
    if (bar.ending !== null && (i === 0 || bars[i - 1]!.ending === null)) {
      // Arriving at endings: the one for this pass.
      const arrival = (arrivals.get(i) ?? 0) + 1;
      arrivals.set(i, arrival);
      arrived = arrival;
      const { starts } = group(i);
      const pick = starts.find((start) => bars[start]!.passes.includes(arrival)) ?? (arrival > 1 ? starts[starts.length - 1]! : starts[0]!);
      if (pick !== i) {
        i = pick;
        continue;
      }
    }
    if (bar.startRepeat) repeatStart = i;
    played.push({ bar: i, pass: bar.ending !== null ? arrived - 1 : visits[i]! });
    visits[i]!++;
    if (jumped?.toFine && bar.fine) break;
    if (bar.jump && !jumped) {
      jumped = { toFine: bar.jump.toFine };
      i = bar.jump.to === "segno" && segno >= 0 ? segno : 0;
      repeatStart = i;
      continue;
    }
    const last = i === bars.length - 1;
    if (bar.endRepeat || (implicit && last)) {
      if (bar.ending !== null) {
        // In an ending: back while a later pass has its own.
        let first = i;
        while (first > 0 && bars[first - 1]!.ending !== null) first--;
        const arrival = arrivals.get(first) ?? 1;
        const { starts } = group(first);
        const most = Math.max(...starts.flatMap((start) => bars[start]!.passes), 1);
        if (arrival < most) {
          i = repeatStart;
          continue;
        }
      } else {
        const times = repeated.get(i) ?? 0;
        const wanted = Math.max(2, ...bars.slice(repeatStart, i + 1).map((one) => one.verses));
        if (times + 1 < wanted) {
          repeated.set(i, times + 1);
          i = repeatStart;
          continue;
        }
      }
    }
    // The end of an ending: on past the others.
    if (bar.ending !== null && bars[i + 1]?.ending !== null && bars[i + 1]?.ending !== bar.ending) {
      let first = i;
      while (first > 0 && bars[first - 1]!.ending !== null) first--;
      i = group(first).end;
      continue;
    }
    i++;
  }
  return played;
}
