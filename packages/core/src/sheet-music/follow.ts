import type { RenderedPass } from "../song-document/render.js";
import type { BeatMap } from "../song-document/bars.js";
import type { CuePoint } from "../recording/cues.js";
import { placed, verseOf, type SheetMusic, type SheetScore } from "./read.js";
import { childrenOf, numberOf, type XmlElement } from "./xml.js";

/** Where a section starts on the sheet, each time it comes: places in `score.order`. */
export type SheetSections = Record<string, number[]>;

/** The start of a section is looked for by this many of its letters. */
const LETTERS_LOOKED_FOR = 40;
/** Fewer than this say nothing ("Oh"). */
const FEWEST_LETTERS = 5;
/** The letters that may differ between the chart and the sheet: a misread syllable, another spelling. */
const MOST_WRONG = 0.25;

const lettersOf = (text: string) =>
  text
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");

/** Every letter sung, in the order played, with where it's sung: its place in the order, and quarter notes into its bar. */
function sungLetters({ root, score }: SheetMusic): { letters: string; places: { place: number; at: number }[] } {
  const parts = childrenOf(root, "part").map((part) => {
    let divisions = 1;
    return childrenOf(part, "measure").map((measure) => {
      for (const attributes of childrenOf(measure, "attributes")) divisions = numberOf(attributes, "divisions") || divisions;
      const lyrics = placed(measure).elements.flatMap(({ element, at }) => childrenOf(element, "lyric").map((lyric) => ({ lyric, at: at / divisions })));
      return lyrics.sort((a, b) => a.at - b.at);
    });
  });
  const textIn = (lyric: XmlElement) => lettersOf(childrenOf(lyric, "text").map((text) => text.text).join(""));
  let letters = "";
  const places: { place: number; at: number }[] = [];
  score.order.forEach(({ bar, pass }, place) => {
    const { verses } = score.bars[bar]!;
    const sung = score.verses[pass - 1];
    const verse = sung !== undefined && verses.includes(sung) ? sung : verses[0];
    // The first part with this verse's words: another may have them too.
    const lyrics = parts.map((part) => (part[bar] ?? []).filter(({ lyric }) => verseOf(lyric) === verse)).find((one) => one.length) ?? [];
    let last = -1;
    for (const { lyric, at } of lyrics) {
      if (at === last) continue;
      last = at;
      const text = textIn(lyric);
      letters += text;
      for (let index = 0; index < text.length; index++) places.push({ place, at });
    }
  });
  return { letters, places };
}

/** Where some letters are found in others, a few of them wrong: each best place, where it starts. */
function found(looked: string, letters: string): number[] {
  const most = Math.floor(looked.length * MOST_WRONG);
  // The fewest changes that make the letters looked for end here, and where they'd start (Sellers).
  let row = Array.from({ length: looked.length + 1 }, (_, index) => ({ wrong: index, from: 0 }));
  const ends: { wrong: number; from: number }[] = [];
  for (let at = 0; at < letters.length; at++) {
    const next = [{ wrong: 0, from: at + 1 }];
    for (let index = 1; index <= looked.length; index++) {
      const same = { wrong: row[index - 1]!.wrong + (looked[index - 1] === letters[at] ? 0 : 1), from: index === 1 ? at : row[index - 1]!.from };
      const more = { wrong: row[index]!.wrong + 1, from: row[index]!.from };
      const less = { wrong: next[index - 1]!.wrong + 1, from: next[index - 1]!.from };
      next.push([same, more, less].reduce((best, one) => (one.wrong < best.wrong ? one : best)));
    }
    row = next;
    ends.push(row[looked.length]!);
  }
  const best = Math.min(...ends.map((end) => end.wrong));
  if (best > most) return [];
  // As good as the best, or nearly when there are enough letters to tell: a chorus misspelt once is still a chorus. Ends beside one another are one place.
  const starts: { wrong: number; from: number; at: number }[] = [];
  ends.forEach((end, at) => {
    if (end.wrong > Math.min(most, best + Math.floor(looked.length / 20))) return;
    const last = starts.at(-1);
    if (last && at - last.at < looked.length / 2) {
      if (end.wrong < last.wrong) starts[starts.length - 1] = { ...end, at };
    } else starts.push({ ...end, at });
  });
  return starts.map((start) => start.from);
}

/**
 * Where the chart's sections are on the sheet, found by their first words:
 * the two are written separately, and only the words are in both. A section
 * whose words start before a bar line (in the bar's second half) starts at
 * the bar after it. One without words, or whose words aren't on the sheet,
 * isn't there.
 */
export function sheetSections(music: SheetMusic, passes: readonly { section: Pick<RenderedPass["section"], "id">; lines: readonly Pick<RenderedPass["lines"][number], "kind" | "text">[] }[]): SheetSections {
  const { letters, places } = sungLetters(music);
  const { order, bars } = music.score;
  const sections: SheetSections = {};
  for (const { section, lines } of passes) {
    if (section.id in sections) continue;
    const looked = lettersOf(
      lines
        .filter((line) => line.kind !== "note")
        .map((line) => line.text)
        .join(""),
    ).slice(0, LETTERS_LOOKED_FOR);
    if (looked.length < FEWEST_LETTERS) continue;
    const starts = found(looked, letters).flatMap((from) => {
      const start = places[from];
      if (!start) return [];
      const upbeat = start.at >= bars[order[start.place]!.bar]!.beats / 2 || bars[order[start.place]!.bar]!.pickup;
      return [upbeat && start.place + 1 < order.length ? start.place + 1 : start.place];
    });
    if (starts.length) sections[section.id] = [...new Set(starts)];
  }
  return sections;
}

/** A stretch of a recording that plays a stretch of the sheet. */
export interface SheetStretch {
  /** In the recording, in seconds: up to the next one's, or the end. */
  at: number;
  until: number;
  /** Places in the order played: up to, not including, `to`. */
  from: number;
  to: number;
}

/**
 * The sheet's bars a recording plays, from where its sections start in it
 * (its cue points): each cue goes to the next place on the sheet where that
 * section is, or back to its first. What the sheet hasn't got (a longer
 * intro, an instrumental) is left out rather than guessed.
 */
export function sheetStretches(score: SheetScore, sections: SheetSections, cues: readonly CuePoint[]): SheetStretch[] {
  const starts = Object.values(sections).flat();
  let before = -1;
  const sorted = [...cues].sort((a, b) => a.at - b.at);
  return sorted.flatMap((cue, index) => {
    const here = sections[cue.sectionId];
    if (!here?.length) return [];
    const from = here.find((start) => start > before) ?? here[0]!;
    before = from;
    return [{ at: cue.at, until: sorted[index + 1]?.at ?? Infinity, from, to: Math.min(score.order.length, ...starts.filter((start) => start > from)) }];
  });
}

/** A recording's beat: its own beats and bars where they were found, else its tempo (in its time signature's beats). */
export interface RecordingBeat {
  tempo: number;
  timeSignature: { denominator: number } | null;
  map: BeatMap | null;
}

/** Quarter notes between two moments of a recording. */
function quartersOf(score: SheetScore, beat: RecordingBeat): { at: (seconds: number) => number; secondsAt: (quarters: number) => number; bar: (seconds: number) => number } {
  const beats = beat.map?.beats.filter(Number.isFinite) ?? [];
  const downbeats = beat.map?.downbeats.filter(Number.isFinite) ?? [];
  if (beats.length < 2 || downbeats.length < 2) {
    const each = (60 / beat.tempo) * ((beat.timeSignature?.denominator ?? score.time.denominator) / 4);
    return { at: (seconds) => seconds / each, secondsAt: (quarters) => quarters * each, bar: (seconds) => seconds };
  }
  const last = beats.length - 1;
  const index = (time: number) => {
    let low = 0;
    let high = last - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (beats[middle]! <= time) low = middle;
      else high = middle - 1;
    }
    return low + (time - beats[low]!) / (beats[low + 1]! - beats[low]!);
  };
  const time = (at: number) => {
    const low = Math.min(last - 1, Math.max(0, Math.floor(at)));
    return beats[low]! + (at - low) * (beats[low + 1]! - beats[low]!);
  };
  // How long its beats are written on the sheet: the usual bar of each, side by side.
  const lengths = downbeats.slice(1).map((one, place) => Math.round(index(one) - index(downbeats[place]!)));
  const usual = [...lengths].sort((a, b) => a - b)[Math.floor(lengths.length / 2)] || 1;
  const quarters = (score.time.numerator * 4) / score.time.denominator / usual;
  return {
    at: (seconds) => index(seconds) * quarters,
    secondsAt: (at) => time(at / quarters),
    // A section is placed by hand or by ear: its bar starts on the downbeat nearest to it, when there's one within half a bar.
    bar: (seconds) => {
      const nearest = downbeats.reduce((best, one) => (Math.abs(one - seconds) < Math.abs(best - seconds) ? one : best));
      return Math.abs(index(nearest) - index(seconds)) <= usual / 2 + 1e-6 ? nearest : seconds;
    },
  };
}

/** Follows a recording on the sheet: where it is, and back. */
export interface SheetFollower {
  /** Quarter notes from the start of what's played (as `score.order`'s), or null where the sheet hasn't got what's playing. */
  positionAt: (seconds: number) => number | null;
  /** Where a bar is first heard, by its place in the order played; null when the recording hasn't got it. */
  secondsAt: (place: number) => number | null;
  /** From the start of one bar to the end of another after it, as they're first heard; null when the recording hasn't got them. */
  spanOf: (first: number, last: number) => { start: number; end: number } | null;
}

export function sheetFollower(score: SheetScore, stretches: readonly SheetStretch[], beat: RecordingBeat): SheetFollower {
  const clock = quartersOf(score, beat);
  const starts = stretches.map((stretch) => clock.bar(stretch.at));
  const startOf = (place: number) => score.order[place]?.start ?? Infinity;
  const endOf = ({ to }: SheetStretch) => {
    const last = score.order[to - 1]!;
    return last.start + score.bars[last.bar]!.beats;
  };
  /** Each time a bar is heard: that place in the order played first, then the same bar at another. */
  const heard = (place: number) => {
    const bar = score.order[place]?.bar;
    return [(at: number) => at === place, (at: number) => at !== place && score.order[at]!.bar === bar].flatMap((same) =>
      stretches.flatMap((stretch, index) => {
        const secondsOf = (quarters: number) => clock.secondsAt(clock.at(starts[index]!) + quarters - startOf(stretch.from));
        return score.order.flatMap(({ start, bar: one }, at) => {
          if (at < stretch.from || at >= stretch.to || !same(at) || secondsOf(start) >= stretch.until) return [];
          return [{ start: Math.max(0, secondsOf(start)), end: Math.min(stretch.until, secondsOf(start + score.bars[one]!.beats)) }];
        });
      }),
    );
  };
  return {
    positionAt: (seconds) => {
      const index = starts.filter((start) => start <= seconds + 1e-6).length - 1;
      const stretch = stretches[index];
      if (!stretch) return null;
      // Up to the next section's own downbeat; where the sheet hasn't got the next one, up to where it was placed.
      if (seconds >= (stretches[index + 1]?.at === stretch.until ? starts[index + 1]! : stretch.until)) return null;
      const position = startOf(stretch.from) + clock.at(seconds) - clock.at(starts[index]!);
      return position < endOf(stretch) - 1e-6 ? position : null;
    },
    secondsAt: (place) => heard(place)[0]?.start ?? null,
    spanOf: (first, last) => {
      const start = heard(first)[0]?.start;
      const end = start === undefined ? undefined : heard(last).find((one) => one.end > start && one.start >= start - 1e-6)?.end;
      return start === undefined || end === undefined ? null : { start, end };
    },
  };
}
