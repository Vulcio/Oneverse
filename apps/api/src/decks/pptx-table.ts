import { childOf, elementsOf, readXml, type XmlNode } from "./office-xml.js";
import { pptxColor, pptxFill, pptxLine, styleOf, type PaintContext, type PptxColor, type PptxFill, type PptxLine } from "./pptx-paint.js";

export type PptxSide = "left" | "top" | "right" | "bottom";
export interface PptxCellLook {
  fill?: PptxFill;
  sides: Partial<Record<PptxSide, PptxLine>>;
  words: { color?: PptxColor; font?: string; bold?: boolean; italic?: boolean };
}

/** A part of a table its style gives a look of its own: which cells it takes, from the least to the most particular. */
interface Region {
  name: string;
  rows: [number, number];
  columns: [number, number];
}

const LINES: Record<PptxSide, string> = { left: "a:lnL", top: "a:lnT", right: "a:lnR", bottom: "a:lnB" };

/**
 * How a table's cells look: what each says of itself, over what the table's style says of the parts it's in (the first
 * row, every other row, the whole). `styles` is the presentation's `ppt/tableStyles.xml`.
 */
export function pptxTable(table: XmlNode, styles: XmlNode | undefined, rows: number, columns: number, context: PaintContext) {
  const tblPr = childOf(table, "a:tblPr");
  const id = elementsOf(tblPr).flatMap((one) => (one.name === "a:tableStyleId" ? one.children.filter((word) => typeof word === "string") : [])).join("").trim().toUpperCase();
  const style = childOf(tblPr, "a:tableStyle") ?? elementsOf(styles).find((one) => one.attrs.styleId?.toUpperCase() === id) ?? builtIn(id);
  const on = (name: string) => /^(1|true)$/.test(tblPr?.attrs[name] ?? "");
  const [top, bottom] = [on("firstRow") ? 1 : 0, on("lastRow") ? rows - 1 : rows];
  const [left, right] = [on("firstCol") ? 1 : 0, on("lastCol") ? columns - 1 : columns];

  const regions = (row: number, column: number): Region[] => {
    const all: [number, number] = [0, columns];
    const every: [number, number] = [0, rows];
    const inRows = row >= top && row < bottom;
    const inColumns = column >= left && column < right;
    const corner = (name: string): Region => ({ name, rows: [row, row + 1], columns: [column, column + 1] });
    return [
      { name: "a:wholeTbl", rows: every, columns: all },
      ...(on("bandRow") && inRows ? [{ name: (row - top) % 2 ? "a:band2H" : "a:band1H", rows: [row, row + 1] as [number, number], columns: all }] : []),
      ...(on("bandCol") && inColumns ? [{ name: (column - left) % 2 ? "a:band2V" : "a:band1V", rows: every, columns: [column, column + 1] as [number, number] }] : []),
      ...(column < left ? [{ name: "a:firstCol", rows: every, columns: [0, 1] as [number, number] }] : []),
      ...(column >= right ? [{ name: "a:lastCol", rows: every, columns: [right, columns] as [number, number] }] : []),
      ...(row < top ? [{ name: "a:firstRow", rows: [0, 1] as [number, number], columns: all }] : []),
      ...(row >= bottom ? [{ name: "a:lastRow", rows: [bottom, rows] as [number, number], columns: all }] : []),
      ...(row < top && column < left ? [corner("a:nwCell")] : []),
      ...(row < top && column >= right ? [corner("a:neCell")] : []),
      ...(row >= bottom && column < left ? [corner("a:swCell")] : []),
      ...(row >= bottom && column >= right ? [corner("a:seCell")] : []),
    ];
  };

  /** A cell's look; `wide` and `high` how many columns and rows it goes over. */
  return (cell: XmlNode, row: number, column: number, wide: number, high: number): PptxCellLook => {
    const tcPr = childOf(cell, "a:tcPr");
    const look: PptxCellLook = { sides: {}, words: {} };
    for (const { name, ...region } of regions(row, column)) {
      const part = childOf(style, name);
      if (!part) continue;
      const tcStyle = childOf(part, "a:tcStyle");
      const ref = childOf(tcStyle, "a:fillRef");
      const given = ref && styleOf(ref, "fills", context);
      look.fill = pptxFill(childOf(tcStyle, "a:fill"), context) ?? (given && pptxFill(given.node, given.context)) ?? look.fill;
      const borders = childOf(tcStyle, "a:tcBdr");
      const edges: Record<PptxSide, string> = {
        left: column === region.columns[0] ? "a:left" : "a:insideV",
        right: column + wide >= region.columns[1] ? "a:right" : "a:insideV",
        top: row === region.rows[0] ? "a:top" : "a:insideH",
        bottom: row + high >= region.rows[1] ? "a:bottom" : "a:insideH",
      };
      for (const side of Object.keys(edges) as PptxSide[]) {
        const edge = childOf(borders, edges[side]);
        const line = edge && lineOf(edge, context);
        if (line !== undefined) look.sides[side] = line ?? undefined;
      }
      const words = childOf(part, "a:tcTxStyle");
      const color = pptxColor(words, context) ?? pptxColor(childOf(words, "a:fontRef"), context);
      // The theme's font for headings or for words, by its place there.
      const font = childOf(words, "a:fontRef")?.attrs.idx;
      look.words = { ...look.words, ...(color ? { color } : {}), ...(font === "major" || font === "minor" ? { font: font === "major" ? "+mj-lt" : "+mn-lt" } : {}), ...(words?.attrs.b ? { bold: words.attrs.b === "on" } : {}), ...(words?.attrs.i ? { italic: words.attrs.i === "on" } : {}) };
    }
    look.fill = pptxFill(tcPr, context) ?? look.fill;
    for (const side of Object.keys(LINES) as PptxSide[]) {
      const own = childOf(tcPr, LINES[side]);
      // One with no paint of its own is the style's.
      if (own && elementsOf(own).some((one) => /Fill$/.test(one.name))) look.sides[side] = pptxLine([own], context);
    }
    return look;
  };
}

/** A style's border: null for none, undefined when it doesn't say. */
function lineOf(edge: XmlNode, context: PaintContext): PptxLine | null | undefined {
  const own = childOf(edge, "a:ln");
  if (own) return pptxLine([own], context) ?? null;
  const ref = childOf(edge, "a:lnRef");
  return ref ? (pptxLine([], context, styleOf(ref, "lines", context)) ?? null) : undefined;
}

/** Office's own styles: files name them by number and may leave them out, as what other tools write does. The one it gives every new table, in each accent, and the plain ones. */
const MEDIUM: Record<string, string> = {
  "{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}": "dk1",
  "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}": "accent1",
  "{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}": "accent2",
  "{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}": "accent3",
  "{00A15C55-8517-42AA-B614-E9B94910E393}": "accent4",
  "{7DF18680-E054-41AD-8BC1-D1AEF772440D}": "accent5",
  "{93296810-A885-4BE3-A3E7-6D5BEEA58F35}": "accent6",
};
const GRID = "{5940675A-B579-460E-94D1-54222C63F5DA}";
const made = new Map<string, XmlNode>();

function builtIn(id: string): XmlNode | undefined {
  const accent = MEDIUM[id];
  if (!accent && id !== GRID) return undefined;
  const known = made.get(id);
  if (known) return known;
  const color = (name: string, inside = "") => `<a:schemeClr val="${name}">${inside}</a:schemeClr>`;
  const line = (side: string, name: string, width = 12700) => `<a:${side}><a:ln w="${width}"><a:solidFill>${color(name)}</a:solidFill></a:ln></a:${side}>`;
  const all = (name: string) => `<a:tcBdr>${["left", "right", "top", "bottom", "insideH", "insideV"].map((side) => line(side, name)).join("")}</a:tcBdr>`;
  const part = (name: string, words: string, borders: string, fill: string) => `<a:${name}>${words}<a:tcStyle>${borders}${fill ? `<a:fill><a:solidFill>${fill}</a:solidFill></a:fill>` : ""}</a:tcStyle></a:${name}>`;
  const light = (share: number) => color(accent!, `<a:tint val="${share}"/>`);
  const words = (name: string, more = "") => `<a:tcTxStyle${more}><a:fontRef idx="minor"/>${color(name)}</a:tcTxStyle>`;
  const strong = words("lt1", ' b="on"');
  const xml = accent
    ? part("wholeTbl", words("dk1"), all("lt1"), light(20000)) +
      part("band1H", "", "", light(40000)) +
      part("band1V", "", "", light(40000)) +
      part("firstCol", strong, "", color(accent)) +
      part("lastCol", strong, "", color(accent)) +
      part("firstRow", strong, `<a:tcBdr>${line("bottom", "lt1", 38100)}</a:tcBdr>`, color(accent)) +
      part("lastRow", strong, `<a:tcBdr>${line("top", "lt1", 38100)}</a:tcBdr>`, color(accent))
    : part("wholeTbl", words("tx1"), all("tx1"), "");
  const style = readXml(`<a:tblStyle>${xml}</a:tblStyle>`);
  made.set(id, style);
  return style;
}
