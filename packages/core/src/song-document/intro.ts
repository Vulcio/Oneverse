import { flowItemId, type Rhythm, type SectionInstance, type SectionV2, type SongDocumentV2 } from "../schemas/song-document-v2.js";
import { chartBars } from "./bars.js";
import { renderChart } from "./render.js";

/**
 * A song's intro picked on its chart (issue #968): from one of its chords to
 * another, played before the song starts. It's written into the song as a
 * section of chords alone, in the bars they have where they come from, and
 * from then on it's a section as any other. Its IDs say what it was made
 * from (`chd_7` gives `chd_7_intro`), so its two ends can be moved later.
 */

export interface IntroPick {
  /** The IDs of its first and last chords, in the order the song's written. */
  from: string;
  to: string;
  /** How many times it's played. */
  times: number;
}

export const INTRO_SECTION_ID = "sec_intro";
const MADE = "_intro";
export const MAX_INTRO_TIMES = 16;

/** The chord an intro's chord was made from; any other chord, itself. */
export const introSource = (chordId: string) => (chordId.endsWith(MADE) ? chordId.slice(0, -MADE.length) : chordId);

type Song = Pick<SongDocumentV2, "sections" | "flow" | "defaults">;

const withoutIntro = (song: Song): SectionV2[] => song.sections.filter((section) => section.id !== INTRO_SECTION_ID);

/** The song's chords an intro can be picked from, in the order they're written, with their lines. */
export function introChords(song: Song): { id: string; lineId: string }[] {
  return withoutIntro(song).flatMap((section) => section.lines.flatMap((line) => line.chords.map((chord) => ({ id: chord.id, lineId: line.id }))));
}

/** The intro as picked, to move its ends; null when there's none, or what it was made from is gone. */
export function introPickOf(song: Song): IntroPick | null {
  const section = song.sections.find((one) => one.id === INTRO_SECTION_ID);
  const chords = section?.lines.flatMap((line) => line.chords) ?? [];
  const from = chords[0]?.id;
  const to = chords.at(-1)?.id;
  if (!from?.endsWith(MADE) || !to?.endsWith(MADE)) return null;
  const known = new Set(introChords(song).map((chord) => chord.id));
  if (!known.has(introSource(from)) || !known.has(introSource(to))) return null;
  const times = song.flow.filter((item) => item.sectionId === INTRO_SECTION_ID).length;
  return { from: introSource(from), to: introSource(to), times: Math.max(1, times) };
}

/** The ends as a tap moves them: a chord, or a whole line's (`tapped`, its first and last). Outside them, it's taken in; between them, the nearer end comes to it. */
export function moveIntroEnds(chordIds: readonly string[], ends: Pick<IntroPick, "from" | "to"> | null, tapped: Pick<IntroPick, "from" | "to">): Pick<IntroPick, "from" | "to"> {
  if (!ends) return tapped;
  const at = (id: string) => chordIds.indexOf(id);
  const [from, to, first, last] = [at(ends.from), at(ends.to), at(tapped.from), at(tapped.to)];
  if (first <= from && last >= to) return tapped;
  if (first < from) return { from: tapped.from, to: ends.to };
  if (last > to) return { from: ends.from, to: tapped.to };
  return first - from <= to - last ? { from: tapped.from, to: ends.to } : { from: ends.from, to: tapped.to };
}

/** Whether the song has an intro already, picked here or written. */
export const hasIntro = (song: Song) => song.sections.some((section) => section.type === "intro");

/** The song's sections and order with this intro at the top, in place of one picked before; null takes that one out. */
export function withIntro(song: SongDocumentV2, pick: IntroPick | null): { sections: SectionV2[]; flow: SectionInstance[] } {
  const sections = withoutIntro(song);
  const flow = song.flow.length > 0 ? song.flow.filter((item) => item.sectionId !== INTRO_SECTION_ID) : sections.map((section) => ({ id: flowItemId(section.id), sectionId: section.id }));
  if (!pick) return { sections, flow };
  const all = introChords(song).map((chord) => chord.id);
  const ends = [all.indexOf(pick.from), all.indexOf(pick.to)].sort((a, b) => a - b) as [number, number];
  if (ends[0] < 0) return { sections, flow };
  const chosen = new Set(all.slice(ends[0], ends[1] + 1));
  const lines = sections.flatMap((section) =>
    section.lines.flatMap((line) => {
      const chords = line.chords.filter((chord) => chosen.has(chord.id));
      // Chords alone, a space between them, as a chart's own line of chords is read.
      return chords.length > 0 ? [{ id: line.id + MADE, kind: "lyric" as const, text: " ".repeat(chords.length - 1), chords: chords.map((chord, at) => ({ id: chord.id + MADE, at, raw: chord.raw })) }] : [];
    }),
  );
  const intro: SectionV2 = { id: INTRO_SECTION_ID, type: "intro", label: null, showLabel: true, lines, rhythm: introRhythm(song, sections, chosen), groove: null };
  const times = Math.min(MAX_INTRO_TIMES, Math.max(1, Math.round(pick.times)));
  const items = Array.from({ length: times }, (_, i) => ({ id: `${flowItemId(INTRO_SECTION_ID)}${i > 0 ? `_${i + 1}` : ""}`, sectionId: INTRO_SECTION_ID }));
  return { sections: [intro, ...sections], flow: [...items, ...flow] };
}

/**
 * Its bars: each chord as long as where it comes from, from beat 1 of the
 * first bar even when it's picked mid-bar. Where the bars there aren't all as
 * long (a pickup, an odd bar), they're kept as they are.
 */
function introRhythm(song: SongDocumentV2, sections: SectionV2[], chosen: ReadonlySet<string>): Rhythm {
  // Each section once, as written.
  const once: SongDocumentV2 = { ...song, sections, flow: sections.map((section) => ({ id: flowItemId(section.id), sectionId: section.id })) };
  const all = chartBars(renderChart(once), once);
  const has = (bar: (typeof all)[number]) => bar.chords.some((chord) => chosen.has(chord.id));
  const bars = all.slice(all.findIndex(has), all.reduce((found, bar, i) => (has(bar) ? i : found), -1) + 1);
  const usual = song.defaults.timeSignature?.numerator ?? 4;
  const made = (chordId: string) => chordId + MADE;
  const own = (beats: number) => (beats === usual ? {} : { beats });

  if (bars.some((bar) => bar.beats !== bars[0]!.beats)) {
    // What comes before the first chord isn't the intro's.
    const cut = Math.floor((bars[0]?.chords.find((chord) => chosen.has(chord.id))?.beat ?? 1) - 1);
    return {
      bars: bars.map((bar, i) => {
        const skip = i === 0 ? cut : 0;
        return { chords: bar.chords.filter((chord) => chosen.has(chord.id)).map((chord) => ({ chordId: made(chord.id), beat: chord.beat - skip })), ...own(bar.beats - skip) };
      }),
    };
  }

  const beats = bars[0]?.beats ?? usual;
  const starts = bars.flatMap((bar, i) => bar.chords.filter((chord) => chosen.has(chord.id)).map((chord) => ({ id: chord.id, at: i * beats + chord.beat - 1 })));
  const first = starts[0]?.at ?? 0;
  // Up to the end of its last chord: the next one's place, or its bar's end. Picked mid-bar, no bar just to hold it.
  const last = starts.at(-1)?.at ?? 0;
  const lastBar = (bars.length - 1) * beats;
  const after = bars.at(-1)?.chords.find((chord) => lastBar + chord.beat - 1 > last);
  const end = after ? lastBar + after.beat - 1 : bars.length * beats;
  const count = first % beats === 0 ? Math.max(1, Math.ceil((end - first) / beats - 0.001)) : Math.floor((last - first) / beats) + 1;
  return {
    bars: Array.from({ length: count }, (_, i) => ({
      chords: starts.filter((chord) => Math.floor((chord.at - first) / beats) === i).map((chord) => ({ chordId: made(chord.id), beat: chord.at - first - i * beats + 1 })),
      ...own(beats),
    })),
  };
}
