import { DeckElementSchema } from "@oneverse/core";
import { describe, expect, it } from "vite-plus/test";
import { readXml } from "./office-xml.js";
import { chartElements, readChart } from "./pptx-chart.js";

const box = { x: 100, y: 100, w: 800, h: 450 };
const context = { part: null, colors: { dk1: "000000", tx1: "000000", accent1: "4472c4", accent2: "ed7d31", accent3: "a5a5a5" }, styles: { part: null, fills: [], lines: [], effects: [], backgrounds: [] } };
type Drawn = NonNullable<ReturnType<typeof chartElements>>;

/** A chart's part, as PowerPoint writes one. */
const chart = (plots: string, more = "", space = "") => readChart(readXml(`<c:chartSpace>${space}<c:chart><c:plotArea>${plots}</c:plotArea>${more}</c:chart></c:chartSpace>`), context);
const draw = (...from: Parameters<typeof chart>): Drawn | null => {
  const read = chart(...from);
  const drawn = read && chartElements(read, box, 2);
  for (const element of drawn ?? []) expect(DeckElementSchema.safeParse(element).error?.issues).toBeUndefined();
  return drawn;
};
const points = (values: (string | number)[]) => `<c:ptCount val="${values.length}"/>${values.map((value, index) => (value === "" ? "" : `<c:pt idx="${index}"><c:v>${value}</c:v></c:pt>`)).join("")}`;
const numbers = (tag: string, values: (string | number)[], format = "General") => `<c:${tag}><c:numRef><c:numCache><c:formatCode>${format}</c:formatCode>${points(values)}</c:numCache></c:numRef></c:${tag}>`;
/** A series: its name, its categories, its values. */
const ser = (name: string, names: string[], values: (string | number)[], { look = "", format = "General", at = 0 } = {}) => `<c:ser><c:idx val="${at}"/><c:tx><c:strRef><c:strCache>${points([name])}</c:strCache></c:strRef></c:tx>${look}<c:cat><c:strRef><c:strCache>${points(names)}</c:strCache></c:strRef></c:cat>${numbers("val", values, format)}</c:ser>`;
const fill = (color: string) => `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>`;
const KEY = '<c:legend><c:legendPos val="r"/></c:legend>';
const AXES = '<c:catAx><c:axId val="1"/><c:delete val="0"/></c:catAx><c:valAx><c:axId val="2"/><c:delete val="0"/><c:majorGridlines/></c:valAx>';
const USED = '<c:axId val="1"/><c:axId val="2"/>';
const months = ["Jan", "Feb", "Mar"];
const textOf = (elements: Drawn | null) => (elements ?? []).flatMap((element) => (element.kind === "text" ? [element.paragraphs[0]!.runs[0]!.text] : []));
const filled = (elements: Drawn | null, color: string) => (elements ?? []).filter((element) => element.kind === "shape" && element.fill === color && element.w > 20 && element.h > 20);

describe("a PowerPoint chart drawn as shapes and words", () => {
  it("draws columns side by side, taller for more, with the months under them and a key", () => {
    const drawn = draw(`<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${ser("Songs", months, [3, 6, 0], { look: fill("FF0000") })}${ser("Sets", months, [1, 2, 4], { at: 1 })}${USED}</c:barChart>${AXES}`, KEY)!;
    expect(new Set(drawn.map((element) => element.group)).size).toBe(1);
    const red = filled(drawn, "#ff0000");
    expect(red).toHaveLength(2);
    expect(Math.abs(red[1]!.h - red[0]!.h * 2)).toBeLessThanOrEqual(1);
    // The second series takes the theme's second accent, none given.
    expect(filled(drawn, "#ed7d31").length).toBeGreaterThan(0);
    expect(textOf(drawn)).toEqual(expect.arrayContaining(["Songs", "Sets", "Jan", "Feb", "Mar", "0", "6"]));
    const outside = drawn.filter((element) => element.x < box.x - 1 || element.x + element.w > box.x + box.w + 1 || element.y < box.y - 1 || element.y + element.h > box.y + box.h + 1);
    expect(outside).toEqual([]);
  });

  it("stacks bars to 100%, lines as one path a series, pies a slice a value", () => {
    const stacked = draw(`<c:barChart><c:barDir val="bar"/><c:grouping val="percentStacked"/>${ser("A", ["One"], [1])}${ser("B", ["One"], [3], { at: 1 })}${USED}</c:barChart>${AXES}`);
    const [a, b] = [filled(stacked, "#4472c4")[0]!, filled(stacked, "#ed7d31")[0]!];
    expect(Math.abs(b.w - a.w * 3)).toBeLessThanOrEqual(3);
    expect(textOf(stacked)).toEqual(expect.arrayContaining(["0%", "100%"]));
    const line = draw(`<c:lineChart>${ser("A", ["Mon", "Tue"], [1, 5])}${USED}</c:lineChart>${AXES}`)!;
    expect(line.filter((element) => element.kind === "shape" && element.shape === "path" && element.stroke && !element.fill)).toHaveLength(1);
    const pie = draw(`<c:doughnutChart>${ser("A", ["Yes", "No"], [1, 3])}<c:holeSize val="50"/></c:doughnutChart>`, KEY)!;
    const slices = pie.filter((element) => element.kind === "shape" && element.shape === "path");
    expect(slices).toHaveLength(2);
    expect(slices.every((slice) => slice.w === slice.h)).toBe(true);
    expect(textOf(pie)).toEqual(expect.arrayContaining(["Yes (25%)", "No (75%)"]));
    // One slice the whole circle: two halves, as an arc can't end where it starts.
    const all = draw(`<c:pieChart>${ser("A", ["All"], [2])}</c:pieChart>`)!.find((element) => element.kind === "shape" && element.shape === "path");
    expect(all?.kind === "shape" && all.path!.match(/A/g)).toHaveLength(2);
  });

  it("draws a line over columns, on an axis of its own", () => {
    const second = '<c:catAx><c:axId val="3"/><c:delete val="1"/></c:catAx><c:valAx><c:axId val="4"/><c:delete val="0"/><c:crosses val="max"/></c:valAx>';
    const drawn = draw(`<c:barChart><c:barDir val="col"/>${ser("People", months, [100, 200, 150])}${USED}</c:barChart><c:lineChart>${ser("Songs", months, [3, 6, 4])}<c:axId val="3"/><c:axId val="4"/></c:lineChart>${AXES}${second}`)!;
    expect(filled(drawn, "#4472c4")).toHaveLength(3);
    const left = drawn.filter((one) => one.kind === "text" && one.x < box.x + box.w / 2);
    const right = drawn.filter((one) => one.kind === "text" && one.x + one.w > box.x + box.w * 0.9);
    expect(textOf(left)).toContain("200");
    expect(textOf(right)).toContain("6");
    expect(textOf(right)).not.toContain("200");
  });

  it("draws points where both their figures say, and a radar's rounds", () => {
    const scatter = draw(`<c:scatterChart><c:scatterStyle val="lineMarker"/><c:ser><c:idx val="0"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${numbers("xVal", [0, 10])}${numbers("yVal", [0, 5])}</c:ser>${USED}</c:scatterChart><c:valAx><c:axId val="1"/><c:axPos val="b"/><c:delete val="0"/></c:valAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:delete val="0"/></c:valAx>`)!;
    const dots = scatter.filter((one) => one.kind === "shape" && one.fill === "#4472c4");
    // One drawing of them all: the first at the bottom left, the last at the top right.
    expect(dots).toHaveLength(1);
    const starts = dots[0]!.kind === "shape" ? [...dots[0]!.path!.matchAll(/M([\d.-]+) ([\d.-]+)/g)].map(([, x, y]) => [Number(x), Number(y)]) : [];
    expect(starts).toHaveLength(2);
    expect(starts[1]![0]).toBeGreaterThan(starts[0]![0]!);
    expect(starts[1]![1]).toBeLessThan(starts[0]![1]!);
    expect(textOf(draw(`<c:radarChart>${ser("A", ["North", "East", "South"], [1, 2, 3])}${USED}</c:radarChart>${AXES}`))).toEqual(expect.arrayContaining(["North", "East", "South"]));
  });

  it("writes the values on it as their format says, never as its axis' percents", () => {
    const told = (more = "") => `<c:dLbls>${more}<c:showVal val="1"/></c:dLbls>`;
    const values = (look: string, format = "General", grouping = "clustered") => textOf(draw(`<c:barChart><c:barDir val="col"/><c:grouping val="${grouping}"/>${ser("A", ["One"], [83.57], { look, format })}${USED}</c:barChart>`));
    expect(values(told())).toContain("83.57");
    expect(values(told(), "0")).toContain("84");
    expect(values(told('<c:numFmt formatCode="0.0" sourceLinked="0"/>'), "0")).toContain("83.6");
    expect(values(told(), "0", "percentStacked")).toEqual(["One", "84"]);
    expect(textOf(draw(`<c:barChart><c:barDir val="col"/>${ser("A", ["One"], [0.25], { look: told(), format: "0%" })}${USED}</c:barChart>`))).toContain("25%");
  });

  it("takes a chart style's colours where its series say none", () => {
    // Style 3: the theme's first accent, from dark to light.
    const colors = [1, 2, 3].map((index) => ser(String(index), ["One"], [5], { at: index - 1 }));
    const drawn = draw(`<c:barChart><c:barDir val="col"/>${colors.join("")}${USED}</c:barChart>`, "", '<c:style val="3"/>')!;
    const fills = [...new Set(drawn.flatMap((one) => (one.kind === "shape" && one.fill && one.h > 20 ? [one.fill] : [])))];
    expect(fills).toHaveLength(3);
    const light = (color: string) => [1, 3, 5].reduce((sum, at) => sum + parseInt(color.slice(at, at + 2), 16), 0);
    expect(fills.map(light)).toEqual(fills.map(light).sort((a, b) => a - b));
  });

  it("leaves charts with nothing in them, and kinds it doesn't know, to be counted", () => {
    expect(draw(`<c:barChart>${USED}</c:barChart>${AXES}`)).toBeNull();
    expect(draw(`<c:surfaceChart>${ser("A", ["One"], [1])}</c:surfaceChart>`)).toBeNull();
  });

  it("puts a key's lines closer together rather than leaving the last one out", () => {
    const place = (h: number) => `<c:legend><c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="0.7"/><c:y val="0.5"/><c:w val="0.3"/><c:h val="${h}"/></c:manualLayout></c:layout></c:legend>`;
    const names = ["One", "Two", "Three", "Four", "Five"];
    const plot = `<c:barChart><c:barDir val="col"/>${names.map((name, at) => ser(name, months, [1, 2, 3], { at })).join("")}${USED}</c:barChart>${AXES}`;
    for (const h of [0.45, 0.34]) expect(textOf(draw(plot, place(h)))).toEqual(expect.arrayContaining(names));
  });

  describe("the names under a chart", () => {
    const under = (names: string[], axis = "") => {
      const values = names.map((_, index) => index + 1);
      const drawn = draw(`<c:barChart><c:barDir val="col"/>${ser("Songs", names, values)}${USED}</c:barChart>${AXES.replace('<c:delete val="0"/>', `<c:delete val="0"/>${axis}`)}`)!;
      return drawn.flatMap((element) => (element.kind === "text" && !/^[\d.]+$/.test(element.paragraphs[0]!.runs[0]!.text) ? [{ text: element.paragraphs[0]!.runs[0]!.text, turn: element.rotate ?? 0, element }] : []));
    };
    const turnedBy = (degrees: number) => `<c:txPr><a:bodyPr rot="${degrees * 60000}"/></c:txPr>`;
    const long = ["Receptive vocabulary", "Expressive vocabulary", "Listening comprehension", "Matching and telling apart"];

    it("are on several lines while each word has room", () => {
      expect(under(long)).toMatchObject(long.map((text) => ({ text, turn: 0 })));
      // PowerPoint's own "as they fit".
      expect(under(long, turnedBy(-1000))).toMatchObject(long.map((text) => ({ text, turn: 0 })));
    });

    it("are tilted when a word hasn't, their ends under their columns", () => {
      const names = Array.from({ length: 10 }, (_, index) => `Congregational ${index}`);
      const found = under(names);
      expect(found).toMatchObject(names.map((text) => ({ text, turn: -45 })));
      const ends = found.map(({ element }) => element.x + element.w / 2 + (element.w / 2) * Math.SQRT1_2);
      const step = (ends.at(-1)! - ends[0]!) / 9;
      ends.forEach((end, index) => expect(Math.abs(end - ends[0]! - index * step)).toBeLessThan(2));
      for (const { element } of found) expect(element.y + element.h / 2 + (element.w / 2) * Math.SQRT1_2).toBeLessThanOrEqual(box.y + box.h);
    });

    it("are upright when there are many, and only some when there are too many", () => {
      const some = Array.from({ length: 24 }, (_, index) => `Gathering ${index}`);
      expect(under(some)).toMatchObject(some.map((text) => ({ text, turn: -90 })));
      const many = under(Array.from({ length: 100 }, (_, index) => `Gathering ${index}`));
      expect(many.length).toBeLessThan(40);
      expect(many[0]).toMatchObject({ text: "Gathering 0", turn: -90 });
    });

    it("are as the file says: turned, level, or every second one", () => {
      expect(under(months, turnedBy(-90)).map((one) => one.turn)).toEqual([-90, -90, -90]);
      expect(under(months, turnedBy(30)).map((one) => one.turn)).toEqual([30, 30, 30]);
      expect(under(Array.from({ length: 10 }, () => "Congregational"), turnedBy(0)).every((one) => one.turn === 0)).toBe(true);
      expect(under([...months, "Apr"], '<c:tickLblSkip val="2"/>').map((one) => one.text)).toEqual(["Jan", "Mar"]);
    });

    it("are cut rather than run out of the chart", () => {
      const found = under(["A".repeat(150), "Short"]);
      expect(found[0]!.text).toMatch(/^A+…$/);
      expect(found[1]!.text).toBe("Short");
    });
  });

  it("writes its words in its own font, or the theme's", () => {
    const fonts = { heading: { latin: "Georgia" }, body: { latin: "Lato" } };
    const fontOf = (space: string) => readChart(readXml(`<c:chartSpace>${space}<c:chart><c:plotArea><c:barChart>${ser("Songs", months, [1, 2, 3])}</c:barChart></c:plotArea></c:chart></c:chartSpace>`), context, fonts)!.font;
    expect(fontOf("")).toBe("Lato");
    expect(fontOf('<c:txPr><a:p><a:pPr><a:defRPr><a:latin typeface="Verdana"/></a:defRPr></a:pPr></a:p></c:txPr>')).toBe("Verdana");
    expect(fontOf('<c:txPr><a:p><a:pPr><a:defRPr><a:latin typeface="+mj-lt"/></a:defRPr></a:pPr></a:p></c:txPr>')).toBe("Georgia");
  });

  it("reads categories written on more than one level by their first", () => {
    const levels = `<c:ser><c:cat><c:multiLvlStrRef><c:multiLvlStrCache><c:ptCount val="2"/><c:lvl><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt></c:lvl><c:lvl><c:pt idx="0"><c:v>2026</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>${numbers("val", [1, 2])}</c:ser>`;
    expect(chart(`<c:barChart><c:barDir val="col"/>${levels}${USED}</c:barChart>${AXES}`)!.categories).toEqual(["Q1", "Q2"]);
  });
});
