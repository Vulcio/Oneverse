import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";
import { bulletPictures, markedPictures, markParagraphs, numberingOf } from "./pptx-lists.js";
import { preparePptx } from "./pptx-prepare.js";
import { paragraphsFromHtml } from "./read-pptx.js";

const words = (text: string, pPr = "") => `<a:p>${pPr}<a:r><a:rPr sz="2000"/><a:t>${text}</a:t></a:r></a:p>`;
const body = (...paragraphs: string[]) => `<p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs.join("")}</p:txBody>`;
/** What the import keeps of a marked body, as if pptxtojson had read its runs: their words in spans, a run's own colour and font as CSS. */
function read(xml: string) {
  const html = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map(([, paragraph]) => {
    const runs = [...paragraph!.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)].map(([, run]) => {
      const color = /srgbClr val="(\w+)"/.exec(run!)?.[1];
      const font = /typeface="([^"]+)"/.exec(run!)?.[1];
      return `<span style="font-size: 20pt;${color ? `color: #${color};` : ""}${font ? `font-family: ${font};` : ""}">${/<a:t>([\s\S]*)<\/a:t>/.exec(run!)![1]}</span>`;
    });
    return `<p>${runs.join("")}</p>`;
  });
  return paragraphsFromHtml(html.join(""), 2).map(({ runs, ...look }) => ({ text: runs.map((run) => run.text).join(""), ...look }));
}

describe("a PowerPoint's lists and tabs (issue #845)", () => {
  it("keeps where words start, and a bullet's sign, colour and size", () => {
    const pPr = '<a:pPr marL="381000" indent="-254000"><a:buClr><a:srgbClr val="FF0000"/></a:buClr><a:buSzPct val="80000"/><a:buFont typeface="Arial"/><a:buChar char="–"/></a:pPr>';
    expect(read(markParagraphs(body(words("One", pPr)), []))).toEqual([{ text: "One", list: "bullet", indent: 60, firstLine: -40, marker: { char: "–", color: "#ff0000", size: 0.8 } }]);
  });

  it("takes them from the styles above, nearest first, by level", () => {
    const master = '<p:bodyStyle><a:lvl1pPr marL="127000" indent="-127000"><a:buChar char="•"/></a:lvl1pPr><a:lvl2pPr marL="254000" indent="-127000"><a:buChar char="–"/></a:lvl2pPr></p:bodyStyle>';
    const layout = '<a:lstStyle><a:lvl2pPr marL="508000"/></a:lstStyle>';
    expect(read(markParagraphs(body(words("One"), words("Under", '<a:pPr lvl="1"/>'), words("Plain", '<a:pPr marL="0" indent="0"><a:buNone/></a:pPr>')), [layout, null, master]))).toEqual([
      { text: "One", list: "bullet", indent: 20, firstLine: -20 },
      { text: "Under", list: "bullet", level: 1, indent: 80, firstLine: -20, marker: { char: "–" } },
      { text: "Plain" },
    ]);
  });

  it("knows a sign font's bullets, and shows • for one it doesn't", () => {
    const bullet = (font: string, char: string) => `<a:pPr><a:buFont typeface="${font}"/><a:buChar char="${char}"/></a:pPr>`;
    expect(read(markParagraphs(body(words("a", bullet("Wingdings", "ü")), words("b", bullet("Monotype Sorts", "l")), words("c", bullet("Webdings", "x"))), [])).map((one) => one.marker)).toEqual([{ char: "✓" }, { char: "●", size: 0.75 }, undefined]);
  });

  it("keeps a numbering and the number it starts at", () => {
    expect(read(markParagraphs(body(words("One", '<a:pPr><a:buAutoNum type="alphaLcParenR" startAt="4"/></a:pPr>')), []))).toEqual([{ text: "One", list: "number", numbering: "a)", start: 4, indent: 0 }]);
    expect(["arabicPeriod", "romanUcParenBoth", "arabicPlain", "circleNumDbPlain"].map(numberingOf)).toEqual(["1.", "(I)", "1", "1."]);
  });

  it("keeps where tabs stop, only for words with tabs in them", () => {
    const pPr = '<a:pPr defTabSz="457200"><a:tabLst><a:tab pos="1270000" algn="l"/><a:tab pos="2540000" algn="r"/></a:tabLst></a:pPr>';
    expect(read(markParagraphs(body(words("Tea\tCoffee", pPr), words("Water", pPr)), []))).toEqual([{ text: "Tea\tCoffee", tabs: [{ at: 200 }, { at: 400, align: "right" }], tabEvery: 72 }, { text: "Water" }]);
  });

  it("keeps a bullet that's a picture (#865), named by its place in the package, its size with it", () => {
    const pPr = '<a:pPr marL="254000" indent="-254000"><a:buSzPct val="120000"/><a:buBlip><a:blip r:embed="rId3"/></a:buBlip></a:pPr>';
    const named = bulletPictures(body(words("One", pPr)), (id) => (id === "rId3" ? "ppt/media/star.png" : null));
    const marked = markParagraphs(named, []);
    expect(markedPictures(marked)).toEqual(["ppt/media/star.png"]);
    expect(read(marked)).toEqual([{ text: "One", list: "bullet", indent: 40, firstLine: -40, marker: { file: "ppt/media/star.png", size: 1.2 } }]);
    // One whose picture isn't in the file is a plain bullet.
    expect(read(markParagraphs(body(words("One", pPr)), []))[0]!.marker).toEqual({ size: 1.2 });
  });

  it("keeps a line break's own size (#863), as words pptxtojson gives a look", () => {
    const marked = markParagraphs(body('<a:p><a:r><a:rPr sz="4000"/><a:t>Big</a:t></a:r><a:br><a:rPr sz="1200"/></a:br><a:br/><a:r><a:rPr sz="2000"/><a:t>small</a:t></a:r></a:p>'), []);
    expect(marked).toContain('<a:t>Big</a:t></a:r><a:r><a:rPr sz="1200"/><a:t>\ue0f3</a:t></a:r><a:br/><a:r>');
  });

  it("marks a slide's words with its placeholder's and master's looks, and the shapes a master draws, never its prompts", async () => {
    const zip = new JSZip();
    const shape = (ph: string, text: string) => `<p:sp><p:nvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/>${body(words(text))}</p:sp>`;
    const rels = (kind: string, target: string) => `<Relationships><Relationship Type="x/${kind}" Target="${target}"/></Relationships>`;
    zip.file("ppt/slides/slide1.xml", shape('<p:ph type="body" idx="1"/>', "Item"));
    zip.file("ppt/slides/_rels/slide1.xml.rels", rels("slideLayout", "../slideLayouts/slideLayout1.xml"));
    zip.file("ppt/slideLayouts/slideLayout1.xml", shape('<p:ph type="body" idx="1"/>', "Click to add"));
    zip.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels("slideMaster", "../slideMasters/slideMaster1.xml"));
    zip.file("ppt/slideMasters/slideMaster1.xml", `${shape("", "Footer")}<p:bodyStyle><a:lvl1pPr marL="127000"><a:buChar char="•"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr marL="254000"/></p:otherStyle>`);
    await preparePptx(zip);
    const looks = async (name: string) => read(await zip.file(name)!.async("string"));
    expect(await looks("ppt/slides/slide1.xml")).toEqual([{ text: "Item", list: "bullet", indent: 20 }]);
    expect(await looks("ppt/slideLayouts/slideLayout1.xml")).toEqual([{ text: "Click to add" }]);
    expect(await looks("ppt/slideMasters/slideMaster1.xml")).toEqual([{ text: "Footer", indent: 40 }]);
  });
});
