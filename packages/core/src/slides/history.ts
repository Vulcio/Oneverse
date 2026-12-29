import { sameContent } from "../saving/merge.js";
import { completeDeck } from "./merge.js";
import type { DeckDocument } from "./index.js";

/** What a save changed from the one before it (issue #1049). */
export interface DeckChanges {
  /** The slides put in, and those changed on them, by id. */
  added: string[];
  changed: string[];
  /** How many were taken out. */
  removed: number;
  /** Whether the slides both have are in another order, or in other sections. */
  moved: boolean;
  /** Whether something of the whole presentation changed: its size, fonts, theme, layouts or canvas. */
  design: boolean;
}

/** What changed from one of a deck's documents to a later one. */
export function deckChanges(before: DeckDocument, after: DeckDocument): DeckChanges {
  const [was, now] = [completeDeck(before), completeDeck(after)];
  const old = new Map(was.slides.map((slide) => [slide.id, slide]));
  const kept = now.slides.filter((slide) => old.has(slide.id));
  const ids = new Set(kept.map((slide) => slide.id));
  const order = was.slides.filter((slide) => ids.has(slide.id));
  const design = ({ size, fonts, theme, layouts, canvas }: DeckDocument) => ({ size, fonts, theme, layouts, canvas });
  return {
    added: now.slides.filter((slide) => !old.has(slide.id)).map((slide) => slide.id),
    changed: kept.filter((slide) => !sameContent({ ...old.get(slide.id), section: null }, { ...slide, section: null })).map((slide) => slide.id),
    removed: was.slides.length - kept.length,
    moved: kept.some((slide, at) => order[at]!.id !== slide.id || (order[at]!.section ?? null) !== (slide.section ?? null)),
    design: !sameContent(design(was), design(now)),
  };
}
