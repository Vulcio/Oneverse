import { describe, expect, it } from "vite-plus/test";
import { OPT } from "./ppt-drawing.js";
import { fillXml, paragraphsXml, PptLook, type PptTextContext } from "./ppt-xml.js";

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

  it("keeps a symbol font for the signs in it, not the words beside them", () => {
    const context: PptTextContext = { fonts: ["Arial", "Wingdings"], scheme, link: () => null } as never;
    const xml = paragraphsXml([{ level: 0, look: {}, end: {}, runs: [{ text: "\uf0fc Ready", look: { font: 0, symbolFont: 1 } }] }] as never, context);
    const [sign, words] = xml.match(/<a:r>.*?<\/a:r>/g)!;
    expect(sign).toContain("Wingdings");
    expect(words).toContain("<a:t> Ready</a:t>");
    expect(words).not.toContain("Wingdings");
  });
});
