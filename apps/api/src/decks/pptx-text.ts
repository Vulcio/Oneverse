import { DECK_LIMITS, DECK_NUMBERINGS, type DeckNumbering, type DeckParagraph, type DeckShadow, type DeckTextRun } from "@oneverse/core";
import { childOf, elementsOf, wordsIn, type XmlNode } from "./office-xml.js";
import { deckShadow, effectsOf, EMU_PER_POINT, fillNode, pictureFill, pptxColor, pptxFill, pptxShadow, shareOf, solidOf, type PaintContext, type PptxColor } from "./pptx-paint.js";
import { isSignFont, signsOf } from "./symbol-fonts.js";

/** The fonts a theme names "+mj-lt" (headings) and "+mn-lt" (the rest). */
export interface PptxFonts {
  heading: PptxFaces;
  body: PptxFaces;
}
export interface PptxFaces {
  latin?: string;
  eastAsian?: string;
}

/** What a text's looks are worked out with. */
export interface TextContext extends PaintContext {
  fonts: PptxFonts;
  /** Canvas units a point. */
  scale: number;
  /** The styles over the box's own, nearest first: each a list of looks by level (`a:lstStyle`, a master's `p:bodyStyle`…). */
  above: (XmlNode | undefined)[];
  /** Its shape's say on its colour and font (`a:fontRef`), over what the master says of any text. */
  shape?: { color?: PptxColor; font?: string; bold?: boolean; italic?: boolean };
  /** How many of `above` go before the shape's say: its placeholder's. */
  near?: number;
  /** The slide's number, for the field that shows it. */
  page?: number;
  /** The words' size and their lines' height, taken down to fit their box (`a:normAutofit`). */
  fit?: { size: number; line: number };
  /** The deck's file for a bullet's picture, by its name in the package. */
  fileOf: (ref: string) => string | undefined;
}

export interface PptxWords {
  paragraphs: DeckParagraph[];
  /** The shadow its first words have. */
  shadow?: DeckShadow;
  /** Words or paragraphs left out for length. */
  cut: boolean;
}

/** PowerPoint's single line, against the words' size (issue #863). */
const LINE = 1.2;
const round = (value: number, by = 10) => Math.round(value * by) / by;
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The first of these that says something. */
function first<T, R>(from: Iterable<T | undefined>, say: (one: T) => R | undefined): R | undefined {
  for (const one of from) {
    const said = one === undefined ? undefined : say(one);
    if (said !== undefined) return said;
  }
  return undefined;
}
const attribute = (name: string) => (node: XmlNode) => node.attrs[name];
const truth = (value: string | undefined) => value === "1" || value === "true";

/** A text body's paragraphs (`p:txBody`, `a:txBody`), every look worked out from the run up to the presentation's own. */
export function pptxWords(body: XmlNode | undefined, context: TextContext): PptxWords {
  const own = childOf(body, "a:lstStyle");
  const written = elementsOf(body).filter((one) => one.name === "a:p");
  const paragraphs: DeckParagraph[] = [];
  let shadow: DeckShadow | undefined;
  let cut = written.length > DECK_LIMITS.paragraphs;
  for (const node of written.slice(0, DECK_LIMITS.paragraphs)) {
    const made = paragraphOf(node, own, context);
    paragraphs.push(made.paragraph);
    cut ||= made.cut;
    shadow ??= made.shadow;
  }
  return { paragraphs, ...(shadow ? { shadow } : {}), cut };
}

/** The words alone, a line a paragraph (a slide's notes). */
export const plainWords = (body: XmlNode | undefined): string =>
  elementsOf(body)
    .filter((one) => one.name === "a:p")
    .map((paragraph) =>
      elementsOf(paragraph)
        .map((one) => (one.name === "a:br" ? "\n" : one.name === "a:r" || one.name === "a:fld" ? wordsIn(childOf(one, "a:t")) : ""))
        .join(""),
    )
    .join("\n")
    .trim();

/** A level's look in a list of styles. */
const levelOf = (styles: XmlNode | undefined, level: number) => childOf(styles, `a:lvl${level + 1}pPr`);

function paragraphOf(node: XmlNode, own: XmlNode | undefined, context: TextContext): { paragraph: DeckParagraph; shadow?: DeckShadow; cut: boolean } {
  const { scale } = context;
  const pPr = childOf(node, "a:pPr");
  const level = within(Math.trunc(Number(pPr?.attrs.lvl)) || 0, 0, 8);
  const above = context.above.map((styles) => levelOf(styles, level) ?? childOf(styles, "a:defPPr"));
  const near = context.near ?? 0;
  const looks = [pPr, levelOf(own, level), ...above];
  // What the words take where they don't say: Keynote gives it in the paragraph itself, which PowerPoint follows too.
  const usual: Usual = { before: [pPr, levelOf(own, level), ...above.slice(0, near)].map((look) => childOf(look, "a:defRPr")), after: above.slice(near).map((look) => childOf(look, "a:defRPr")) };

  const runs: DeckTextRun[] = [];
  let shadow: DeckShadow | undefined;
  const parts = elementsOf(node).filter((one) => one.name === "a:r" || one.name === "a:fld" || one.name === "a:br" || /^a14:m$|^m:oMath/.test(one.name));
  for (const part of parts) {
    const rPr = childOf(part, "a:rPr");
    if (part.name === "a:br") {
      // The end of a line of words is as big as they are; an empty line is its own break's size.
      const before = runs.at(-1);
      if (before && !before.text.endsWith("\n")) before.text += "\n";
      else runs.push({ ...lookOf(rPr, usual, context).run, text: "\n" });
      continue;
    }
    const words = part.name === "a:fld" && /^slidenum$/i.test(part.attrs.type ?? "") && context.page ? String(context.page) : wordsIn(part.name === "a:r" || part.name === "a:fld" ? childOf(part, "a:t") : part);
    // A line break inside a run is a vertical tab, or its code written out.
    const text = words.replace(/_x000B_|\v/gi, "\n").replace(/[^\P{Cc}\t\n]/gu, "");
    if (!text) continue;
    const look = lookOf(rPr, usual, context);
    if (text.trim()) shadow ??= deckShadow(pptxShadow(first([rPr, ...usual.before, ...usual.after], effectsOf), context), 0, scale);
    for (const one of inTheirFonts(text, look)) runs.push(one);
  }
  if (!runs.length || runs.at(-1)!.text.endsWith("\n")) {
    // An empty line keeps the room of the words that would be typed there.
    const last = runs.at(-1);
    const look = { ...(last ?? lookOf(childOf(node, "a:endParaRPr"), usual, context).run), text: "\u00a0" };
    delete look.link;
    runs.push(look);
  }

  const merged = runs.reduce<DeckTextRun[]>((all, run) => {
    const last = all.at(-1);
    if (last && sameLook(last, run)) last.text += run.text;
    else all.push({ ...run });
    return all;
  }, []);
  const kept = merged.slice(0, DECK_LIMITS.runs).map((run) => ({ ...run, text: run.text.slice(0, DECK_LIMITS.text) }));
  const cut = merged.length > kept.length || merged.some((run) => run.text.length > DECK_LIMITS.text);

  const biggest = Math.max(...kept.map((run) => run.size ?? 0));
  const spacing = (name: string) => first(looks, (look) => childOf(look, name));
  const [share, points] = [(node: XmlNode | undefined) => shareOf(childOf(node, "a:spcPct")?.attrs.val), (node: XmlNode | undefined) => (childOf(node, "a:spcPts") ? (Number(childOf(node, "a:spcPts")!.attrs.val) || 0) / 100 : undefined)];
  const line = spacing("a:lnSpc");
  const exact = points(line);
  const height = LINE * Math.max(0.2, (share(line) ?? 1) * (context.fit?.line ?? 1));
  const room = (name: string) => {
    const said = spacing(name);
    const units = Math.round(points(said) !== undefined ? points(said)! * scale : (share(said) ?? 0) * LINE * biggest);
    return units > 0 ? Math.min(1000, units) : undefined;
  };
  const [before, after] = [room("a:spcBef"), room("a:spcAft")];
  const align = first(looks, attribute("algn"));
  const words = kept.find((run) => run.text.trim());
  return {
    paragraph: {
      runs: kept,
      ...(exact ? { lineExact: within(round(exact * scale), 1, 2000) } : { lineHeight: round(within(height, 0.5, 4), 100) }),
      ...(before ? { spaceBefore: before } : {}),
      ...(after ? { spaceAfter: after } : {}),
      ...(align === "ctr" ? { align: "center" as const } : align === "r" ? { align: "right" as const } : align && align !== "l" ? { align: "justify" as const } : {}),
      ...(words ? listLook(looks, level, words, kept.some((run) => run.text.includes("\t")), context) : {}),
    },
    ...(shadow ? { shadow } : {}),
    cut,
  };
}

// Runs ---------------------------------------------------------------------

/** The looks a run takes where it doesn't say: nearer than its shape's say, and further. */
interface Usual {
  before: (XmlNode | undefined)[];
  after: (XmlNode | undefined)[];
}
interface RunLook {
  run: Omit<DeckTextRun, "text">;
  capitals?: "all" | "small";
  eastAsian?: string;
  /** The font its signs are from (`a:sym`). */
  signs?: string;
}

function lookOf(rPr: XmlNode | undefined, usual: Usual, context: TextContext): RunLook {
  const { scale, shape } = context;
  const all = [rPr, ...usual.before, ...usual.after];
  const say = (name: string) => first(all, attribute(name));
  /** Asked of the nearer looks, then of its shape, then of the rest. */
  const through = <T>(read: (look: XmlNode) => T | undefined, given: T | undefined) => first([rPr, ...usual.before], read) ?? given ?? first(usual.after, read);

  const link = childOf(rPr, "a:hlinkClick");
  const address = link?.attrs["r:id"] ? context.part?.rels.get(link.attrs["r:id"]) : undefined;
  const linked = !!address && address.kind === "hyperlink";
  // A link is in the theme's colour for them, unless it's said to keep its words'.
  const kept = linked && /^tx$/.test(first(elementsOf(childOf(link, "a:extLst")).flatMap(elementsOf), attribute("val")) ?? "");

  const painted = through((look) => {
    const node = fillNode(look);
    const fill = node && pptxFill(node, context);
    return fill && fill.kind !== "picture" ? fill : undefined;
  }, shape?.color && { kind: "solid" as const, color: shape.color });
  const ink = linked && !kept && context.colors.hlink ? { color: `#${context.colors.hlink}`, alpha: 1 } : painted?.kind === "solid" ? painted.color : painted?.kind === "gradient" ? { color: solidOf(painted.gradient), alpha: 1 } : undefined;
  // Words with no fill and a line of a colour are drawn as their outline.
  const outline = !ink || ink.alpha === 0 ? pptxColor(childOf(first(all, (look) => childOf(look, "a:ln")), "a:solidFill"), context) : undefined;

  const face = (name: string) => through((look) => childOf(look, name)?.attrs.typeface || undefined, name === "a:latin" ? shape?.font : undefined);
  const font = fontOf(face("a:latin") ?? "+mn-lt", context.fonts);
  const size = within((Number(say("sz")) || 1800) / 100, 1, 4000) * (context.fit?.size ?? 1);
  const spacing = Number(say("spc")) || 0;
  const baseline = shareOf(say("baseline")) ?? 0;
  const capitals = say("cap");
  const bold = through(attribute("b"), shape?.bold === undefined ? undefined : shape.bold ? "1" : "0");
  const italic = through(attribute("i"), shape?.italic === undefined ? undefined : shape.italic ? "1" : "0");
  return {
    run: {
      ...(truth(bold) ? { bold: true } : {}),
      ...(truth(italic) ? { italic: true } : {}),
      ...((say("u") ?? "none") !== "none" || (linked && !kept) ? { underline: true } : {}),
      color: ink && ink.alpha > 0 ? ink.color : (outline?.color ?? "#000000"),
      ...(outline ? { outline: outline.color } : {}),
      size: within(round(size * scale), 1, 1000),
      ...(font ? { font: font.slice(0, 80) } : {}),
      ...(spacing ? { letterSpacing: within(round((spacing / 100) * scale), -100, 200) } : {}),
      ...(baseline ? { script: baseline > 0 ? ("super" as const) : ("sub" as const) } : {}),
      ...(address?.outside && /^https?:\/\//i.test(address.target) ? { link: address.target.slice(0, 500) } : {}),
    },
    ...(capitals === "all" || capitals === "small" ? { capitals } : {}),
    eastAsian: fontOf(face("a:ea") ?? "+mn-ea", context.fonts),
    signs: fontOf(childOf(rPr, "a:sym")?.attrs.typeface, context.fonts),
  };
}

/** A font as a run names it: the theme's for "+mj-lt" and its like. */
export function fontOf(named: string | undefined, fonts: PptxFonts): string | undefined {
  const [, which, script] = /^\+(mj|mn)-(lt|ea|cs)$/.exec(named ?? "") ?? [];
  if (!which) return named?.trim() || undefined;
  const faces = which === "mj" ? fonts.heading : fonts.body;
  return (script === "lt" ? faces.latin : faces.eastAsian) || undefined;
}

const EAST_ASIAN = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe6f\uff00-\uffef\u{20000}-\u{323af}]/u;
const LETTER = /[\p{L}\p{N}]/u;

/** A run's words cut where their font changes: East Asian ones in theirs, a sign font's as Unicode's own, small capitals smaller. */
function inTheirFonts(text: string, { run, capitals, eastAsian, signs }: RunLook): DeckTextRun[] {
  const symbols = signs && /[\uf000-\uf0ff]/.test(text) ? signs : run.font;
  const shown = symbols ? signsOf(symbols, text) : null;
  if (shown !== null) {
    const look = { ...run };
    delete look.font;
    return [{ ...look, text: shown }];
  }
  const pieces: DeckTextRun[] = [];
  const add = (piece: DeckTextRun) => pieces.push(piece);
  const cased = (words: string, look: Omit<DeckTextRun, "text">) => {
    if (capitals === "all") return add({ ...look, text: words.toUpperCase() });
    if (capitals !== "small") return add({ ...look, text: words });
    for (const [, small, rest] of words.matchAll(/(\p{Ll}+)|(\P{Ll}+)/gu)) add(small ? { ...look, size: round((look.size ?? 36) * 0.8), text: small.toUpperCase() } : { ...look, text: rest! });
  };
  if (!eastAsian || eastAsian === run.font || !EAST_ASIAN.test(text)) cased(text, run);
  else {
    let asian = EAST_ASIAN.test([...text].find((letter) => LETTER.test(letter)) ?? "");
    let words = "";
    const done = () => {
      if (words) cased(words, asian ? { ...run, font: eastAsian.slice(0, 80) } : run);
      words = "";
    };
    for (const letter of text) {
      const its = EAST_ASIAN.test(letter);
      if (its !== asian && (its || LETTER.test(letter))) {
        done();
        asian = its;
      }
      words += letter;
    }
    done();
  }
  return pieces;
}

const LOOKS = ["bold", "italic", "underline", "color", "size", "font", "link", "letterSpacing", "outline", "script"] as const satisfies (keyof DeckTextRun)[];
const sameLook = (a: DeckTextRun, b: DeckTextRun) => LOOKS.every((one) => a[one] === b[one]);

// Lists and tabs (issue #845) ----------------------------------------------

/** PowerPoint's name for a numbering ("alphaLcParenR") as a deck's ("a)"); one of another script's as plain numbers. */
export function numberingOf(format: string): DeckNumbering {
  const [, kind, around] = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain)$/.exec(format) ?? ["", "arabic", "Period"];
  const number = ({ arabic: "1", alphaLc: "a", alphaUc: "A", romanLc: "i", romanUc: "I" } as Record<string, string>)[kind!]!;
  const written = ({ Period: `${number}.`, ParenR: `${number})`, ParenBoth: `(${number})`, Plain: number } as Record<string, string>)[around!]!;
  return DECK_NUMBERINGS.find((one) => one === written) ?? "1.";
}

/** Where a paragraph's lines start, its bullet or its number, and where its tabs stop. */
function listLook(looks: (XmlNode | undefined)[], level: number, words: DeckTextRun, tabbed: boolean, context: TextContext): Partial<DeckParagraph> {
  const { scale } = context;
  const units = (emus: number) => round((emus / EMU_PER_POINT) * scale);
  const number = (name: string) => first(looks, (look) => (look.attrs[name] === undefined ? undefined : Number(look.attrs[name]) || 0));
  /** The nearest look's say on something that may be left to the words' (`text`). */
  const choice = (names: string[], text: string) => {
    const found = first(looks, (look) => elementsOf(look).find((one) => names.includes(one.name) || one.name === text));
    return found?.name === text ? undefined : found;
  };
  const said = choice(["a:buChar", "a:buAutoNum", "a:buBlip"], "a:buNone");
  const list = said && (said.name === "a:buAutoNum" ? ("number" as const) : ("bullet" as const));
  const indent = within(units(number("marL") ?? 0), 0, 20000);
  const firstLine = within(units(number("indent") ?? 0), -20000, 20000);

  let look: Partial<DeckParagraph> = {};
  if (list) {
    const font = fontOf(choice(["a:buFont"], "a:buFontTx")?.attrs.typeface, context.fonts);
    const written = said!.attrs.char || "•";
    const sign = font && isSignFont(font) ? (signsOf(font, written) ?? "•") : written;
    const char = list === "bullet" ? bulletSign(sign) : undefined;
    const size = choice(["a:buSzPct", "a:buSzPts"], "a:buSzTx");
    const asked = !size ? 1 : size.name === "a:buSzPct" ? (shareOf(size.attrs.val) ?? 1) : (Number(size.attrs.val) / 100 || 18) / ((words.size ?? 36) / scale);
    // Unicode's discs and squares are drawn a third bigger than the sign fonts'.
    const share = sign !== written && /^[●○■□◆▲▼]$/.test(sign) ? asked * 0.75 : asked;
    const color = pptxColor(choice(["a:buClr"], "a:buClrTx"), context);
    const picture = said!.name === "a:buBlip" ? pictureFill(said!, context).ref : null;
    const file = picture ? context.fileOf(picture) : undefined;
    const marker = {
      ...(char && char !== "•" ? { char } : {}),
      ...(file ? { file } : {}),
      ...(color ? { color: color.color } : {}),
      ...(Math.abs(share - 1) > 0.01 ? { size: round(within(share, 0.25, 4), 100) } : {}),
    };
    const numbering = list === "number" ? numberingOf(said!.attrs.type ?? "arabicPeriod") : undefined;
    const start = list === "number" ? Math.round(Number(said!.attrs.startAt) || 1) : 1;
    look = {
      list,
      ...(level ? { level } : {}),
      ...(Object.keys(marker).length ? { marker } : {}),
      ...(numbering && numbering !== "1." ? { numbering } : {}),
      ...(start > 1 ? { start: Math.min(32767, start) } : {}),
    };
  }
  const stops = tabbed ? elementsOf(first(looks, (one) => childOf(one, "a:tabLst"))).flatMap(({ attrs }) => (Number(attrs.pos) > 0 ? [{ at: within(units(Number(attrs.pos)), 0, 20000), ...(attrs.algn === "ctr" ? { align: "center" as const } : attrs.algn === "r" || attrs.algn === "dec" ? { align: "right" as const } : {}) }] : [])).slice(0, 32) : [];
  return {
    ...look,
    // A list's item always says where its words start; other words only when it isn't the box's edge.
    ...(list || indent || firstLine ? { indent, ...(firstLine ? { firstLine } : {}) } : {}),
    ...(stops.length ? { tabs: stops } : {}),
    ...(tabbed ? { tabEvery: within(units(number("defTabSz") || 914400), 1, 20000) } : {}),
  };
}

/** A bullet's sign as any font draws it: one kept for a sign font (or a control character) that isn't known becomes a •. */
function bulletSign(sign: string): string {
  return !sign.trim() || /[\p{Cc}\p{Co}\ufffd]/u.test(sign) ? "•" : [...sign].slice(0, 2).join("");
}
