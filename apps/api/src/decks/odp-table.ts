import { fillXml } from "./odp-look.js";
import { over, together, type OdpProps, type OdpScope, type OdpStyle, type OdpStyles } from "./odp-styles.js";
import { allOf, childOf, colorOf, elementsOf, lengthOf, type OdpNode } from "./odp-xml.js";

const MOST_CELLS = 5000;

/** Every column (or row) said to be there, the ones said once for several each on their own. */
function repeated(nodes: OdpNode[], attribute: string, most: number): OdpNode[] {
  return nodes.flatMap((node) => Array.from({ length: Math.max(1, Math.min(most, Number(node.attrs[attribute]) || 1)) }, () => node)).slice(0, most);
}

/** The looks a table takes from its template: its first row's, its bands'. */
export class OdpTemplates {
  private readonly templates = new Map<string, OdpNode>();
  constructor(styles: OdpNode | undefined) {
    for (const one of allOf(childOf(styles, "office:styles"), "table:table-template")) this.templates.set(one.attrs["table:name"] ?? one.attrs["text:style-name"] ?? one.attrs["table:style-name"] ?? "", one);
  }
  /** The styles for a cell, the least telling first. */
  names(table: OdpNode, row: number, column: number, rows: number, columns: number): string[] {
    const template = this.templates.get(table.attrs["table:template-name"] ?? "");
    if (!template) return [];
    const uses = (what: string) => table.attrs[`table:use-${what}-styles`] === "true";
    const [banded, across] = [row - (uses("first-row") ? 1 : 0), column - (uses("first-column") ? 1 : 0)];
    const kinds = ["body", uses("banding-columns") && across % 2 === 0 && "odd-columns", uses("banding-rows") && banded % 2 === 0 && "odd-rows", uses("banding-columns") && across % 2 === 1 && "even-columns", uses("banding-rows") && banded % 2 === 1 && "even-rows", uses("first-column") && column === 0 && "first-column", uses("last-column") && column === columns - 1 && "last-column", uses("first-row") && row === 0 && "first-row", uses("last-row") && row === rows - 1 && "last-row"];
    return kinds.flatMap((kind) => {
      const one = kind ? childOf(template, `table:${kind}`)?.attrs : undefined;
      const name = one?.["table:style-name"] ?? one?.["text:style-name"];
      return name ? [name] : [];
    });
  }
}

/** A border ("0.05cm solid #000000") as a side of a .pptx's cell. */
function borderXml(tag: string, border: string | undefined): string {
  const [, size, kind, color] = /^\s*([\d.]+\w+)\s+(\w+)\s+(#\w+)/.exec(border ?? "") ?? [];
  if (!size || kind === "none") return `<a:${tag} w="0"><a:noFill/></a:${tag}>`;
  return `<a:${tag} w="${Math.max(3175, lengthOf(size) ?? 0)}"><a:solidFill><a:srgbClr val="${colorOf(color) ?? "000000"}"/></a:solidFill><a:prstDash val="${kind === "dashed" ? "dash" : kind === "dotted" ? "sysDot" : "solid"}"/></a:${tag}>`;
}

/** A table as a .pptx's (`a:tbl`), in a room of `w` by `h` EMU. `words` writes a cell's words, over a colour. */
export function tableXml(table: OdpNode, w: number, h: number, styles: OdpStyles, scope: OdpScope, templates: OdpTemplates, words: (cell: OdpNode, chain: OdpStyle[], props: OdpProps) => string): string {
  const columns = repeated(allOf(table, "table:table-column"), "table:number-columns-repeated", 200);
  const rows = repeated(allOf(table, "table:table-row"), "table:number-rows-repeated", 1000);
  const said = (nodes: OdpNode[], family: string, kind: "column" | "row", names: string[]) =>
    nodes.map((node) => {
      const props = together(styles.chain(family, node.attrs["table:style-name"], scope), kind);
      return names.map((name) => lengthOf(props[name])).find((one) => one) ?? 0;
    });
  const sized = (sizes: number[], whole: number) => {
    const sum = sizes.reduce((all, one) => all + one, 0);
    // Those that don't say share what's left; and all of them fill the table.
    const missing = sizes.filter((one) => !one).length;
    const each = missing ? Math.max(1, (whole - sum) / missing) : 0;
    const full = sizes.map((one) => one || each);
    const total = full.reduce((all, one) => all + one, 0) || 1;
    return full.map((one) => Math.max(1, Math.round((one * whole) / total)));
  };
  const widths = sized(said(columns, "table-column", "column", ["style:column-width"]), w);
  const heights = sized(said(rows, "table-row", "row", ["style:row-height", "style:min-row-height"]), h);
  const fallback = columns.map((column) => column.attrs["table:default-cell-style-name"]);
  let left = MOST_CELLS;
  const written = rows.map((row, at) => {
    const cells = repeated(
      elementsOf(row).filter((one) => /^table:(covered-)?table-cell$/.test(one.name)),
      "table:number-columns-repeated",
      widths.length,
    );
    const drawn = widths.map((_, column) => {
      const cell = cells[column];
      if (!cell || left-- <= 0) return "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>";
      const covered = cell.name === "table:covered-table-cell";
      const own = cell.attrs["table:style-name"] ?? row.attrs["table:default-cell-style-name"] ?? fallback[column];
      const chain = [...styles.usual("table-cell"), ...templates.names(table, at, column, rows.length, widths.length).flatMap((name) => styles.chain("table-cell", name, scope)), ...styles.chain("table-cell", own, scope)];
      // Older files say a cell's borders with its paragraphs, and its fill with its shapes'.
      const props = ["paragraph", "cell", "graphic"].reduce<OdpProps>((all, kind) => over(all, together(chain, kind as "cell")), {});
      const border = (side: string) => props[`fo:border-${side}`] ?? props["fo:border"];
      const inset = (side: string, usual: number) => Math.round(lengthOf(props[`fo:padding-${side}`]) ?? lengthOf(props["fo:padding"]) ?? usual);
      const anchor = { middle: "ctr", bottom: "b" }[props["draw:textarea-vertical-align"] ?? props["style:vertical-align"] ?? ""] ?? "t";
      const colored = colorOf(props["fo:background-color"]);
      const fill = props["draw:fill"] || !colored ? fillXml(props, styles, () => null, "none") : `<a:solidFill><a:srgbClr val="${colored}"/></a:solidFill>`;
      const span = (name: string, tag: string) => (Number(cell.attrs[`table:number-${name}-spanned`]) > 1 ? ` ${tag}="${Math.min(1000, Number(cell.attrs[`table:number-${name}-spanned`]))}"` : "");
      const merged = covered ? coveredBy(rows, at, column) : "";
      return `<a:tc${span("columns", "gridSpan")}${span("rows", "rowSpan")}${merged}><a:txBody><a:bodyPr/><a:lstStyle/>${covered ? "<a:p/>" : words(cell, chain, props) || "<a:p/>"}</a:txBody><a:tcPr marL="${inset("left", 90000)}" marR="${inset("right", 90000)}" marT="${inset("top", 46800)}" marB="${inset("bottom", 46800)}" anchor="${anchor}">${borderXml("lnL", border("left"))}${borderXml("lnR", border("right"))}${borderXml("lnT", border("top"))}${borderXml("lnB", border("bottom"))}${fill}</a:tcPr></a:tc>`;
    });
    return `<a:tr h="${heights[at]}">${drawn.join("")}</a:tr>`;
  });
  return `<a:tbl><a:tblPr/><a:tblGrid>${widths.map((width) => `<a:gridCol w="${width}"/>`).join("")}</a:tblGrid>${written.join("")}</a:tbl>`;
}

/** Whether the cell over this one is beside it (in its row) or above. */
function coveredBy(rows: OdpNode[], row: number, column: number): string {
  const cells = elementsOf(rows[row]).filter((one) => /^table:(covered-)?table-cell$/.test(one.name));
  for (let at = column - 1; at >= 0; at--) {
    const cell = cells[at];
    if (cell?.name === "table:table-cell") return Number(cell.attrs["table:number-columns-spanned"]) > column - at ? ' hMerge="1"' : ' vMerge="1"';
  }
  return ' vMerge="1"';
}
