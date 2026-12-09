import { generateId, ID_PREFIXES } from "../ids/index.js";
import { textSlides } from "../screens/index.js";
import { DECK_DEFAULT_SIZE, DECK_DOCUMENT_SCHEMA, newDeckSlide, type DeckDocument, type DeckElement } from "./index.js";

/**
 * A set's text item made into a deck ("Turn into slides", issue #648): a
 * slide for each slide the screens cut it into (`textSlides`: a paragraph
 * each), its lines in a text box across the middle, its title small above
 * them - white on black, as a text item shows. From there it's a deck like
 * any: pictures, a brand, its own look.
 */
export function deckFromText(text: { title: string; body: string }, size: { width: number; height: number } = DECK_DEFAULT_SIZE): DeckDocument {
  const { width, height } = size;
  const x = Math.round(width * 0.08);
  const w = Math.round(width * 0.84);
  const title = text.title.trim();
  const box = (y: number, h: number, lines: string[], textSize: number, extra: Partial<Extract<DeckElement, { kind: "text" }>> = {}): DeckElement => ({
    id: generateId(ID_PREFIXES.slideElement),
    kind: "text",
    x,
    y: Math.round(y),
    w,
    h: Math.round(h),
    paragraphs: lines.map((line) => ({ runs: [{ text: line }], align: "center" })),
    size: Math.round(textSize),
    color: "#ffffff",
    valign: "middle",
    ...extra,
  });
  const slides = textSlides(text).map((slide) =>
    newDeckSlide({
      elements: [
        ...(title ? [box(height * 0.06, height * 0.12, [title], height * 0.045, { valign: "top", paragraphs: [{ runs: [{ text: title, bold: true }], align: "center" }] })] : []),
        ...(slide.lines.length > 0 ? [box(title ? height * 0.2 : height * 0.1, title ? height * 0.7 : height * 0.8, slide.lines, height * 0.06)] : []),
      ],
    }),
  );
  return { $schema: DECK_DOCUMENT_SCHEMA, revision: 0, size: { width, height }, slides };
}
