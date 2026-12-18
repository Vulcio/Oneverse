/**
 * Text a PDF holds but doesn't show (issue #124): some charts are made
 * with tricks a reader never sees but a PDF's text has - words joined by
 * white full stops instead of spaces ("A.thousand.generations"), a summary
 * of the song placed outside the area the page shows, words drawn
 * invisibly over a picture. pdf.js gives a page's text without its colours
 * or clipping, so this follows the page's drawing operators alongside it
 * (`page.getOperatorList()`): each letter drawn in white, fully
 * transparent, invisibly, or outside the clipped area becomes a space, so
 * what's left is what the page shows.
 */

/** pdf.js's `page.getOperatorList()`, as far as it's read here. */
export interface PdfOperatorList {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

/** pdf.js's text items, as far as they're read here: the text and where it starts, in the page's own space. */
export interface PdfTextContentItem {
  str: string;
  transform: number[];
  /** The font it's in, as the operator list names it. */
  fontName?: string;
}

type Matrix = [number, number, number, number, number, number];
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface State {
  ctm: Matrix;
  clip: Box | null;
  fill: string;
  alpha: number;
  mode: number;
  font: string;
}
interface Glyph {
  char: string;
  unseen: boolean;
  clip: Box | null;
  /** The font it's drawn in, and its code there (pdf.js's `originalCharCode`, with `fontExtraProperties`). */
  font: string;
  code: number | null;
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

/** A box in some space, as the page sees it: its corners through the matrix. */
function boxThrough(box: Box, m: Matrix): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [
    [box.x0, box.y0],
    [box.x0, box.y1],
    [box.x1, box.y0],
    [box.x1, box.y1],
  ] as const) {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const intersect = (a: Box | null, b: Box): Box => (a ? { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) } : b);

/** White, or nearly: drawn on a white page, it can't be seen. */
const blank = (hex: string) => /^#[0-9a-f]{6}$/i.test(hex) && [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) >= 0xf0);

const numbers = (value: unknown): number[] | null => {
  if (value === null || typeof value !== "object" || !("length" in value)) return null;
  const list = Array.from(value as ArrayLike<unknown>);
  return list.every((n) => typeof n === "number") ? (list as number[]) : null;
};

/** Every letter the page draws, in order, with whether it can be seen. */
function glyphsOf(operators: PdfOperatorList, OPS: Record<string, number>): Glyph[] {
  const glyphs: Glyph[] = [];
  let state: State = { ctm: [1, 0, 0, 1, 0, 0], clip: null, fill: "#000000", alpha: 1, mode: 0, font: "" };
  const stack: State[] = [];
  let clipping = false;
  for (let i = 0; i < operators.fnArray.length; i++) {
    const fn = operators.fnArray[i];
    const args = operators.argsArray[i] as unknown[] | null;
    switch (fn) {
      case OPS.save:
        stack.push(state);
        state = { ...state };
        break;
      case OPS.restore:
        state = stack.pop() ?? state;
        break;
      case OPS.transform: {
        const m = numbers(args);
        if (m && m.length === 6) state.ctm = multiply(m as Matrix, state.ctm);
        break;
      }
      case OPS.paintFormXObjectBegin: {
        stack.push(state);
        state = { ...state };
        const m = numbers(args?.[0]);
        if (m && m.length === 6) state.ctm = multiply(m as Matrix, state.ctm);
        const bbox = numbers(args?.[1]);
        if (bbox && bbox.length === 4) state.clip = intersect(state.clip, boxThrough({ x0: bbox[0]!, y0: bbox[1]!, x1: bbox[2]!, y1: bbox[3]! }, state.ctm));
        break;
      }
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipping = true;
        break;
      case OPS.constructPath: {
        // The path's extent (pdf.js gives it last); a clip takes the area it bounds.
        const minMax = numbers(args?.[args.length - 1]);
        if (clipping && minMax && minMax.length === 4 && minMax.every(Number.isFinite)) {
          state.clip = intersect(state.clip, boxThrough({ x0: minMax[0]!, y0: minMax[1]!, x1: minMax[2]!, y1: minMax[3]! }, state.ctm));
        }
        clipping = false;
        break;
      }
      case OPS.endPath:
        clipping = false;
        break;
      case OPS.setFillRGBColor:
        if (typeof args?.[0] === "string") state.fill = args[0];
        break;
      case OPS.setGState:
        for (const entry of (args?.[0] as unknown[] | undefined) ?? []) {
          if (Array.isArray(entry) && entry[0] === "ca" && typeof entry[1] === "number") state.alpha = entry[1];
        }
        break;
      case OPS.setFont:
        if (typeof args?.[0] === "string") state.font = args[0];
        break;
      case OPS.setTextRenderingMode:
        if (typeof args?.[0] === "number") state.mode = args[0];
        break;
      case OPS.showText:
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText: {
        const list = (args?.[args.length - 1] ?? []) as unknown[];
        // Mode 3 draws nothing, 7 only clips.
        const unseen = blank(state.fill) || state.alpha === 0 || state.mode === 3 || state.mode === 7;
        for (const glyph of Array.isArray(list) ? list : []) {
          const unicode = glyph && typeof glyph === "object" && "unicode" in glyph ? String((glyph as { unicode: unknown }).unicode ?? "") : "";
          const code = glyph && typeof glyph === "object" && "originalCharCode" in glyph ? (glyph as { originalCharCode: unknown }).originalCharCode : null;
          for (const char of unicode.normalize("NFKC")) glyphs.push({ char, unseen, clip: state.clip, font: state.font, code: typeof code === "number" ? code : null });
        }
        break;
      }
    }
  }
  return glyphs;
}

/**
 * Which of the drawn letters each of `chars` is (the same letter, in the
 * same order, as many as can be): the longest common run of the two, so a
 * letter the text has and the drawing doesn't (or the other way round)
 * doesn't throw the rest out. -1 where none.
 */
function matchInOrder(chars: string[], glyphs: Glyph[]): number[] {
  const n = chars.length;
  const m = glyphs.length;
  const found = new Array<number>(n).fill(-1);
  if (n === 0 || m === 0) return found;
  if (n * m > 16_000_000) {
    // Too long to compare whole: each letter among the next few drawn.
    let next = 0;
    for (let i = 0; i < n; i++) {
      for (let j = next; j < Math.min(m, next + 8); j++) {
        if (glyphs[j]!.char === chars[i]) {
          found[i] = j;
          next = j + 1;
          break;
        }
      }
    }
    return found;
  }
  // lengths[i * (m + 1) + j]: the longest common run of chars[i..] and glyphs[j..].
  const lengths = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * (m + 1) + j] =
        chars[i] === glyphs[j]!.char ? lengths[(i + 1) * (m + 1) + j + 1]! + 1 : Math.max(lengths[(i + 1) * (m + 1) + j]!, lengths[i * (m + 1) + j + 1]!);
    }
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (chars[i] === glyphs[j]!.char) found[i++] = j++;
    else if (lengths[(i + 1) * (m + 1) + j]! >= lengths[i * (m + 1) + j + 1]!) i++;
    else j++;
  }
  return found;
}

/**
 * Each text item's text with the letters the page doesn't show as spaces,
 * matched to the letters it draws in order, font by font. A letter that
 * can't be matched goes with the rest of its piece; a piece mostly hidden is
 * hidden whole. Letters a font hides behind private codes are given back
 * (see `privateLetters`).
 */
export function shownText(items: PdfTextContentItem[], operators: PdfOperatorList, OPS: Record<string, number>): string[] {
  const glyphs = glyphsOf(operators, OPS).filter((glyph) => glyph.char.trim() !== "");
  const decoded = privateLetters(glyphs);
  // Each font's letters are drawn in the order its text comes, whatever the other fonts do.
  const byFont = new Map<string, Glyph[]>();
  for (const glyph of glyphs) {
    const list = byFont.get(glyph.font);
    if (list) list.push(glyph);
    else byFont.set(glyph.font, [glyph]);
  }
  const groups = new Map<Glyph[], { item: number; char: number }[]>();
  items.forEach((item, index) => {
    const own = (item.fontName !== undefined && byFont.get(item.fontName)) || glyphs;
    const group = groups.get(own) ?? groups.set(own, []).get(own)!;
    [...item.str].forEach((char, position) => {
      if (char.trim() !== "") group.push({ item: index, char: position });
    });
  });
  // Each letter shown, hidden, or not found among the drawn ones.
  const seen = items.map((item) => [...item.str].map((): boolean | null => null));
  for (const [own, letters] of groups) {
    const found = matchInOrder(
      letters.map(({ item, char }) => [...items[item]!.str][char]!),
      own,
    );
    letters.forEach(({ item, char }, i) => {
      if (found[i]! < 0) return;
      const x = items[item]!.transform[4] ?? 0;
      const y = items[item]!.transform[5] ?? 0;
      const { unseen, clip } = own[found[i]!]!;
      const clipped = clip !== null && (x < clip.x0 - 1 || x > clip.x1 + 1 || y < clip.y0 - 1 || y > clip.y1 + 1);
      seen[item]![char] = !(unseen || clipped);
    });
  }
  return items.map((item, index) => {
    const marks = seen[index]!;
    const mostlyHidden = marks.filter((shown) => shown === false).length > marks.filter((shown) => shown === true).length;
    const out = [...item.str].map((char, i) => (char.trim() === "" ? char : mostlyHidden || marks[i] === false ? " " : char)).join("");
    const letters = item.fontName === undefined ? undefined : decoded.get(item.fontName);
    return letters ? [...out].map((char) => letters.get(char) ?? char).join("") : out;
  });
}

/**
 * The 258 glyphs a TrueType font made on a Mac (Times New Roman, Arial…)
 * has first, in their order (Apple's standard order): a glyph's number is
 * its letter.
 */
const MAC_GLYPHS =
  "    !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄¤‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇŁłŠšŽž¦ÐðÝýÞþ−×¹²³½¼¾₣ĞğİŞşĆćČčđ";

const isPrivate = (char: string) => /^[\uE000-\uF8FF]$/.test(char);
/** What words are written with. */
const WORDY = /^[\p{L}0-9 _.,;:!?'’"«»()\-–—…&/]$/u;

/**
 * Letters a PDF hides behind private codes (issue #743): sheet music laid
 * out in InDesign from Finale has its words in a TrueType font whose letters
 * all map to private characters (U+F001…) - copied, it's nonsense. The font
 * keeps its glyphs where the original font had them (a CID is the glyph's
 * number), and Times New Roman's or Arial's are in Apple's standard order,
 * so the number gives the letter. A font is read that way only when what it
 * gives looks like words (a music font's symbols don't), per font; a music
 * font's digits (a time signature's) are where a letters' font has them.
 */
function privateLetters(glyphs: Glyph[]): Map<string, Map<string, string>> {
  const byFont = new Map<string, Glyph[]>();
  for (const glyph of glyphs) {
    if (!isPrivate(glyph.char) || glyph.code === null) continue;
    const list = byFont.get(glyph.font);
    if (list) list.push(glyph);
    else byFont.set(glyph.font, [glyph]);
  }
  const fonts = new Map<string, Map<string, string>>();
  for (const [font, drawn] of byFont) {
    const letters = drawn.map((glyph) => (glyph.code! >= 3 && glyph.code! < MAC_GLYPHS.length ? MAC_GLYPHS[glyph.code!]! : ""));
    const wordy = letters.filter((letter) => letter !== "" && WORDY.test(letter)).length;
    if (wordy >= drawn.length * 0.9 && letters.some((letter) => /[aeiouy]/.test(letter))) fonts.set(font, new Map(drawn.map((glyph, i) => [glyph.char, letters[i]!])));
    else {
      // A music font keeps its digits where letters' fonts have them (a time signature's, issue #747): those alone.
      const digits = drawn.flatMap((glyph, i): [string, string][] => (/^[0-9]$/.test(letters[i]!) ? [[glyph.char, letters[i]!]] : []));
      if (digits.length) fonts.set(font, new Map(digits));
    }
  }
  return fonts;
}

/** A straight line a page draws, along or across it (a staff's line, a bar line): where it is, as the text's places are. */
export interface PdfRule {
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The straight lines a page draws across or down it (issue #745: sheet
 * music's staves and bar lines, which aren't text; #747: its repeats'
 * thick bar lines and its endings' brackets): lines stroked from one point
 * to another, rectangles up to 4 points thick (a thick bar line) and
 * lines bent at their ends up to 9 points high (an ending's bracket), at
 * least 4 points long, each as the box it fills, in the space `toPage` turns the page's into (pdf.js's
 * `viewport.transform`, as the text's places are). What a clip hides is
 * left out. Read from pdf.js's paths as it gives them since version 5
 * (`constructPath` with the drawing it ends with and its points).
 */
export function drawnLines(operators: PdfOperatorList, OPS: Record<string, number>, page: number, toPage: number[]): PdfRule[] {
  const rules: PdfRule[] = [];
  let state: { ctm: Matrix; clip: Box | null } = { ctm: (toPage.length === 6 ? toPage : [1, 0, 0, 1, 0, 0]) as Matrix, clip: null };
  const stack: (typeof state)[] = [];
  let clipping = false;
  const stroked = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const filled = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  for (let i = 0; i < operators.fnArray.length; i++) {
    const fn = operators.fnArray[i];
    const args = operators.argsArray[i] as unknown[] | null;
    switch (fn) {
      case OPS.save:
        stack.push(state);
        state = { ...state };
        break;
      case OPS.restore:
        state = stack.pop() ?? state;
        break;
      case OPS.transform: {
        const m = numbers(args);
        if (m && m.length === 6) state.ctm = multiply(m as Matrix, state.ctm);
        break;
      }
      case OPS.paintFormXObjectBegin: {
        stack.push(state);
        state = { ...state };
        const m = numbers(args?.[0]);
        if (m && m.length === 6) state.ctm = multiply(m as Matrix, state.ctm);
        const bbox = numbers(args?.[1]);
        if (bbox && bbox.length === 4) state.clip = intersect(state.clip, boxThrough({ x0: bbox[0]!, y0: bbox[1]!, x1: bbox[2]!, y1: bbox[3]! }, state.ctm));
        break;
      }
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipping = true;
        break;
      case OPS.endPath:
        clipping = false;
        break;
      case OPS.constructPath: {
        const minMax = numbers(args?.[args.length - 1]);
        if (clipping && minMax && minMax.length === 4 && minMax.every(Number.isFinite)) {
          state.clip = intersect(state.clip, boxThrough({ x0: minMax[0]!, y0: minMax[1]!, x1: minMax[2]!, y1: minMax[3]! }, state.ctm));
        }
        clipping = false;
        const draw = args?.[0];
        const data = numbers((args?.[1] as unknown[] | undefined)?.[0]);
        if (typeof draw !== "number" || !data || (!stroked.has(draw) && !filled.has(draw))) break;
        // Straight lines only (moveTo 0, lineTo 1, closePath 4): a curve is a note, a slur, a letter.
        const points: [number, number][] = [];
        let straight = true;
        for (let k = 0; k < data.length && straight; ) {
          const op = data[k++];
          if (op === 0 || op === 1) points.push([data[k++]!, data[k++]!]);
          else if (op !== 4) straight = false;
        }
        if (!straight || points.length < 2 || points.length > 5) break;
        const box = boxThrough(
          { x0: Math.min(...points.map((p) => p[0])), y0: Math.min(...points.map((p) => p[1])), x1: Math.max(...points.map((p) => p[0])), y1: Math.max(...points.map((p) => p[1])) },
          state.ctm,
        );
        const width = box.x1 - box.x0;
        const height = box.y1 - box.y0;
        const thickness = Math.min(width, height);
        const line = stroked.has(draw) && points.length === 2 ? thickness < 0.5 : thickness <= 4 || (stroked.has(draw) && !filled.has(draw) && points.length <= 4 && thickness <= 9);
        if (!line || Math.max(width, height) < 4) break;
        // Hidden by a clip: what a page keeps out of sight.
        const clip = state.clip;
        if (clip && (box.x1 < clip.x0 - 1 || box.x0 > clip.x1 + 1 || box.y1 < clip.y0 - 1 || box.y0 > clip.y1 + 1)) break;
        rules.push({ page, ...box });
        break;
      }
    }
  }
  return rules;
}
