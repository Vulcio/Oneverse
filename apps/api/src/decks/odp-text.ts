import { over, together, type OdpProps, type OdpScope, type OdpStyle, type OdpStyles } from "./odp-styles.js";
import { colorOf, elementsOf, lengthOf, shareOf, childOf, wordsIn, type OdpNode } from "./odp-xml.js";
import { escapeXml } from "./ppt-xml.js";

const EMU_PER_POINT = 12700;
const points = (emu: number) => emu / EMU_PER_POINT;

/** How words look. Sizes and spaces in points. */
export interface OdpRunLook {
  size: number;
  color: string;
  alpha?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font?: string;
  /** Raised (over 0) or lowered. */
  script?: number;
  caps?: "all" | "small";
  spacing?: number;
  /** A shadow under the words: across and down. */
  shadow?: [number, number];
}

export interface OdpRun {
  text: string;
  look: OdpRunLook;
  link?: string;
}

/** A paragraph: its words, and how they're set. Places in EMU, spaces in points. */
export interface OdpParagraph {
  level: number;
  align: "l" | "ctr" | "r" | "just";
  /** Where its lines start, and its first one against them. */
  left: number;
  first: number;
  before: number;
  after: number;
  /** A share of the usual, or points under 0. */
  line: number;
  rightToLeft: boolean;
  tabs: { at: number; kind: string }[];
  tabEvery?: number;
  bullet?: { char: string; font?: string; color?: string; size?: number } | { numbering: string; start: number; color?: string; size?: number };
  runs: OdpRun[];
  end: OdpRunLook;
  /** The names an animation may call it by. */
  ids: string[];
}

/** What a text is written with: its box's styles, and what its fields say. */
export interface OdpTextLook {
  scope: OdpScope;
  /** The styles its paragraphs take after, the furthest first, by how deep in a list they are (from 0). */
  under: (level: number) => OdpStyle[];
  /** The lists of its box, for words in none of their own. */
  lists?: OdpNode | undefined;
  /** What's behind it, for words whose colour is what shows on it. */
  behind: string;
  field: (name: string) => string;
}

const MOST_LEVELS = 9;

/** The paragraphs in a box (or a table's cell), lists and all. */
export function readWords(box: OdpNode, styles: OdpStyles, look: OdpTextLook): OdpParagraph[] {
  const found: OdpParagraph[] = [];
  /** The number each level of a list was told to start from. */
  const starts: number[] = [];
  const walk = (node: OdpNode, level: number, list: OdpNode | undefined, header: boolean) => {
    for (const one of elementsOf(node)) {
      if (one.name === "text:p" || one.name === "text:h") found.push(paragraphOf(one, styles, look, Math.max(0, level), level >= 0 && !header ? list : undefined, starts, level >= 0 ? list : undefined));
      else if (one.name === "text:list") {
        const deeper = Math.min(MOST_LEVELS - 1, level + 1);
        const own = styles.list(one.attrs["text:style-name"], look.scope) ?? list ?? look.lists;
        walk(one, deeper, own, header);
      } else if (one.name === "text:list-item") {
        const start = Number(one.attrs["text:start-value"]);
        if (start > 0) starts[level] = start;
        walk(one, level, list, false);
      } else if (one.name === "text:list-header") walk(one, level, list, true);
      else if (one.name === "text:section") walk(one, level, list, header);
    }
  };
  walk(box, -1, undefined, false);
  return found;
}

const NUMBERS: Record<string, string> = { "1": "arabic", a: "alphaLc", A: "alphaUc", i: "romanLc", I: "romanUc" };

/** Signs OpenOffice's own fonts (StarSymbol, OpenSymbol) keep in places of their own, as Unicode's. */
const OWN_SIGNS: Record<string, string> = { "\ue00a": "■", "\ue00c": "◆" };

/** A list's level, as a bullet or a number; and how much room it takes. */
function markerOf(level: OdpNode, startAt: number | undefined): Pick<OdpParagraph, "bullet"> {
  const text = childOf(level, "style:text-properties")?.attrs ?? {};
  const size = shareOf(text["fo:font-size"]) ?? shareOf(level.attrs["text:bullet-relative-size"]);
  const color = text["style:use-window-font-color"] === "true" ? undefined : colorOf(text["fo:color"]);
  const look = { ...(color ? { color } : {}), ...(size && Math.abs(size - 1) > 0.01 ? { size } : {}) };
  if (level.name === "text:list-level-style-number") {
    const kind = NUMBERS[level.attrs["style:num-format"] ?? ""];
    if (!kind) return {};
    const [before, after] = [level.attrs["style:num-prefix"]?.trim() ?? "", level.attrs["style:num-suffix"]?.trim() ?? ""];
    const around = after.startsWith(")") ? (before.endsWith("(") ? "ParenBoth" : "ParenR") : after || kind !== "arabic" ? "Period" : "Plain";
    return { bullet: { numbering: `${kind}${around}`, start: Math.max(1, Math.min(32767, startAt ?? (Number(level.attrs["text:start-value"]) || 1))), ...look } };
  }
  // A picture for a bullet is shown as a plain one.
  const char = level.name === "text:list-level-style-image" ? "•" : [...(level.attrs["text:bullet-char"] ?? "")][0];
  if (!char?.trim()) return {};
  const font = (text["fo:font-family"] ?? text["style:font-name"] ?? "").replace(/["']/g, "").trim();
  const own = /^(star|open)symbol$/i.test(font);
  return { bullet: { char: own ? (OWN_SIGNS[char] ?? char) : char, ...(font && !own ? { font } : {}), ...look } };
}

function paragraphOf(node: OdpNode, styles: OdpStyles, look: OdpTextLook, level: number, list: OdpNode | undefined, starts: number[], placed: OdpNode | undefined): OdpParagraph {
  const chain = [...look.under(level), ...styles.chain("paragraph", node.attrs["text:style-name"], look.scope)];
  const props = together(chain, "paragraph");
  const under = together(chain, "text");
  const end = runLook(under, styles, look);
  const listLevel = placed && elementsOf(placed).find((one) => one.attrs["text:level"] === String(level + 1));
  const room = childOf(listLevel, "style:list-level-properties");
  const aligned = childOf(room, "style:list-level-label-alignment");
  const [margin, indent] = [lengthOf(props["fo:margin-left"]) ?? 0, lengthOf(props["fo:text-indent"]) ?? 0];
  let [left, first] = [margin, indent];
  if (room && aligned && room.attrs["text:list-level-position-and-space-mode"] === "label-alignment") [left, first] = [lengthOf(aligned.attrs["fo:margin-left"]) ?? 0, lengthOf(aligned.attrs["fo:text-indent"]) ?? 0];
  else if (room) {
    // Its bullet, then its words after the least room a bullet has; its own margin moves both.
    const [before, label] = [lengthOf(room.attrs["text:space-before"]) ?? 0, lengthOf(room.attrs["text:min-label-width"]) ?? 0];
    left = margin + before + label;
    first = indent - label;
  }
  const line = props["fo:line-height"];
  const share = shareOf(line);
  const exact = share === undefined ? lengthOf(line) : undefined;
  const align = props["fo:text-align"] ?? "start";
  const rightToLeft = /^rl/.test(props["style:writing-mode"] ?? "");
  const [start, finish] = rightToLeft ? (["r", "l"] as const) : (["l", "r"] as const);
  const tabs = (props.tabs ? props.tabs.split(";") : []).map((tab) => tab.split("|")).map(([at, kind]) => ({ at: Number(at) + Math.max(0, left), kind: { center: "ctr", right: "r", char: "dec" }[kind ?? ""] ?? "l" }));
  const every = lengthOf(props["style:tab-stop-distance"] ?? props["loext:tab-stop-distance"]);
  const runs = runsOf(node, under, styles, look);
  return {
    level,
    align: align === "center" ? "ctr" : align === "justify" ? "just" : align === "end" ? finish : align === "right" ? "r" : align === "left" ? "l" : start,
    left: Math.max(0, left),
    first: Math.max(first, -Math.max(0, left)),
    before: points(Math.max(0, lengthOf(props["fo:margin-top"]) ?? 0)),
    after: points(Math.max(0, lengthOf(props["fo:margin-bottom"]) ?? 0)),
    line: exact ? -points(exact) : (share ?? 1),
    rightToLeft,
    tabs,
    ...(every ? { tabEvery: every } : {}),
    ...(list && listLevel ? markerOf(listLevel, starts[level]) : {}),
    runs,
    end: runs.at(-1)?.look ?? end,
    ids: [node.attrs["xml:id"], node.attrs["text:id"]].filter((id): id is string => !!id),
  };
}

/** The words of a paragraph, a run for each look. A line broken in it is a "\v". */
function runsOf(paragraph: OdpNode, under: OdpProps, styles: OdpStyles, look: OdpTextLook): OdpRun[] {
  const runs: OdpRun[] = [];
  const add = (text: string, props: OdpProps, link: string | undefined) => {
    const last = runs.at(-1);
    const own = runLook(props, styles, look);
    if (last && last.link === link && JSON.stringify(last.look) === JSON.stringify(own)) last.text += text;
    else if (text) runs.push({ text, look: own, ...(link ? { link } : {}) });
  };
  /** Spaces at a line's start, and after another, aren't there: the standard has an element for those that are. */
  let spaced = true;
  const walk = (node: OdpNode, props: OdpProps, link: string | undefined) => {
    for (const one of node.children) {
      if (typeof one === "string") {
        let text = one.replace(/[ \t\r\n]+/g, " ");
        if (spaced) text = text.replace(/^ /, "");
        if (!text) continue;
        spaced = text.endsWith(" ");
        add(text, props, link);
        continue;
      }
      switch (one.name) {
        case "text:s":
          add(" ".repeat(Math.max(1, Math.min(1000, Number(one.attrs["text:c"] ?? 1) || 1))), props, link);
          break;
        case "text:tab":
          add("\t", props, link);
          break;
        case "text:line-break":
          add("\v", props, link);
          spaced = true;
          break;
        case "text:span":
          walk(one, styles.chain("text", one.attrs["text:style-name"], look.scope).reduce((all, style) => over(all, style.props.text), props), link);
          break;
        case "text:a":
          walk(one, props, one.attrs["xlink:href"] || link);
          break;
        case "text:note":
        case "office:annotation":
        case "office:annotation-end":
        case "text:bookmark":
          break;
        case "presentation:header":
        case "presentation:footer":
        case "presentation:date-time":
        case "text:page-number":
        case "text:page-count": {
          const said = look.field(one.name);
          if (said) add(said, props, link);
          spaced = false;
          break;
        }
        default: {
          // A field (the day, who wrote it, the file's name): what it said when it was saved.
          const said = wordsIn(one);
          if (said) add(said, props, link);
          if (said) spaced = false;
        }
      }
    }
  };
  walk(paragraph, under, undefined);
  return runs;
}

/** How words look, from all their styles say. */
export function runLook(props: OdpProps, styles: OdpStyles, look: Pick<OdpTextLook, "behind">): OdpRunLook {
  const size = points(lengthOf(props["fo:font-size"]) ?? 18 * EMU_PER_POINT);
  const [raised, share] = (props["style:text-position"] ?? "").trim().split(/\s+/);
  const script = raised === "super" ? 33 : raised === "sub" ? -33 : Math.round((shareOf(raised) ?? 0) * 100);
  const opacity = shareOf(props["loext:opacity"]);
  const spacing = lengthOf(props["fo:letter-spacing"]);
  const font = styles.font(props);
  const shadow = /^\s*([-\d.]+\w+)\s+([-\d.]+\w+)/.exec(props["fo:text-shadow"] ?? "");
  const weight = props["fo:font-weight"] ?? "";
  const lined = (kind: string) => !["", "none"].includes(props[`style:text-${kind}-style`] ?? "") || !["", "none"].includes(props[`style:text-${kind}-type`] ?? "");
  const own = colorOf(props["fo:color"]);
  return {
    // Words neither raised nor lowered but smaller are only smaller.
    size: Math.max(1, Math.min(4000, Math.round(size * (script ? 1 : (shareOf(share) ?? 1)) * 10) / 10)),
    color: own ?? (dark(look.behind) ? "ffffff" : "000000"),
    // The colour that suits what's behind is written as see-through, and isn't.
    ...(own && opacity !== undefined && opacity < 1 ? { alpha: opacity } : {}),
    ...(weight === "bold" || Number(weight) >= 600 ? { bold: true } : {}),
    ...(/italic|oblique/.test(props["fo:font-style"] ?? "") ? { italic: true } : {}),
    ...(lined("underline") ? { underline: true } : {}),
    ...(lined("line-through") ? { strike: true } : {}),
    ...(font ? { font } : {}),
    ...(script ? { script: Math.max(-100, Math.min(100, script)) } : {}),
    ...(props["fo:text-transform"] === "uppercase" ? { caps: "all" as const } : props["fo:font-variant"] === "small-caps" ? { caps: "small" as const } : {}),
    ...(spacing ? { spacing: points(spacing) } : {}),
    ...(shadow && props["fo:text-shadow"] !== "none" ? { shadow: [points(lengthOf(shadow[1]) ?? 0), points(lengthOf(shadow[2]) ?? 0)] as [number, number] } : {}),
  };
}

/** Whether white words show on a colour better than black ones, as LibreOffice reckons it: its own blue takes black ones. */
export const dark = (color: string) => brightness(color) <= (color === "729fcf" ? 62 : 156);
const brightness = (color: string) => parseInt(color.slice(0, 2), 16) * 0.3 + parseInt(color.slice(2, 4), 16) * 0.59 + parseInt(color.slice(4, 6), 16) * 0.11;

// Its room -------------------------------------------------------------------

/** About how wide a letter is, as a share of its size: enough to tell words that fit from words that don't. */
function letterWidth(char: string): number {
  if (/[ .,:;!'|iljI\u2019]/.test(char)) return 0.27;
  if (/[frt()[\]/\\-]/.test(char)) return 0.35;
  if (/[mwMW@%]/.test(char)) return 0.86;
  if (/[A-Z&ÀÂÇÉÈÊËÎÏÔÙÛÜ]/.test(char)) return 0.68;
  if (/[\u1100-\ud7ff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1;
  return 0.54;
}

/** About how high paragraphs are in a box this wide, in points, their words at a share of their size. */
export function heightOf(paragraphs: OdpParagraph[], width: number, scale = 1): number {
  return paragraphs.reduce((height, paragraph, index) => {
    const room = Math.max(1, width - points(paragraph.left));
    let lines = 1;
    let along = points(Math.max(0, paragraph.first));
    let largest = paragraph.runs.length ? 0 : paragraph.end.size;
    for (const { text, look } of paragraph.runs) {
      largest = Math.max(largest, look.size);
      for (const word of text.match(/\v|[^\s\v]+[ \t]*|[ \t]+/g) ?? []) {
        if (word === "\v") {
          lines += 1;
          along = 0;
          continue;
        }
        const wide = (part: string) => [...part].reduce((sum, char) => sum + letterWidth(look.caps ? char.toUpperCase() : char), 0) * look.size * scale * (look.bold ? 1.06 : 1) + part.length * (look.spacing ?? 0) * scale;
        if (along && along + wide(word.trimEnd()) > room) {
          lines += 1;
          along = 0;
        }
        along += wide(word);
      }
    }
    const each = paragraph.line < 0 ? -paragraph.line : paragraph.line * largest * 1.17;
    return height + lines * each * scale + (index ? paragraph.before * scale : 0) + (index < paragraphs.length - 1 ? paragraph.after * scale : 0);
  }, 0);
}

/** Paragraphs with their words, and the room round them, at a share of their size. */
export function scaled(paragraphs: OdpParagraph[], scale: number): OdpParagraph[] {
  if (scale === 1) return paragraphs;
  const look = (one: OdpRunLook): OdpRunLook => ({ ...one, size: Math.max(1, Math.round(one.size * scale * 10) / 10), ...(one.spacing ? { spacing: one.spacing * scale } : {}) });
  return paragraphs.map((one) => ({ ...one, before: one.before * scale, after: one.after * scale, line: one.line < 0 ? one.line * scale : one.line, runs: one.runs.map((run) => ({ ...run, look: look(run.look) })), end: look(one.end) }));
}

/** The share of their size words "shrunk to fit" have in a box, in points. */
export function shrunk(paragraphs: OdpParagraph[], width: number, height: number): number {
  // A line's height is only about known: what's a little over is left as it is.
  const most = height * 1.06;
  let scale = 1;
  while (scale > 0.25 && heightOf(paragraphs, width, scale) > most) scale -= 0.025;
  return Math.round(scale * 1000) / 1000;
}

// Written --------------------------------------------------------------------

const colorXml = (color: string, alpha?: number) => (alpha === undefined ? `<a:srgbClr val="${color}"/>` : `<a:srgbClr val="${color}"><a:alpha val="${Math.round(alpha * 100000)}"/></a:srgbClr>`);

/** A run's look (`a:rPr`, `a:defRPr`, `a:endParaRPr`). */
export function runXml(look: OdpRunLook, tag = "a:rPr", link: string | null = null): string {
  const [across, down] = look.shadow ?? [0, 0];
  const way = Math.round(((Math.atan2(down, across) * 180) / Math.PI + 360) * 60000) % 21600000;
  const shadow = look.shadow ? `<a:effectLst><a:outerShdw blurRad="0" dist="${Math.round(Math.hypot(across, down) * EMU_PER_POINT)}" dir="${way}"><a:srgbClr val="${dark(look.color) ? "c0c0c0" : "000000"}"/></a:outerShdw></a:effectLst>` : "";
  const font = look.font ? escapeXml(look.font) : "";
  return `<${tag} lang="en-US" sz="${Math.max(100, Math.min(400000, Math.round(look.size * 100)))}" b="${look.bold ? 1 : 0}" i="${look.italic ? 1 : 0}"${look.underline ? ' u="sng"' : ""}${look.strike ? ' strike="sngStrike"' : ""}${look.caps ? ` cap="${look.caps}"` : ""}${look.spacing ? ` spc="${Math.round(look.spacing * 100)}"` : ""}${look.script ? ` baseline="${look.script * 1000}"` : ""}><a:solidFill>${colorXml(look.color, look.alpha)}</a:solidFill>${shadow}${font ? `<a:latin typeface="${font}"/><a:ea typeface="${font}"/>` : ""}${link ? `<a:hlinkClick r:id="${link}"/>` : ""}</${tag}>`;
}

/** A paragraph's look (`a:pPr`, or a level of a master's styles). */
export function paragraphXml(look: OdpParagraph, tag = "a:pPr", inside = ""): string {
  let bullet = "<a:buNone/>";
  if (look.bullet) {
    const { color, size } = look.bullet;
    const drawn = "numbering" in look.bullet ? `<a:buAutoNum type="${look.bullet.numbering}" startAt="${look.bullet.start}"/>` : `${look.bullet.font ? `<a:buFont typeface="${escapeXml(look.bullet.font)}"/>` : ""}<a:buChar char="${escapeXml(look.bullet.char) || "•"}"/>`;
    bullet = `${color ? `<a:buClr>${colorXml(color)}</a:buClr>` : ""}${size ? `<a:buSzPct val="${Math.round(Math.max(0.25, Math.min(4, size)) * 100000)}"/>` : ""}${drawn}`;
  }
  const space = (name: string, value: number) => `<a:${name}><a:spcPts val="${Math.round(Math.min(1584, value) * 100)}"/></a:${name}>`;
  const line = look.line < 0 ? `<a:spcPts val="${Math.round(Math.min(1584, -look.line) * 100)}"/>` : `<a:spcPct val="${Math.round(Math.min(13.2, look.line) * 100000)}"/>`;
  const tabs = look.tabs.length ? `<a:tabLst>${look.tabs.slice(0, 32).map(({ at, kind }) => `<a:tab pos="${Math.round(at)}" algn="${kind}"/>`).join("")}</a:tabLst>` : "";
  return `<${tag} marL="${Math.round(look.left)}" indent="${Math.round(look.first)}" algn="${look.align}"${look.tabEvery ? ` defTabSz="${Math.round(look.tabEvery)}"` : ""}${look.rightToLeft ? ' rtl="1"' : ""}${look.level && tag === "a:pPr" ? ` lvl="${Math.min(8, look.level)}"` : ""}><a:lnSpc>${line}</a:lnSpc>${space("spcBef", look.before)}${space("spcAft", look.after)}${bullet}${tabs}${inside}</${tag}>`;
}

/** Paragraphs as a .pptx's (`a:p`). `link` gives the relationship of an address. */
export function paragraphsXml(paragraphs: OdpParagraph[], link: (address: string) => string | null): string {
  return paragraphs
    .map((paragraph) => {
      const runs = paragraph.runs.map((run) => {
        const look = runXml(run.look, "a:rPr", run.link ? link(run.link) : null);
        return run.text
          .split("\v")
          .map((words) => (words ? `<a:r>${look}<a:t>${escapeXml(words)}</a:t></a:r>` : ""))
          .join(`<a:br>${runXml(run.look)}</a:br>`);
      });
      return `<a:p>${paragraphXml(paragraph)}${runs.join("")}${runXml(paragraph.end, "a:endParaRPr")}</a:p>`;
    })
    .join("");
}
