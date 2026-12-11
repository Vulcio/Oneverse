import type { DeckElement, DeckSlide } from "./index.js";

/**
 * Morph (issue #652, PowerPoint's): a slide coming in with it moves what's on
 * both slides from where it was to where it is, turning and resizing it, its
 * look blending from one to the other, and fades the rest. These are the pairs:
 * each element of the slide coming in with the one it comes from.
 *
 * Paired, in this order, each element of the slide before used once:
 * 1. the same `morph` key named with "!!" (PowerPoint's way to force a pair);
 * 2. the same element, or one copied from it (a slide's copy names its elements' originals, copyDeckSlide);
 * 3. the same words, for text (any look: solid words can become an outline);
 * 4. the same picture, for pictures;
 * 5. the same `morph` key (PowerPoint's name for a shape), or the same drawing, for shapes.
 * Elements an animation brings in come in by it, not by the Morph.
 */
export function deckMorphPairs(from: Pick<DeckSlide, "elements">, to: Pick<DeckSlide, "elements" | "animations">): Map<string, string> {
  const pairs = new Map<string, string>();
  const used = new Set<string>();
  const animated = new Set((to.animations ?? []).map((animation) => animation.target));
  const own = to.elements.filter((element) => !animated.has(element.id) && !(element.group && animated.has(element.group)));
  const rules: ((a: DeckElement, b: DeckElement) => boolean)[] = [
    (a, b) => !!a.morph?.startsWith("!!") && a.morph === b.morph,
    (a, b) => a.kind === b.kind && (a.id === b.id || a.morph === b.id || b.morph === a.id || (!!a.morph?.startsWith("el_") && a.morph === b.morph)),
    (a, b) => a.kind === "text" && b.kind === "text" && !!wordsOf(a) && wordsOf(a) === wordsOf(b),
    (a, b) => a.kind === "picture" && b.kind === "picture" && a.file === b.file,
    (a, b) => a.kind === "shape" && b.kind === "shape" && a.shape === b.shape && ((!!a.morph && a.morph === b.morph) || (a.shape === "path" && !!a.path && a.path === b.path)),
  ];
  for (const rule of rules) {
    for (const element of own) {
      if (pairs.has(element.id)) continue;
      const match = from.elements.find((before) => !used.has(before.id) && rule(before, element));
      if (!match) continue;
      pairs.set(element.id, match.id);
      used.add(match.id);
    }
  }
  return pairs;
}

const wordsOf = (element: Extract<DeckElement, { kind: "text" }>) =>
  element.paragraphs
    .map((paragraph) => paragraph.runs.map((run) => run.text).join(""))
    .join("\n")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
