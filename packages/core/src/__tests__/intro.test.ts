import { describe, expect, it } from "vite-plus/test";
import { chartBars } from "../song-document/bars.js";
import { hasIntro, INTRO_SECTION_ID, introChords, introPickOf, moveIntroEnds, withIntro } from "../song-document/intro.js";
import { renderChart } from "../song-document/render.js";
import { songDocumentFromSections, songFromText } from "../song-document/text.js";
import type { SongDocumentV2 } from "../schemas/song-document-v2.js";

const song = () => songDocumentFromSections(null, { sections: songFromText("{start_of_verse}\n[G]One [Em]two [C]three [D]four\n[G]Five [C]six\n{end_of_verse}\n{start_of_chorus}\n[Am]Seven\n{end_of_chorus}\n").sections, defaults: { timeSignature: { numerator: 4, denominator: 4 } } });
const saved = (document: SongDocumentV2, from: number, to: number, times = 1) => {
  const chords = introChords(document);
  return songDocumentFromSections(document, withIntro(document, { from: chords[from]!.id, to: chords[to]!.id, times }));
};
/** The intro's bars, as "G@1 Em@3 | C@1". */
const bars = (document: SongDocumentV2) =>
  chartBars(renderChart(document), document)
    .filter((bar) => bar.sectionId === INTRO_SECTION_ID)
    .map((bar) => bar.chords.map((chord) => `${chord.label}@${chord.beat}`).join(" "))
    .join(" | ");

describe("an intro picked on the chart", () => {
  it("takes a line's chords, without its words, in its bars, before the song", () => {
    const with1 = saved(song(), 0, 3);
    expect(with1.sections[0]).toMatchObject({ id: INTRO_SECTION_ID, type: "intro", lines: [{ text: "   " }] });
    expect(with1.flow.map((item) => item.sectionId)[0]).toBe(INTRO_SECTION_ID);
    expect(with1.flow).toHaveLength(3);
    expect(bars(with1)).toBe("G@1 Em@3 | C@1 D@3");
  });

  it("starts on beat 1 when it's picked mid-bar, across lines", () => {
    // Em, C and D two beats each, then G and C a bar each.
    expect(bars(saved(song(), 1, 5))).toBe("Em@1 C@3 | D@1 G@3 | C@3");
  });

  it("one chord, either way round, several times", () => {
    const document = saved(song(), 4, 3, 2);
    expect(bars(document)).toBe("D@1 G@3 | D@1 G@3");
    expect(introPickOf(document)).toMatchObject({ times: 2 });
    expect(bars(saved(song(), 1, 1))).toBe("Em@1");
  });

  it("is found again to move its ends, and replaced or taken out, the song as it was", () => {
    const before = song();
    const chords = introChords(before);
    const document = saved(before, 0, 1);
    expect(introPickOf(document)).toEqual({ from: chords[0]!.id, to: chords[1]!.id, times: 1 });
    const moved = saved(document, 0, 2);
    expect(moved.sections).toHaveLength(3);
    const without = withIntro(moved, null);
    expect(without.sections).toEqual(before.sections);
    expect(without.flow).toEqual(before.flow);
  });

  it("moves its ends with a tap: out to it, or the nearer one in", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const move = (ends: string | null, tapped: string) => {
      const pick = (text: string) => ({ from: text[0]!, to: text.at(-1)! });
      const next = moveIntroEnds(ids, ends ? pick(ends) : null, pick(tapped));
      return next.from + next.to;
    };
    expect(move(null, "b")).toBe("bb");
    expect(move("bb", "d")).toBe("bd");
    expect(move("bd", "a")).toBe("ad");
    expect(move("af", "b")).toBe("bf");
    expect(move("af", "e")).toBe("ae");
    // Lines: taken in whole.
    expect(move("bb", "ac")).toBe("ac");
    expect(move("ac", "df")).toBe("af");
    expect(move("af", "df")).toBe("af");
  });

  it("isn't one picked here when it was written", () => {
    const written = songDocumentFromSections(null, { sections: songFromText("{start_of_intro}\n[G] [C]\n{end_of_intro}\n{start_of_verse}\n[G]One\n{end_of_verse}\n").sections });
    expect(hasIntro(written)).toBe(true);
    expect(introPickOf(written)).toBeNull();
  });

  it("keeps bars that aren't all as long as they are", () => {
    const before = song();
    const [verse] = before.sections;
    const [g, em, c] = verse!.lines[0]!.chords;
    verse!.rhythm = { bars: [{ chords: [{ chordId: g!.id, beat: 1 }, { chordId: em!.id, beat: 3 }] }, { chords: [{ chordId: c!.id, beat: 1 }], beats: 2 }] };
    const document = saved(before, 1, 2);
    expect(document.sections[0]!.rhythm?.bars.map((bar) => bar.beats)).toEqual([2, 2]);
    expect(bars(document)).toBe("Em@1 | C@1");
  });
});
