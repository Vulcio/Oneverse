import { DECK_NUMBERINGS, type DeckNumbering, type DeckParagraph } from "@oneverse/core";

/**
 * What pptxtojson leaves out of a paragraph (issue #845): where its lines
 * start, its bullet's own sign, colour, size and font, its numbering and first
 * number, where its tabs stop. `markParagraphs` works them out before it reads
 * the file, from the paragraph up through its box, its layout's and its
 * master's, and writes them at the head of the paragraph's words, as a run of
 * its own (the bullet's sign in its font and colour, which pptxtojson then
 * works out like any words'); `markedLook` reads it back.
 */

/** A mark: U+E0F0, the settings, U+E0F1, the bullet's sign, U+E0F2. The words after it may be in the same run. */
export const PARAGRAPH_MARK = /^\ue0f0([^\ue0f1]*)\ue0f1([^\ue0f2]*)\ue0f2/;
/** A line break, as words with its own size and font: pptxtojson says neither for one (issue #863). */
export const LINE_BREAK = "\ue0f3";
const EMU_PER_POINT = 12700;

interface Marked {
  /** A bullet, a number, or neither. */
  list: "bullet" | "number" | null;
  level: number;
  /** In EMUs. */
  indent: number;
  firstLine: number;
  /** Its own size, against the words'; in points under 0. */
  size?: number;
  /** Whether the sign's colour is the bullet's own. */
  colored?: boolean;
  format?: string;
  start?: number;
  /** The picture its bullet is, by its name in the package. */
  picture?: string;
  tabs?: [number, string][];
  tabEvery?: number;
}

/** PowerPoint's name for a numbering ("alphaLcParenR") as a deck's ("a)"); one of another script's as plain numbers. */
export function numberingOf(format: string): DeckNumbering {
  const [, kind, around] = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain)$/.exec(format) ?? ["", "arabic", "Period"];
  const number = ({ arabic: "1", alphaLc: "a", alphaUc: "A", romanLc: "i", romanUc: "I" } as Record<string, string>)[kind!]!;
  const written = ({ Period: `${number}.`, ParenR: `${number})`, ParenBoth: `(${number})`, Plain: number } as Record<string, string>)[around!]!;
  return DECK_NUMBERINGS.find((one) => one === written) ?? "1.";
}

const attribute = (xml: string, name: string) => new RegExp(`^<[^>]*\\b${name}="([^"]*)"`).exec(xml)?.[1];
const element = (xml: string, name: string) => new RegExp(`<a:${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</a:${name}>)`).exec(xml)?.[0];

/** A level's look in a list of styles (`a:lstStyle`, a master's `p:bodyStyle`). */
export const levelStyle = (styles: string | null | undefined, level: number) => (styles ? element(styles, `lvl${level + 1}pPr`) : undefined);

/** The first of these looks, nearest first, that says something. */
function first<T>(looks: string[], say: (look: string) => T | undefined): T | undefined {
  for (const look of looks) {
    const said = say(look);
    if (said !== undefined) return said;
  }
  return undefined;
}

/**
 * A text body's paragraphs, each marked with its look. `above`: the styles over the box's own, nearest first.
 */
export function markParagraphs(body: string, above: (string | null | undefined)[]): string {
  const own = element(body, "lstStyle");
  const marked = body.replace(/<a:p>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/g, (paragraph) => {
    // One with no words has nothing to draw before them.
    if (!/<a:t>[^<]*\S/.test(paragraph)) return paragraph;
    const pPr = /^<a:p>\s*(<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>))/.exec(paragraph)?.[1] ?? "";
    const level = Math.max(0, Math.min(8, Number(attribute(pPr, "lvl") ?? 0) || 0));
    const looks = [pPr, levelStyle(own, level), ...above.map((styles) => levelStyle(styles, level))].filter((look): look is string => !!look);
    const number = (name: string) => first(looks, (look) => (attribute(look, name) === undefined ? undefined : Number(attribute(look, name)) || 0));
    const kind = first(looks, (look) => /<a:(buNone|buChar|buAutoNum|buBlip)\b/.exec(look)?.[1]);
    const marked: Marked = { list: kind === "buAutoNum" ? "number" : kind && kind !== "buNone" ? "bullet" : null, level, indent: number("marL") ?? 0, firstLine: number("indent") ?? 0 };
    let sign = "";
    let look = "";
    if (marked.list) {
      const said = first(looks, (one) => element(one, kind!)) ?? "";
      if (marked.list === "number") {
        marked.format = attribute(said, "type") ?? "arabicPeriod";
        marked.start = Number(attribute(said, "startAt") ?? 1) || 1;
      } else {
        sign = attribute(said, "char") || "•";
        // Its name in the package, put there by `bulletPictures`.
        const picture = kind === "buBlip" ? /\br:embed="(ppt\/media\/[^"]+)"/.exec(said)?.[1] : undefined;
        if (picture) marked.picture = picture;
      }
      const color = first(looks, (one) => (/<a:buClrTx\b/.test(one) ? "" : element(one, "buClr")));
      if (color) {
        marked.colored = true;
        look += color.replace(/a:buClr\b/g, "a:solidFill");
      }
      const size = first(looks, (one) => (/<a:buSzTx\b/.test(one) ? "" : (element(one, "buSzPct") ?? element(one, "buSzPts"))));
      const value = size ? attribute(size, "val") : undefined;
      if (size && value) marked.size = size.startsWith("<a:buSzPts") ? -Number(value) / 100 : value.endsWith("%") ? parseFloat(value) / 100 : Number(value) / 100000;
      const font = first(looks, (one) => (/<a:buFontTx\b/.test(one) ? "" : element(one, "buFont")));
      const face = font && attribute(font, "typeface");
      if (face && marked.list === "bullet") look += `<a:latin typeface="${face}"/>`;
    }
    if (/<a:t>[^<]*\t/.test(paragraph)) {
      const stops = first(looks, (one) => element(one, "tabLst"));
      if (stops) marked.tabs = [...stops.matchAll(/<a:tab\b[^>]*>/g)].map(([tab]) => [Number(attribute(tab, "pos") ?? 0) || 0, attribute(tab, "algn") ?? "l"]);
      marked.tabEvery = number("defTabSz") || 914400;
    }
    if (!marked.list && !marked.indent && !marked.firstLine && !marked.tabEvery) return paragraph;
    // As big as the words it's before: pptxtojson works out room above and below from the biggest.
    const size = /<a:rPr\b[^>]*\bsz="(\d+)"/.exec(paragraph)?.[1];
    const run = `<a:r><a:rPr${size ? ` sz="${size}"` : ""}>${look}</a:rPr><a:t>\ue0f0${JSON.stringify(marked).replace(/&/g, "&amp;")}\ue0f1${sign}\ue0f2</a:t></a:r>`;
    return pPr ? paragraph.replace(pPr, () => `${pPr}${run}`) : paragraph.replace("<a:p>", () => `<a:p>${run}`);
  });
  return marked.replace(/<a:br>\s*(<a:rPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:rPr>))\s*<\/a:br>/g, (_, look: string) => `<a:r>${look}<a:t>${LINE_BREAK}</a:t></a:r>`);
}

/** A part's picture bullets naming their pictures by their place in the package, not by the part's own number for them: a slide takes its master's. */
export function bulletPictures(xml: string, target: (id: string) => string | null): string {
  return xml.replace(/<a:buBlip\b[^>]*>[\s\S]*?<\/a:buBlip>/g, (blip) => blip.replace(/\br:embed="([^"]*)"/, (named, id: string) => `r:embed="${target(id) ?? id}"`));
}

/** The pictures a text's marks name as bullets, as `markedLook` will. */
export const markedPictures = (html: string): string[] => [...html.matchAll(/picture(?:"|&quot;):(?:"|&quot;)(ppt\/media\/[^"&]+)/g)].map((match) => match[1]!);

/** A mark read back: its settings, its bullet's sign (as Unicode's own, when it was a sign font's) and that sign's colour. */
export interface ParagraphMark {
  settings: string;
  sign: string;
  /** The sign as the file has it. */
  written: string;
  color?: string;
}

/** What a paragraph's mark says of it. `scale`: canvas units a point; `size`: its first words', in canvas units. */
export function markedLook(mark: ParagraphMark, scale: number, size: number | undefined): Partial<DeckParagraph> {
  let marked: Marked;
  try {
    marked = JSON.parse(mark.settings) as Marked;
  } catch {
    return {};
  }
  const units = (emus: number) => Math.round((emus / EMU_PER_POINT) * scale * 10) / 10;
  const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  const char = marked.list === "bullet" ? bulletSign(mark.sign) : undefined;
  const said = marked.size === undefined ? 1 : marked.size > 0 ? marked.size : size ? (-marked.size * scale) / size : 1;
  // Unicode's discs and squares are drawn a third bigger than the sign fonts'.
  const share = mark.sign !== mark.written && /^[●○■□◆▲▼]$/.test(mark.sign) ? said * 0.75 : said;
  const marker = {
    ...(char && char !== "•" ? { char } : {}),
    ...(marked.list === "bullet" && marked.picture ? { file: marked.picture } : {}),
    ...(marked.list && marked.colored && mark.color ? { color: mark.color } : {}),
    ...(marked.list && Math.abs(share - 1) > 0.01 ? { size: Math.round(within(share, 0.25, 4) * 100) / 100 } : {}),
  };
  const numbering = marked.list === "number" ? numberingOf(marked.format ?? "") : undefined;
  const indent = within(units(marked.indent), 0, 20000);
  const firstLine = within(units(marked.firstLine), -20000, 20000);
  const tabs = (marked.tabs ?? []).filter(([at]) => at > 0).slice(0, 32);
  return {
    ...(marked.list ? { list: marked.list, ...(marked.level ? { level: marked.level } : {}) } : {}),
    ...(Object.keys(marker).length ? { marker } : {}),
    ...(numbering && numbering !== "1." ? { numbering } : {}),
    ...(marked.list === "number" && marked.start! > 1 ? { start: within(Math.round(marked.start!), 1, 32767) } : {}),
    // A list's item always says where its words start; other words only when it isn't the box's edge.
    ...(marked.list || indent || firstLine ? { indent, ...(firstLine ? { firstLine } : {}) } : {}),
    ...(tabs.length ? { tabs: tabs.map(([at, align]) => ({ at: within(units(at), 0, 20000), ...(align === "ctr" ? { align: "center" as const } : align === "r" || align === "dec" ? { align: "right" as const } : {}) })) } : {}),
    ...(marked.tabEvery ? { tabEvery: within(units(marked.tabEvery), 1, 20000) } : {}),
  };
}

/** A bullet's sign as any font draws it: one kept for a sign font (or a control character) that isn't known becomes a •. */
function bulletSign(sign: string): string {
  return !sign.trim() || /[\p{Cc}\p{Co}\ufffd]/u.test(sign) ? "•" : [...sign].slice(0, 2).join("");
}
