import { DeckElementSchema } from "@oneverse/core";
import { describe, expect, it } from "vite-plus/test";
import { chartElements } from "./pptx-chart.js";
import { chartCategories } from "./pptx-prepare.js";

const box = { x: 100, y: 100, w: 800, h: 450 };
const months = { "0": "Jan", "1": "Feb", "2": "Mar" };
const textOf = (elements: ReturnType<typeof chartElements>) => (elements ?? []).flatMap((element) => (element.kind === "text" ? [element.paragraphs[0]!.runs[0]!.text] : []));

describe("a PowerPoint chart drawn as shapes and words", () => {
  it("draws columns side by side, taller for more, with the months under them and a key", () => {
    const drawn = chartElements({ chartType: "barChart", barDir: "col", grouping: "clustered", colors: ["#ff0000"], data: [{ key: "Songs", values: [{ x: 0, y: 3 }, { x: 1, y: 6 }, { x: 2, y: 0 }], xlabels: months }, { key: "Sets", values: [{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 4 }], xlabels: months }] }, box)!;
    for (const element of drawn) expect(DeckElementSchema.safeParse(element).error?.issues).toBeUndefined();
    expect(new Set(drawn.map((element) => element.group)).size).toBe(1);
    const red = drawn.filter((element) => element.kind === "shape" && element.fill === "#ff0000" && element.h > 20);
    expect(red).toHaveLength(2);
    expect(red[1]!.h).toBeCloseTo(red[0]!.h * 2, 0);
    // The second series takes Office's second colour, none given.
    expect(drawn.some((element) => element.kind === "shape" && element.fill === "#ed7d31")).toBe(true);
    expect(textOf(drawn)).toEqual(expect.arrayContaining(["Songs", "Sets", "Jan", "Feb", "Mar", "0", "6"]));
    const outside = drawn.filter((element) => element.x < box.x - 1 || element.x + element.w > box.x + box.w + 1 || element.y < box.y - 1 || element.y + element.h > box.y + box.h + 1);
    expect(outside).toEqual([]);
  });

  it("stacks bars to 100%, lines as one path a series, pies a slice a value", () => {
    const stacked = chartElements({ chartType: "barChart", barDir: "bar", grouping: "percentStacked", data: [{ key: "A", values: [{ x: 0, y: 1 }], xlabels: { "0": "One" } }, { key: "B", values: [{ x: 0, y: 3 }], xlabels: { "0": "One" } }] }, box)!;
    const [a, b] = stacked.filter((element) => element.kind === "shape" && (element.fill === "#4472c4" || element.fill === "#ed7d31") && element.w > 20 && element.h > 20);
    expect(b!.w).toBeCloseTo(a!.w * 3, 0);
    expect(textOf(stacked)).toEqual(expect.arrayContaining(["0%", "100%"]));
    const line = chartElements({ chartType: "lineChart", data: [{ key: "A", values: [{ x: 0, y: 1 }, { x: 1, y: 5 }], xlabels: { "0": "Mon", "1": "Tue" } }] }, box)!;
    expect(line.filter((element) => element.kind === "shape" && element.shape === "path" && element.stroke && !element.fill)).toHaveLength(1);
    const pie = chartElements({ chartType: "doughnutChart", holeSize: 50, data: [{ key: "A", values: [{ x: 0, y: 1 }, { x: 1, y: 3 }], xlabels: { "0": "Yes", "1": "No" } }] }, box)!;
    const slices = pie.filter((element) => element.kind === "shape" && element.shape === "path");
    expect(slices).toHaveLength(2);
    expect(slices.every((slice) => slice.kind === "shape" && slice.w === slice.h)).toBe(true);
    expect(textOf(pie)).toEqual(["Yes (25%)", "No (75%)"]);
    // One slice the whole circle: two halves, as an arc can't end where it starts.
    const whole = chartElements({ chartType: "pieChart", data: [{ key: "A", values: [{ x: 0, y: 2 }], xlabels: { "0": "All" } }] }, box)!;
    const all = whole.find((element) => element.kind === "shape" && element.shape === "path");
    expect(all?.kind === "shape" && all.path!.match(/A/g)).toHaveLength(2);
  });

  it("leaves other kinds, and charts with nothing in them, to be counted", () => {
    expect(chartElements({ chartType: "radarChart", data: [{ key: "A", values: [{ x: 0, y: 1 }] }] }, box)).toBeNull();
    expect(chartElements({ chartType: "barChart", data: [] }, box)).toBeNull();
  });

  it("reads categories written on more than one level as one", () => {
    const xml = "<c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$2:$A$3</c:f><c:multiLvlStrCache><c:ptCount val=\"2\"/><c:lvl><c:pt idx=\"0\"><c:v>Q1</c:v></c:pt><c:pt idx=\"1\"><c:v>Q2</c:v></c:pt></c:lvl><c:lvl><c:pt idx=\"0\"><c:v>2026</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>";
    expect(chartCategories(xml)).toBe("<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$3</c:f><c:strCache><c:ptCount val=\"2\"/><c:pt idx=\"0\"><c:v>Q1</c:v></c:pt><c:pt idx=\"1\"><c:v>Q2</c:v></c:pt></c:strCache></c:strRef></c:cat>");
  });
});
