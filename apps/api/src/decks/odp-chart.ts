import { together, type OdpStyles } from "./odp-styles.js";
import { allOf, childOf, colorOf, elementsOf, wordsIn, type OdpNode } from "./odp-xml.js";
import { escapeXml } from "./ppt-xml.js";

/** LibreOffice's own colours for a chart's series, where it says none. */
const USUAL_COLORS = ["004586", "ff420e", "ffd320", "579d1c", "7e0021", "83caff", "314004", "aecf00", "4b1f6f", "ff950e", "c5000b", "0084d1"];
const MOST_CELLS = 20_000;

/** The cells of the table a chart keeps its figures in, row by row. */
function cellsOf(table: OdpNode | undefined): { text: string; value: number | null }[][] {
  let left = MOST_CELLS;
  return allOf(table, "table:table-row").map((row) =>
    elementsOf(row).flatMap((cell) => {
      if (cell.name !== "table:table-cell" && cell.name !== "table:covered-table-cell") return [];
      const value = Number(cell.attrs["office:value"] ?? NaN);
      const one = { text: wordsIn(cell).trim(), value: Number.isFinite(value) ? value : null };
      const times = Math.max(1, Math.min(left, Number(cell.attrs["table:number-columns-repeated"]) || 1));
      left -= times;
      return left < 0 ? [] : Array.from({ length: times }, () => one);
    }),
  );
}

/** Where a range ("local-table.$B$2:.$B$5") starts and ends: its columns and rows, from 0. */
function rangeOf(address: string | undefined): { from: [number, number]; to: [number, number] } | null {
  const cells = [...(address ?? "").split(" ")[0]!.matchAll(/\.?\$?([A-Z]{1,3})\$?(\d+)(?=:|$)/g)].map(([, letters, row]): [number, number] => [[...letters!].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1, Number(row) - 1]);
  return cells.length ? { from: cells[0]!, to: cells.at(-1)! } : null;
}

const KINDS: Record<string, string> = { "chart:bar": "bar", "chart:line": "line", "chart:circle": "pie", "chart:ring": "doughnut", "chart:area": "area", "chart:scatter": "scatter", "chart:radar": "radar", "chart:filled-radar": "radar" };

/**
 * A chart (an object of its own in the presentation) as a .pptx's, from the figures it keeps: the reader of those then
 * draws it, or counts it as left out. Null for one with no figures.
 */
export function chartXml(content: OdpNode, styles: OdpStyles): string | null {
  const chart = allOf(content, "chart:chart")[0];
  const plot = childOf(chart, "chart:plot-area");
  if (!chart || !plot) return null;
  const cells = cellsOf(childOf(chart, "table:table"));
  const range = (address: string | undefined) => {
    const found = rangeOf(address);
    if (!found) return [];
    const read: { text: string; value: number | null }[] = [];
    for (let row = found.from[1]; row <= Math.min(found.to[1], cells.length - 1); row++) for (let column = found.from[0]; column <= Math.min(found.to[0], (cells[row]?.length ?? 0) - 1); column++) read.push(cells[row]![column]!);
    return read;
  };
  const props = (node: OdpNode | undefined) => styles.chain("chart", node?.attrs["chart:style-name"], "content");
  const how = together(props(plot), "chart");
  const categories = range(allOf(plot, "chart:categories")[0]?.attrs["table:cell-range-address"]).map((cell) => cell.text);
  const series = elementsOf(plot).filter((one) => one.name === "chart:series");
  if (!series.length) return null;
  const points = (values: string[]) => `<c:ptCount val="${values.length}"/>${values.map((value, index) => `<c:pt idx="${index}"><c:v>${escapeXml(value)}</c:v></c:pt>`).join("")}`;
  const kind = KINDS[chart.attrs["chart:class"] ?? ""] ?? "surface";
  const written = series.map((one, index) => {
    const name = range(one.attrs["chart:label-cell-address"])[0]?.text || `${index + 1}`;
    const values = range(one.attrs["chart:values-cell-range-address"]).map((cell) => String(cell.value ?? 0));
    const colorIn = (node: OdpNode) => {
      const look = together(props(node), "graphic");
      return kind === "line" ? (colorOf(look["svg:stroke-color"]) ?? colorOf(look["draw:fill-color"])) : (colorOf(look["draw:fill-color"]) ?? colorOf(look["svg:stroke-color"]));
    };
    // Its points may each say theirs: all the same, it's the series'.
    const said = elementsOf(one)
      .filter((point) => point.name === "chart:data-point")
      .flatMap((point) => Array.from({ length: Math.max(1, Math.min(values.length || 1, Number(point.attrs["chart:repeated"]) || 1)) }, () => colorIn(point)));
    const round = kind === "pie" || kind === "doughnut";
    const color = (said[0] && said.every((point) => point === said[0]) ? said[0] : colorIn(one)) ?? USUAL_COLORS[index % USUAL_COLORS.length]!;
    const own = round ? values.map((_, at) => said[at] ?? USUAL_COLORS[at % USUAL_COLORS.length]!) : [];
    const dots = own.map((point, at) => `<c:dPt><c:idx val="${at}"/><c:spPr><a:solidFill><a:srgbClr val="${point}"/></a:solidFill></c:spPr></c:dPt>`).join("");
    const labels = values.map((_, at) => categories[at] || String(at + 1));
    return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:strRef><c:f>A1</c:f><c:strCache>${points([name])}</c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>${dots}<c:cat><c:strRef><c:f>A1</c:f><c:strCache>${points(labels)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>A1</c:f><c:numCache>${points(values)}</c:numCache></c:numRef></c:val></c:ser>`;
  });
  const grouping = how["chart:percentage"] === "true" ? "percentStacked" : how["chart:stacked"] === "true" ? "stacked" : kind === "bar" ? "clustered" : "standard";
  const said = kind === "bar" ? `<c:barDir val="${how["chart:vertical"] === "true" ? "bar" : "col"}"/><c:grouping val="${grouping}"/>` : ["line", "area"].includes(kind) ? `<c:grouping val="${grouping}"/>` : "";
  return `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:plotArea><c:${kind}Chart>${said}${written.join("")}${kind === "doughnut" ? '<c:holeSize val="50"/>' : ""}</c:${kind}Chart></c:plotArea></c:chart></c:chartSpace>`;
}
