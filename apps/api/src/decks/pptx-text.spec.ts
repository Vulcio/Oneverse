import { describe, expect, it } from "vite-plus/test";
import { numberingOf } from "./pptx-text.js";
import { line, readSample, sp, xfrm, type SamplePptx } from "./pptx.sample.js";

const box = xfrm(0, 0, 400, 200);
/** The paragraphs of the first words on a slide: their words, and how they're laid out. */
async function paragraphs(words: string, more: Partial<SamplePptx> = {}, body = "", ph = "") {
  const { slides } = await readSample({ ...more, slides: [sp({ box, words, body, ph })] });
  const text = slides[0]!.elements.find((element) => element.kind === "text")!;
  if (text.kind !== "text") return [];
  // Each run with its size, which a box says once for the most of them.
  return text.paragraphs.map((one) => ({ ...one, runs: one.runs.map((run) => ({ size: text.size, ...run })) }));
}
const laidOut = async (...from: Parameters<typeof paragraphs>) => (await paragraphs(...from)).map(({ runs, lineHeight: _, ...look }) => ({ text: runs.map((run) => run.text).join(""), ...look }));

describe("a PowerPoint's lists and tabs (issue #845)", () => {
  it("keeps where words start, and a bullet's sign, colour and size", async () => {
    const pPr = '<a:pPr marL="381000" indent="-254000"><a:buClr><a:srgbClr val="FF0000"/></a:buClr><a:buSzPct val="80000"/><a:buFont typeface="Arial"/><a:buChar char="–"/></a:pPr>';
    expect(await laidOut(line("One", undefined, pPr))).toEqual([{ text: "One", list: "bullet", indent: 60, firstLine: -40, marker: { char: "–", color: "#ff0000", size: 0.8 } }]);
  });

  it("takes them from the styles above, nearest first, by level", async () => {
    const styles = '<p:bodyStyle><a:lvl1pPr marL="127000" indent="-127000"><a:buChar char="•"/></a:lvl1pPr><a:lvl2pPr marL="254000" indent="-127000"><a:buChar char="–"/></a:lvl2pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr marL="254000"/></p:otherStyle>';
    const ph = '<p:ph type="body" idx="1"/>';
    const layout = sp({ ph, body: '<a:bodyPr/><a:lstStyle><a:lvl2pPr marL="508000"/></a:lstStyle>', words: line("Click to add text") });
    const words = line("One") + line("Under", undefined, '<a:pPr lvl="1"/>') + line("Plain", undefined, '<a:pPr marL="0" indent="0"><a:buNone/></a:pPr>');
    expect(await laidOut(words, { styles, layout }, "", ph)).toEqual([
      { text: "One", list: "bullet", indent: 20, firstLine: -20 },
      // Its layout says only where it starts: its sign is still the master's.
      { text: "Under", list: "bullet", level: 1, indent: 80, firstLine: -20, marker: { char: "–" } },
      { text: "Plain" },
    ]);
  });

  it("knows a sign font's bullets, and shows • for one it doesn't", async () => {
    const bullet = (font: string, char: string) => `<a:pPr><a:buFont typeface="${font}"/><a:buChar char="${char}"/></a:pPr>`;
    const words = line("a", undefined, bullet("Wingdings", "ü")) + line("b", undefined, bullet("Monotype Sorts", "l")) + line("c", undefined, bullet("Webdings", "x"));
    expect((await paragraphs(words)).map((one) => one.marker)).toEqual([{ char: "✓" }, { char: "●", size: 0.75 }, undefined]);
  });

  it("keeps a numbering and the number it starts at", async () => {
    expect(await laidOut(line("One", undefined, '<a:pPr><a:buAutoNum type="alphaLcParenR" startAt="4"/></a:pPr>'))).toEqual([{ text: "One", list: "number", numbering: "a)", start: 4, indent: 0 }]);
    expect(["arabicPeriod", "romanUcParenBoth", "arabicPlain", "circleNumDbPlain"].map(numberingOf)).toEqual(["1.", "(I)", "1", "1."]);
  });

  it("keeps where tabs stop, only for words with tabs in them", async () => {
    const pPr = '<a:pPr defTabSz="457200"><a:tabLst><a:tab pos="1270000" algn="l"/><a:tab pos="2540000" algn="r"/></a:tabLst></a:pPr>';
    expect(await laidOut(line("Tea\tCoffee", undefined, pPr) + line("Water", undefined, pPr))).toEqual([{ text: "Tea\tCoffee", tabs: [{ at: 200 }, { at: 400, align: "right" }], tabEvery: 72 }, { text: "Water" }]);
  });

  it("keeps a bullet that's a picture (#865), its size with it; one whose picture is missing is a plain bullet", async () => {
    const pPr = '<a:pPr marL="254000" indent="-254000"><a:buSzPct val="120000"/><a:buBlip><a:blip r:embed="star"/></a:buBlip></a:pPr>';
    const rels = [{ id: "star", kind: "image", target: "../media/star.png" }];
    expect((await paragraphs(line("One", undefined, pPr), { rels, files: { "ppt/media/star.png": "png" } }))[0]!.marker).toEqual({ file: "ppt/media/star.png", size: 1.2 });
    expect((await paragraphs(line("One", undefined, pPr), { rels }))[0]!.marker).toEqual({ size: 1.2 });
  });
});

describe("a PowerPoint's words", () => {
  it("keeps each line's own height (#863): a break as big as the words before it, an empty line its own size", async () => {
    const read = await paragraphs('<a:p><a:r><a:rPr sz="4000"/><a:t>Big</a:t></a:r><a:br><a:rPr sz="1200"/></a:br><a:br><a:rPr sz="1200"/></a:br><a:r><a:rPr sz="2000"/><a:t>small</a:t></a:r></a:p><a:p><a:endParaRPr sz="800"/></a:p>');
    expect(read.map(({ runs }) => runs.map((run) => [run.text, run.size]))).toEqual([[["Big\n", 80], ["\n", 24], ["small", 40]], [["\u00a0", 16]]]);
  });

  it("keeps a paragraph's spacing and its letters', exact where it's in points", async () => {
    const pPr = '<a:pPr algn="ctr"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:spcAft><a:spcPts val="500"/></a:spcAft></a:pPr>';
    const [one] = await paragraphs(line("Wide", 'sz="2000" spc="300"', pPr));
    expect(one).toMatchObject({ align: "center", spaceBefore: 20, spaceAfter: 10, runs: [{ text: "Wide", size: 40, letterSpacing: 6 }] });
    expect(one!.lineHeight).toBeGreaterThan(0.8);
    expect(one!.lineHeight).toBeLessThan(1.2);
  });

  it("writes capitals where the look says so, its own or its layout's", async () => {
    const ph = '<p:ph type="body" idx="20"/>';
    const layout = sp({ ph, body: '<a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr cap="all"/></a:lvl1pPr></a:lstStyle>', words: line("Click") });
    expect((await laidOut(line("September", ""), { layout }, "", ph))[0]!.text).toBe("SEPTEMBER");
    expect((await laidOut(line("September", 'cap="none"'), { layout }, "", ph))[0]!.text).toBe("September");
    expect((await laidOut(line("loud &amp; clear", 'cap="all"')))[0]!.text).toBe("LOUD & CLEAR");
  });

  it("draws outlined words with no fill as their outline (Tennis deck)", async () => {
    const outlined = `<a:ln><a:solidFill><a:srgbClr val="DCFC62"/></a:solidFill></a:ln><a:noFill/>`;
    const [one] = await paragraphs(line("DEUCE", 'sz="2000"', "", outlined));
    expect(one!.runs[0]).toMatchObject({ text: "DEUCE", outline: "#dcfc62" });
  });

  it("takes the theme's fonts by their name there", async () => {
    const { slides } = await readSample({ slides: [sp({ box, words: line("Title", "", "", '<a:latin typeface="+mj-lt"/>') })] });
    expect(slides[0]!.elements[0]).toMatchObject({ kind: "text", font: "Georgia" });
  });

  it("centres a single line in its shape as a block (issue #845), whatever its own alignment; not several, nor one that wraps", async () => {
    const align = async (body: string, words: string) => (await paragraphs(words, {}, `<a:bodyPr ${body}/>`)).map((one) => one.align);
    const left = '<a:pPr algn="l"/>';
    expect(await align('wrap="none" anchorCtr="1"', line("Structurelles", undefined, left))).toEqual(["center"]);
    expect(await align('anchorCtr="1"', line("Short", undefined, '<a:pPr algn="r"/>'))).toEqual(["center"]);
    for (const [body, words] of [
      ['wrap="none" anchorCtr="1"', line("One", undefined, left) + line("Two", undefined, left)],
      ['anchorCtr="1"', line("Far too many words to stand on a single line of a box this wide", undefined, left)],
      ['wrap="none" vert="vert270" anchorCtr="1"', line("Up", undefined, left)],
      ['wrap="none" anchorCtr="0"', line("Left", undefined, left)],
    ] as const)
      expect(await align(body, words)).not.toContain("center");
  });
});
