import { describe, expect, it } from "vite-plus/test";
import { centredBlock } from "./pptx-prepare.js";

const shape = (body: string, words: string, width = 2540000) => `<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="9"/></a:xfrm></p:spPr><p:txBody><a:bodyPr ${body}/>${words}</p:txBody></p:sp>`;
const line = (words: string, look = '<a:pPr marL="0" algn="l"/>') => `<a:p>${look}<a:r><a:rPr sz="2000"/><a:t>${words}</a:t></a:r></a:p>`;
const align = (xml: string) => [...xml.matchAll(/<a:pPr\b[^>]*>/g)].map(([tag]) => tag);

describe("words centred in their shape as a block (issue #845)", () => {
  it("centres a single line, whatever its own alignment", () => {
    expect(align(centredBlock(shape('wrap="none" anchor="ctr" anchorCtr="1"', line("Structurelles"))))).toEqual(['<a:pPr marL="0" algn="ctr"/>']);
    expect(align(centredBlock(shape('anchorCtr="1"', line("Short", ""))))).toEqual(['<a:pPr algn="ctr"/>']);
    expect(centredBlock(shape('anchorCtr="1"', line("Short", '<a:pPr algn="r"><a:buNone/></a:pPr>')))).toContain('<a:pPr algn="ctr"><a:buNone/></a:pPr>');
  });

  it("leaves several lines, a line that wraps, upright words and other shapes as they are", () => {
    for (const one of [
      shape('wrap="none" anchorCtr="1"', line("One") + line("Two")),
      shape('wrap="square" anchorCtr="1"', line("Far too many words to stand on a single line")),
      shape('wrap="none" vert="vert270" anchorCtr="1"', line("Up")),
      shape('wrap="none" anchor="ctr"', line("Left")),
      shape('wrap="none" anchorCtr="0"', line("Left")),
    ])
      expect(centredBlock(one)).toBe(one);
  });
});
