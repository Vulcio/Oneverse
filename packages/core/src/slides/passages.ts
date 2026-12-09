import { passageSlides, PASSAGE_FILL_LINES, PASSAGE_LINES_MAX, PASSAGE_LINES_PER_SLIDE, type ScreenSlide, type SetItemPassage } from "../screens/index.js";
import type { PassageLayout } from "../screens/parts.js";
import type { DeckDocument, DeckElement } from "./index.js";

/** A Bible passage's piece on a slide (issue #648). */
export type DeckPassage = Extract<DeckElement, { kind: "passage" }>;

/** What a passage on a slide reads from its Bible: the Bible and the verses. */
export type DeckPassageRef = Pick<DeckPassage, "bible" | "reference">;

/** How a deck's passages are told apart in `DeckLook.passages`: their Bible and reference. */
export function deckPassageKey(passage: DeckPassageRef): string {
  return "bibleId" in passage.bible ? `bible:${passage.bible.bibleId}:${passage.reference}` : `youversion:${passage.bible.youversionId}:${passage.reference}`;
}

/** The passages a deck's slides read, each once, in the order they first come. */
export function deckPassageRefs(document: Pick<DeckDocument, "slides">): (DeckPassageRef & { key: string })[] {
  const found = new Map<string, DeckPassageRef & { key: string }>();
  for (const slide of document.slides)
    for (const element of slide.elements) {
      if (element.kind !== "passage") continue;
      const key = deckPassageKey(element);
      if (!found.has(key)) found.set(key, { key, bible: element.bible, reference: element.reference });
    }
  return [...found.values()];
}

/** A deck's passages' verses, by `deckPassageKey`, as its reader may have them; null where they can't be read. */
export type DeckPassages = Record<string, SetItemPassage | null>;

/**
 * What a passage on a slide shows, cut from its verses (`passage`, read from
 * its Bible) the same way on every client: its lines, with its verse numbers
 * marked. Null without verses - a Bible that may not be shown there, or one
 * deleted since.
 */
export function deckPassageText(element: Pick<DeckPassage, "part" | "lines" | "lineLength" | "verseLines" | "sentences" | "numbers">, passage: SetItemPassage | null | undefined): ScreenSlide | null {
  if (!passage || passage.chapters.length === 0) return null;
  const layout: PassageLayout = { split: "verses", lines: element.lines, lineLength: element.lineLength, verseLines: !!element.verseLines, sentences: !!element.sentences, numbers: element.numbers };
  // Its verses are one slide's (or, for a verse too long, a run of slides'): all of them together.
  const together = passage.chapters.reduce((count, chapter) => count + chapter.verses.length, 0);
  const slides = passageSlides({ ...passage, projection: true, template: { id: null, builtIn: null, name: null, versesPerSlide: together, passages: layout } });
  return slides[element.part] ?? null;
}

/** How a passage is cut into slides when it's put in a deck: as a screen template's passages are (issue #485). */
export interface DeckPassageCut extends PassageLayout {
  /** Verses on a slide, when cut by verses. */
  versesPerSlide: number;
}

/** A slide's worth of a passage put in a deck: its verses' reference, which part of them, and those verses. */
export interface DeckPassagePiece {
  reference: string;
  part: number;
  /** The passage cut down to its verses: for `DeckLook.passages` under its key, until the deck is read again. */
  passage: SetItemPassage;
}

/**
 * A passage cut into slides to put in a deck (issue #648): one piece a slide,
 * as a screen template cuts it (`passageSlides`), each naming only the
 * verses it shows ("John 3:16-17") - so each slide reads them again on its
 * own, and keeps showing them however the passage around it is cut. `lines`
 * is how many lines a slide holds, for the pieces' elements.
 */
export function deckPassagePieces(passage: SetItemPassage, cut: DeckPassageCut): { lines: number; pieces: DeckPassagePiece[] } {
  const together = Math.max(1, Math.floor(cut.versesPerSlide));
  const lines = cut.lines ?? (cut.split === "fill" ? PASSAGE_FILL_LINES : Math.min(PASSAGE_LINES_PER_SLIDE * together, PASSAGE_LINES_MAX));
  const slides = passageSlides({ ...passage, projection: true, template: { id: null, builtIn: null, name: null, versesPerSlide: together, passages: { ...cut, lines } } });
  const pieces = slides.map((slide): DeckPassagePiece => {
    // "verse-<chapter>-<first verse>", labelled "<book> <chapter>:<first>[-<last>]".
    const [, chapter = 0, first = 0] = (slide.passId ?? "").split("-").map(Number);
    const last = Number((slide.label ?? "").split(":").pop()?.split("-").pop() ?? first) || first;
    const chapters = passage.chapters
      .filter((one) => one.chapter === chapter)
      .map((one) => ({ ...one, verses: one.verses.filter((verse) => verse.number >= first && verse.number <= last) }));
    return { reference: slide.label ?? passage.reference, part: slide.part, passage: { ...passage, reference: slide.label ?? passage.reference, chapters } };
  });
  return { lines, pieces };
}
