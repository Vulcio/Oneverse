import type { DeckElement } from "./index.js";

type TextBox = Extract<DeckElement, { kind: "text" }>;

/**
 * How much room a text box's words take, worked out without drawing them
 * (issue #860): each letter by how wide it is in a plain sans serif, words
 * wrapped as a browser does. Near enough to tell words that don't fit from
 * words that do; the exact size is the font's, on the screen.
 */

const WIDTHS: [letters: string, width: number][] = [
  ["iljI|!.,:;'`’‘", 0.27],
  ["frt()[]{}/\\-\" “”", 0.33],
  ["scJkzvxyL*°", 0.51],
  ["abdeghnopqu0123456789FTZ?$€", 0.57],
  ["ABEKPSVXYRCDHNUw&+=<>~", 0.69],
  ["GOQMm%", 0.82],
  ["W@—…", 0.97],
];
const WIDTH = new Map(WIDTHS.flatMap(([letters, width]) => [...letters].map((letter) => [letter, width] as const)));
/** A letter with an accent is as wide as without; one from another writing (Chinese, an emoji) is a square. */
const widthOf = (letter: string) => WIDTH.get(letter) ?? WIDTH.get(letter.normalize("NFD")[0]!) ?? (letter.codePointAt(0)! > 0x2e80 ? 1 : 0.58);

/** The height of a line when nothing says: most fonts' own. */
const LINE = 1.2;

/** The words' width and height, wrapped in the box (`w` is over the box's when a word alone is, or its lines don't wrap). */
export function deckTextSize(box: TextBox): { w: number; h: number } {
  let [width, height] = [0, 0];
  box.paragraphs.forEach((paragraph, index) => {
    const indent = paragraph.indent ?? (paragraph.list ? box.size * 1.2 * ((paragraph.level ?? 0) + 1) : 0);
    let [line, lines, tallest] = [0, 1, paragraph.runs.length ? 0 : box.size];
    // Each word with the look it's in; a space goes with the word before it.
    for (const run of paragraph.runs) {
      const size = run.size ?? box.size;
      tallest = Math.max(tallest, size);
      const heavy = (run.bold ?? box.bold) ? 1.07 : 1;
      for (const word of run.text.split(/(?<=\s)/)) {
        const long = [...word].reduce((sum, letter) => sum + widthOf(letter) * size * heavy + (run.letterSpacing ?? box.letterSpacing ?? 0), 0);
        const bare = long - (/\s$/.test(word) ? widthOf(" ") * size : 0);
        if (!box.nowrap && line > 0 && indent + line + bare > box.w) {
          lines += 1;
          line = 0;
        }
        line += long;
        width = Math.max(width, indent + line - (long - bare));
        if (word.includes("\n")) {
          lines += 1;
          line = 0;
        }
      }
    }
    height += lines * (paragraph.lineExact ?? tallest * (paragraph.lineHeight ?? box.lineHeight ?? LINE)) + (index ? (paragraph.spaceBefore ?? 0) : 0) + (paragraph.spaceAfter ?? 0);
  });
  return { w: width, h: height };
}

/** Where a text box's letters are in it: from the top of the first line's to the foot of the last one's, not the room its lines leave around them. */
export function deckTextArea(box: TextBox): { x: number; y: number; w: number; h: number } {
  const size = deckTextSize(box);
  const align = box.paragraphs[0]?.align ?? "left";
  const { w } = size;
  const above = Math.min(size.h, box.size) * 0.2;
  const h = size.h - above * 1.5;
  return { x: box.x + (align === "center" ? (box.w - w) / 2 : align === "right" ? box.w - w : 0), y: box.y + above + (box.valign === "middle" ? (box.h - size.h) / 2 : box.valign === "bottom" ? box.h - size.h : 0), w, h };
}
