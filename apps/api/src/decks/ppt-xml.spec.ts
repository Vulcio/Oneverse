import { describe, expect, it } from "vite-plus/test";
import { OPT } from "./ppt-drawing.js";
import { fillXml, paragraphsXml, PptLook, runXml, shadowXml, type PptTextContext } from "./ppt-xml.js";

const scheme = ["FFFFFF", "000000", "808080", "000000", "BBE0E3", "333399", "009999", "99CC00"];
const DEGREE = 65536;

/** A red to blue gradient's colours, in order, each with its place out of 100. */
function gradient(angle: number, focus: number, back = true): string[] {
  const options = new Map([
    [OPT.fillType, { value: 7 }],
    [OPT.fillColor, { value: 0x0000ff }],
    ...(back ? [[OPT.fillBackColor, { value: 0xff0000 }] as const] : []),
    [OPT.fillAngle, { value: angle * DEGREE }],
    [OPT.fillFocus, { value: focus }],
  ]);
  const xml = fillXml(new PptLook([options as never], scheme), () => null);
  return [...xml.matchAll(/<a:gs pos="(\d+)">.*?val="(\w+)"/g)].map(([, at, color]) => `${Number(at) / 1000} ${color!.toUpperCase()}`);
}

describe("an old PowerPoint's looks (issue #841)", () => {
  it("runs a gradient the way PowerPoint does: an angle under 0 swaps its ends", () => {
    expect(gradient(0, 100)).toEqual(["0 FF0000", "100 0000FF"]);
    expect(gradient(-90, 100)).toEqual(["0 0000FF", "100 FF0000"]);
    expect(gradient(0, 0)).toEqual(["0 0000FF", "100 FF0000"]);
    expect([...new Set(gradient(0, 50))]).toEqual(["0 FF0000", "50 0000FF", "100 FF0000"]);
    expect([...new Set(gradient(-90, 50))]).toEqual(["0 0000FF", "50 FF0000", "100 0000FF"]);
  });

  it("…to white, where it doesn't say its other colour", () => {
    expect(gradient(0, 100, false)).toEqual(["0 FF0000", "100 FFFFFF"]);
  });

  it("reads a shape's shadow, where it has one: down and right by 2 points, unless it says (issue #846)", () => {
    const shadow = (options: [number, number][]) => shadowXml(new PptLook([new Map(options.map(([id, value]) => [id, { value }])) as never], scheme));
    expect(shadow([])).toBe("");
    expect(shadow([[OPT.shadowFlags, 0x20000]])).toBe("");
    expect(shadow([[OPT.shadowFlags, 0x20002]])).toContain('blurRad="0" dist="35921" dir="2700000" algn="ctr" rotWithShape="0"><a:srgbClr val="808080"/>');
    expect(shadow([[OPT.shadowFlags, 0x20002], [OPT.shadowAcross, 0], [OPT.shadowDown, -12700], [OPT.shadowColor, 0x0000ff], [OPT.shadowOpacity, 32768], [OPT.shadowBlur, 25400]])).toContain('blurRad="25400" dist="12700" dir="16200000" algn="ctr" rotWithShape="0"><a:srgbClr val="ff0000"><a:alpha val="50000"/>');
  });

  it("gives shadowed words a shadow that shows behind them", () => {
    const context = { scheme, fonts: ["Arial"], link: () => null } as unknown as PptTextContext;
    expect(runXml({}, context)).not.toContain("outerShdw");
    expect(runXml({ shadow: true, color: 0xfe000000 }, context)).toContain('<a:srgbClr val="C0C0C0"></a:srgbClr></a:outerShdw>');
    expect(runXml({ shadow: true, color: 0xfeffffff }, context)).toContain('<a:srgbClr val="000000"><a:alpha val="43137"/></a:srgbClr></a:outerShdw>');
  });

  it("keeps a symbol font for the signs in it, not the words beside them", () => {
    const context: PptTextContext = { fonts: ["Arial", "Wingdings"], scheme, link: () => null } as never;
    const xml = paragraphsXml([{ level: 0, look: {}, end: {}, runs: [{ text: "\uf0fc Ready", look: { font: 0, symbolFont: 1 } }] }] as never, context);
    const [sign, words] = xml.match(/<a:r>.*?<\/a:r>/g)!;
    expect(sign).toContain("Wingdings");
    expect(words).toContain("<a:t> Ready</a:t>");
    expect(words).not.toContain("Wingdings");
  });
});
