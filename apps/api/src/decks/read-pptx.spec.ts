import { DeckSlideSchema, readDeckDocument, emptyDeckDocument, type DeckLeftOutPlace } from "@oneverse/core";
import type { Slide as PptxSlide } from "pptxtojson/dist/index.js";
import { describe, expect, it } from "vite-plus/test";
import JSZip from "jszip";
import { alphaOf, compactPath, cropOf, elbow, gradientOf, hex, lineEnd, htmlText, paragraphsFromHtml, pptxPictures, pptxPlacement, slideFromPptx, turned, type PptxLeftOut } from "./read-pptx.js";
import { openPptx } from "./pptx-package.js";
import { emptyLines, outlines, pptxMotion, preparePptx, unpaintedLines } from "./pptx-prepare.js";

// What pptxtojson 3 reads from a PowerPoint made with PptxGenJS (issue #647), cut down to what's read here.
const span = (style: string, text: string) => `<span style="${style}">${text}</span>`;
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const shape = (fields: Record<string, unknown>) => ({ type: "shape", id: "2", left: 72, top: 72, width: 792, height: 108, borderColor: "#000000", borderWidth: 0, borderType: "solid", borderStrokeDasharray: "0", fill: null, content: "", isFlipV: false, isFlipH: false, rotate: 0, shapType: "rect", vAlign: "up", wrap: true, name: "", order: 1, ...fields });
const slides = [
  {
    fill: { type: "color", value: "#1F3A5F" },
    layoutElements: [],
    elements: [
      shape({ vAlign: "mid", textInset: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 }, content: `<p style="text-align: center;">${span("color: #FFFFFF;font-size: 54pt;font-family: Georgia;font-weight: bold;", "Welcome home")}</p>` }),
      shape({ top: 216, height: 72, content: `<p>${span("color: #FFCC00;font-size: 28pt;", "Coffee &amp; ")}${span("color: #FFFFFF;font-size: 28pt;font-style: italic;", "cake")}</p>` }),
    ],
    note: '<p style="text-align:left;">Greet the visitors</p>',
  },
  {
    fill: { type: "color", value: "#FFFFFF" },
    layoutElements: [{ type: "image", id: "9", left: 900, top: 10, width: 50, height: 20, base64: PNG, ref: "", blob: "", rotate: 0, isFlipH: false, isFlipV: false, order: 0, geom: "rect", borderColor: "#000000", borderWidth: 0, borderType: "solid", borderStrokeDasharray: "0" }],
    elements: [
      shape({ content: `<ul style="list-style-type: disc"><li>${span("color: #222222;font-size: 24pt;", "First point")}</li><li>${span("color: #222222;font-size: 24pt;", "Second point")}</li></ul>` }),
      shape({ left: 504, width: 216, height: 144, fill: { type: "color", value: "#FF0000" } }),
      shape({ left: 504, top: 288, width: 144, height: 144, shapType: "ellipse", borderWidth: 2, fill: { type: "color", value: "#00AA00" } }),
      shape({ left: 0, top: 0, width: 50, height: 50, shapType: "star5", fill: { type: "color", value: "#0000FF" } }),
      { type: "group", id: "7", left: 100, top: 400, width: 200, height: 100, rotate: 0, isFlipH: false, isFlipV: false, order: 5, elements: [shape({ left: 10, top: 10, width: 50, height: 20, fill: { type: "color", value: "#123456" } })] },
      { type: "table", id: "8", left: 72, top: 468, width: 288, height: 72, order: 6, borders: {}, rowHeights: [0, 0], colWidths: [144, 144], data: [[{ text: "<p>A</p>", vAlign: "up", borders: {}, fillColor: "#EEEEEE" }, { text: "<p>B</p>", vAlign: "up", borders: {} }], [{ text: "<p>1</p>", vAlign: "up", borders: {} }, { text: "<p>2</p>", vAlign: "up", borders: {} }]] },
      { type: "chart", id: "10", left: 0, top: 0, width: 10, height: 10, order: 7 },
      { type: "video", id: "11", left: 0, top: 0, width: 10, height: 10, order: 8, ref: "", blob: "" },
    ],
    note: "",
  },
] as unknown as PptxSlide[];

const place = pptxPlacement({ width: 960, height: 540 }, { width: 1920, height: 1080 });
const files = (url: string) => (url === PNG ? "file_png" : undefined);

describe("PowerPoint slides into a deck's (#647)", () => {
  it("scales the page into the canvas, centred when the shapes differ", () => {
    expect(pptxPlacement({ width: 960, height: 540 }, { width: 1920, height: 1080 })).toEqual({ scale: 2, x: 0, y: 0 });
    expect(pptxPlacement({ width: 720, height: 540 }, { width: 1920, height: 1080 })).toEqual({ scale: 2, x: 240, y: 0 });
  });

  it("keeps a text box's words, looks and place, and the slide's background and notes", () => {
    const slide = slideFromPptx(slides[0]!, place, files, { name: "Notices.pptx", page: 1 });
    expect(slide.background.color).toBe("#1f3a5f");
    expect(slide.notes).toBe("Greet the visitors");
    expect(slide.source).toEqual({ kind: "pptx", name: "Notices.pptx", page: 1 });
    const [title, sub] = slide.elements;
    // Its inner margins (7.2pt, 3.6pt) taken off its box; 54pt is 108 canvas units at twice the size.
    expect(title).toMatchObject({ kind: "text", x: 158, y: 151, w: 1555, h: 202, size: 108, color: "#ffffff", font: "Georgia", valign: "middle", paragraphs: [{ align: "center", runs: [{ text: "Welcome home", bold: true }] }] });
    expect(sub).toMatchObject({ kind: "text", size: 56, color: "#ffcc00", paragraphs: [{ runs: [{ text: "Coffee & " }, { text: "cake", italic: true, color: "#ffffff" }] }] });
  });

  it("brings in lists, shapes, pictures, groups and tables, and counts what it leaves out", () => {
    const leftOut: PptxLeftOut = {};
    const places: DeckLeftOutPlace[] = [];
    const slide = slideFromPptx(slides[1]!, place, files, { name: "Notices.pptx", page: 2 }, leftOut, places);
    const kinds = slide.elements.map((element) => (element.kind === "shape" ? element.shape : element.kind));
    expect(kinds).toEqual(["picture", "text", "rect", "ellipse", "rect", "rect", "rect", "text", "text", "text", "text"]);
    expect(slide.elements[0]).toMatchObject({ kind: "picture", file: "file_png", x: 1800, y: 20, w: 100, h: 40 });
    expect(slide.elements[1]).toMatchObject({ paragraphs: [{ list: "bullet", runs: [{ text: "First point" }] }, { list: "bullet", runs: [{ text: "Second point" }] }] });
    expect(slide.elements[3]).toMatchObject({ shape: "ellipse", fill: "#00aa00", stroke: "#000000", strokeWidth: 4 });
    // In a group, placed in it.
    expect(slide.elements[5]).toMatchObject({ fill: "#123456", x: 220, y: 820, w: 100, h: 40 });
    expect(slide.elements[6]).toMatchObject({ shape: "rect", fill: "#eeeeee", x: 144, y: 936, w: 288, h: 72 });
    expect(leftOut).toEqual({ shapes: 1, charts: 1, media: 1 });
    // And where, on the deck's canvas (issue #683).
    expect(places).toEqual([
      { kind: "shapes", slideId: slide.id, x: 0, y: 0, w: 100, h: 100 },
      { kind: "charts", slideId: slide.id, x: 0, y: 0, w: 20, h: 20 },
      { kind: "media", slideId: slide.id, x: 0, y: 0, w: 20, h: 20 },
    ]);
    expect(() => readDeckDocument({ ...emptyDeckDocument(), slides: [slide] })).not.toThrow();
  });

  it("lists the pictures a slide needs, once each", () => {
    expect(pptxPictures(slides[1]!)).toEqual([PNG]);
    expect(pptxPictures(slides[0]!)).toEqual([]);
  });

  it("keeps the points under a point, written inside it (issue #841)", () => {
    const item = (words: string, under = "") => `<li><p>${span("font-size: 10pt;", words)}</p>${under}</li>`;
    const read = paragraphsFromHtml(`<ul>${item("a", `<ol style="list-style-type: decimal">${item("b", `<ul>${item("c")}</ul>`)}${item("d")}</ol>`)}${item("e")}</ul>`, 1);
    expect(read.map(({ list, level, runs }) => [runs[0]!.text, list, level ?? 0])).toEqual([["a", "bullet", 0], ["b", "number", 1], ["c", "bullet", 2], ["d", "number", 1], ["e", "bullet", 0]]);
  });

  it("keeps an empty line as high as the words that would be typed there", () => {
    const line = '<a:p><a:pPr/><a:endParaRPr lang="en" sz="800"/></a:p>';
    expect(emptyLines(line)).toBe('<a:p><a:pPr/><a:r><a:rPr lang="en" sz="800"></a:rPr><a:t>\u00a0</a:t></a:r><a:endParaRPr lang="en" sz="800"/></a:p>');
    const words = '<a:p><a:r><a:t>a</a:t></a:r><a:endParaRPr sz="800"/></a:p>';
    expect(emptyLines(words)).toBe(words);
  });

  it("starts words set in from their box's left where PowerPoint does", () => {
    const line = (settings: object) => `<p>${span("font-size: 10pt;", `\ue0f0${JSON.stringify({ list: null, level: 0, indent: 0, firstLine: 0, ...settings })}\ue0f1\ue0f2Words`)}</p>`;
    expect(paragraphsFromHtml(line({ indent: 254000, firstLine: -127000 }) + line({}), 2)).toEqual([
      { runs: [{ text: "Words", size: 20 }], indent: 40, firstLine: -20 },
      { runs: [{ text: "Words", size: 20 }] },
    ]);
  });

  it("reads colours and HTML as PowerPoint wrote them", () => {
    expect(hex("#ABC")).toBe("#aabbcc");
    expect(hex("rgba(255, 0, 16, 0.5)")).toBe("#ff0010");
    expect(hex("rgba(0,0,0,0)")).toBeUndefined();
    expect(hex("#11223300")).toBeUndefined();
    expect(htmlText("<p>One<br>two</p><p>three</p>")).toBe("One\ntwo\nthree");
  });

  it("keeps each line's own height (#863): a break as big as the words before it, an empty line its own size, spacing in points exact", () => {
    const line = (points: number, words: string) => span(`font-size: ${points}pt;`, words);
    // What preparePptx makes of a line break, with its look.
    const lines = paragraphsFromHtml(`<p style="line-height: 46.25pt;">${line(40, "Big")}${line(12, "\ue0f3")}${line(12, "\ue0f3")}${line(20, "small")}</p>`, 2);
    expect(lines).toEqual([{ runs: [{ text: "Big\n", size: 80 }, { text: "\n", size: 24 }, { text: "small", size: 40 }], lineExact: 92.5 }]);
    // One pptxtojson left as it is, and what it fills a last empty line with: like the words before.
    expect(paragraphsFromHtml(`<p>${line(40, "Big")}<br>&nbsp;</p>`, 1)[0]!.runs).toEqual([{ text: expect.stringMatching(/^Big\n.$/), size: 40 }]);
    expect(paragraphsFromHtml('<ol><li>a</li><ul><li>b</li></ul></ol>', 1)).toEqual([
      { runs: [{ text: "a" }], list: "number" },
      { runs: [{ text: "b" }], list: "bullet", level: 1 },
    ]);
    expect(paragraphsFromHtml('<p><a href="https://example.org">site</a></p>', 1)).toEqual([{ runs: [{ text: "site", link: "https://example.org" }] }]);
  });

  it("turns, mirrors and draws shapes as PowerPoint does, in turned groups too", () => {
    const leftOut: PptxLeftOut = {};
    const slide = slideFromPptx(
      {
        fill: { type: "color", value: "#FFFFFF" },
        layoutElements: [],
        elements: [
          // Listed after the arrow, stacked under it.
          shape({ order: 9, left: 0, top: 0, width: 10, height: 10, fill: { type: "color", value: "#FF000080" } }),
          shape({ order: 1, left: 100, top: 100, width: 100, height: 50, rotate: -370, isFlipH: true, shapType: "rightArrow", path: "M0 0 L100 25 L0 50 Z", pathViewBox: { width: 100, height: 50 }, fill: { type: "color", value: "#00FF00" } }),
          shape({ order: 2, left: 0, top: 100, width: 200, height: 0, shapType: "straightConnector1", borderWidth: 1, borderColor: "#000000", borderType: "dashed" }),
          { type: "group", id: "g", order: 3, left: 400, top: 100, width: 100, height: 100, rotate: 90, isFlipH: false, isFlipV: false, elements: [shape({ left: 0, top: 0, width: 50, height: 20, fill: { type: "color", value: "#123456" } })] },
        ],
        note: "",
      } as unknown as PptxSlide,
      place,
      files,
      { name: "Shapes.pptx", page: 1 },
      leftOut,
    );
    const [arrow, line, turnedRect, seeThrough] = slide.elements;
    expect(arrow).toMatchObject({ shape: "path", path: "M0 0L100 25L0 50Z", pathBox: [100, 50], rotate: -10, flip: "h", fill: "#00ff00" });
    expect(line).toMatchObject({ shape: "line", h: 0, w: 400, stroke: "#000000", dash: "dash" });
    // The group's corner part, a quarter turn clockwise about the group's middle (450, 150): its own middle from (425, 110) to (490, 125).
    expect(turnedRect).toMatchObject({ rotate: 90, x: Math.round((490 - 25) * 2), y: Math.round((125 - 10) * 2), w: 100, h: 40 });
    expect(seeThrough).toMatchObject({ fill: "#ff0000", opacity: 0.5 });
    expect(leftOut).toEqual({});
  });

  it("draws an elbow connector as its straight parts", () => {
    expect(elbow({ x: 0, y: 0, w: 100, h: 40 }, 0.5)).toEqual([
      { x: 0, y: 0, w: 50, h: 0 },
      { x: 50, y: 0, w: 0, h: 40 },
      { x: 50, y: 40, w: 50, h: 0 },
    ]);
    // Mirrored upside down: it rises, the middle part going up (drawn from its start, at the bottom).
    expect(elbow({ x: 0, y: 0, w: 100, h: 40, flip: "v" }, 0.5)[1]).toEqual({ x: 50, y: 0, w: 0, h: 40, flip: "v" });
    expect(elbow({ x: 0, y: 0, w: 100, h: 40, flip: "h" }, 0.5)[0]).toEqual({ x: 50, y: 0, w: 50, h: 0, flip: "h" });
    expect(turned(-370)).toBe(-10);
    expect(turned(350)).toBe(-10);
    expect(turned(540)).toBe(180);
  });

  it("crops pictures, cuts picture-filled shapes to their outline and keeps arrowheads", () => {
    const leftOut: PptxLeftOut = {};
    const picture = { type: "image", id: "3", left: 0, top: 0, width: 100, height: 100, base64: PNG, ref: "", blob: "", rotate: 0, isFlipH: false, isFlipV: false, geom: "rect", borderColor: "#000000", borderWidth: 0, borderType: "solid", borderStrokeDasharray: "0" };
    const slide = slideFromPptx(
      {
        fill: { type: "color", value: "#FFFFFF" },
        layoutElements: [],
        elements: [
          { ...picture, order: 1, rect: { l: 25, r: 25, t: -10 } },
          shape({ order: 2, shapType: "custom", path: "M0 0 L10 0 L5 10 Z", pathViewBox: { width: 10, height: 10 }, fill: { type: "image", value: { base64: PNG, ref: "", blob: "", opacity: 1 } } }),
          shape({ order: 3, width: 200, height: 0, shapType: "straightConnector1", borderWidth: 1, borderColor: "#000000", headEnd: { type: "oval" }, tailEnd: { type: "triangle", width: "lg", length: "sm" } }),
          shape({ order: 4, width: 100, height: 40, shapType: "bentConnector3", borderWidth: 1, borderColor: "#000000", keypoints: { adj1: 1 }, tailEnd: { type: "arrow" } }),
          shape({ order: 5, borderWidth: 1, borderColor: "#000000", fill: { type: "color", value: "#FF000080" } }),
        ],
        note: "",
      } as unknown as PptxSlide,
      place,
      files,
      { name: "Pictures.pptx", page: 1 },
      leftOut,
    );
    const [cropped, cut, line, ...rest] = slide.elements;
    const elbowParts = rest.slice(0, 3);
    // A see-through fill under a solid line: two drawings.
    expect(rest.slice(3)).toMatchObject([{ fill: "#ff0000", opacity: 0.5 }, { stroke: "#000000" }]);
    expect(rest[4]).not.toHaveProperty("fill");
    expect(cropped).toMatchObject({ kind: "picture", fit: "fill", crop: { l: 0.25, r: 0.25, t: -0.1, b: 0 } });
    expect(cut).toMatchObject({ kind: "picture", file: "file_png", fit: "fill", path: "M0 0L10 0L5 10Z", pathBox: [10, 10] });
    expect(line).toMatchObject({ shape: "line", start: { kind: "oval", width: "medium", length: "medium" }, end: { kind: "triangle", width: "large", length: "small" } });
    expect(elbowParts).toHaveLength(3);
    expect(elbowParts[0]).not.toHaveProperty("end");
    expect(elbowParts[2]).toMatchObject({ end: { kind: "arrow" } });
    expect(leftOut).toEqual({});
    expect(cropOf({ l: 60, r: 50 })).toBeUndefined();
    expect(cropOf(undefined)).toBeUndefined();
    expect(lineEnd({ type: "none" })).toBeUndefined();
    // A long drawn path, written shorter: rounded to its size.
    expect(compactPath("M 624.4065260873253,360.3899 C 1e2 -0.00001 .5 5", 640)).toBe("M624.4,360.4C100 0 0.5 5");
    expect(DeckSlideSchema.safeParse(slide).error?.issues).toBeUndefined();
  });

  it("keeps a paragraph's spacing, letter spacing and a cell's own colours", () => {
    expect(alphaOf("#11223380")).toBe(0.5);
    expect(alphaOf("rgba(0, 0, 0, 0.25)")).toBe(0.25);
    expect(alphaOf("#112233")).toBe(1);
    expect(paragraphsFromHtml(`<p style="line-height: 1.08;margin-top: 10pt;margin-bottom: 5pt;">${span("font-size: 20pt;letter-spacing: 3pt;", "Wide")}</p>`, 2)).toEqual([
      { runs: [{ text: "Wide", size: 40, letterSpacing: 6 }], lineHeight: 1.08, spaceBefore: 20, spaceAfter: 10 },
    ]);
    // A list item's looks are on the paragraph in it.
    expect(paragraphsFromHtml(`<ul><li><p style="text-align: center;margin-top: 10pt;">${span("font-size: 10pt;", "Item")}</p></li></ul>`, 1)).toEqual([{ runs: [{ text: "Item", size: 10 }], align: "center", list: "bullet", spaceBefore: 10 }]);
    const table = slideFromPptx(
      { fill: null, layoutElements: [], note: "", elements: [{ type: "table", id: "t", order: 1, left: 0, top: 0, width: 100, height: 20, borders: {}, rowHeights: [20], colWidths: [100], data: [[{ text: "<p>Head</p>", vAlign: "mid", fontColor: "#FFFFFF", fontBold: true, fillColor: "#333333", borders: { top: { borderColor: "#000000", borderWidth: 1 }, bottom: { borderColor: "#000000", borderWidth: 1 }, left: { borderColor: "#000000", borderWidth: 1 }, right: { borderColor: "#000000", borderWidth: 1 } } }]] }] } as unknown as PptxSlide,
      place,
      files,
      { name: "Table.pptx", page: 1 },
    );
    expect(table.elements[0]).toMatchObject({ shape: "rect", fill: "#333333", stroke: "#000000", strokeWidth: 2 });
    expect(table.elements[1]).toMatchObject({ kind: "text", color: "#ffffff", paragraphs: [{ runs: [{ text: "Head", bold: true }] }] });
  });
});

describe("A PowerPoint made ready to read (#647)", () => {
  const sp = (ph: string, spPr: string, body: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr>${spPr}<p:txBody><a:bodyPr/>${body}</p:txBody></p:sp>`;
  const slideXml = (shapes: string) => `<p:sld><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`;

  it("names its parts with slashes, takes a placeholder's turn from its layout, hides empty ones and writes capitals", async () => {
    const zip = new JSZip();
    zip.file("ppt\\slides\\slide1.xml", slideXml([
      sp('<p:ph type="body" idx="20"/>', "<p:spPr/>", "<a:p><a:r><a:rPr/><a:t>September</a:t></a:r></a:p>"),
      sp('<p:ph type="body" idx="17"/>', "<p:spPr/>", "<a:p><a:endParaRPr/></a:p>"),
      sp("", "<p:spPr/>", '<a:p><a:r><a:rPr cap="all"/><a:t>loud &amp; clear</a:t></a:r></a:p>'),
    ].join("")));
    zip.file("ppt\\slides\\_rels\\slide1.xml.rels", '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>');
    zip.file(
      "ppt\\slideLayouts\\slideLayout1.xml",
      slideXml(sp('<p:ph type="body" idx="20"/>', '<p:spPr><a:xfrm rot="16200000"><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm></p:spPr>', '<a:lstStyle><a:lvl1pPr><a:defRPr cap="all"/></a:lvl1pPr></a:lstStyle><a:p/>')),
    );
    const ready = await openPptx(await zip.generateAsync({ type: "uint8array" }));
    await preparePptx(ready);
    const slide = await ready.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide).toContain('<p:spPr><a:xfrm rot="16200000">');
    expect(slide).toContain("<a:t>SEPTEMBER</a:t>");
    expect(slide).not.toContain('idx="17"');
    expect(slide).toContain("<a:t>LOUD &amp; CLEAR</a:t>");
  });

  it("makes a picture cut to its layout's outline a shape filled with it, its crop in its name", async () => {
    const zip = new JSZip();
    const pic = (ph: string, spPr: string) => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Photo"/><p:cNvPicPr/><p:nvPr>${ph}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="10000" t="-35"/><a:stretch/></p:blipFill>${spPr}</p:pic>`;
    const custom = '<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path></a:pathLst></a:custGeom>';
    zip.file("ppt/slides/slide1.xml", slideXml([
      pic('<p:ph type="pic" idx="14"/>', '<p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm></p:spPr>'),
      pic('<p:ph type="pic" idx="15"/>', '<p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm></p:spPr>'),
      pic("", '<p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'),
    ].join("")));
    zip.file("ppt/slides/_rels/slide1.xml.rels", '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>');
    zip.file("ppt/slideLayouts/slideLayout1.xml", slideXml(sp('<p:ph type="pic" idx="14"/>', `<p:spPr>${custom}</p:spPr>`, "<a:p/>") + sp('<p:ph type="pic" idx="15"/>', '<p:spPr><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></p:spPr>', "<a:p/>")));
    const ready = await openPptx(await zip.generateAsync({ type: "uint8array" }));
    await preparePptx(ready);
    const slide = await ready.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide).toContain(`<p:sp><p:nvSpPr><p:cNvPr id="4" name="oneverse:crop 10000 -35 0 0"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="14"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm>${custom}<a:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></p:spPr></p:sp>`);
    // An oval: pptxtojson reads it from the picture, given it here.
    expect(slide).toContain('<a:ext cx="3" cy="4"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></p:spPr></p:pic>');
    expect(slide.match(/<p:pic>/g)).toHaveLength(2);
  });
});

describe("a PowerPoint's animations and transitions (issue #652)", () => {
  const fade = (spid: string) => `<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3"><p:childTnLst><p:par><p:cTn id="4" presetID="10" presetClass="entr" nodeType="clickEffect"><p:childTnLst><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="5" dur="500"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;

  it("reads them slide by slide in the PowerPoint's order", async () => {
    const zip = new JSZip();
    zip.file("ppt/presentation.xml", '<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>');
    zip.file(
      "ppt/_rels/presentation.xml.rels",
      '<Relationships><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>',
    );
    zip.file("ppt/slides/slide1.xml", `<p:sld>${fade("4")}</p:sld>`);
    zip.file("ppt/slides/slide2.xml", '<p:sld><mc:AlternateContent><mc:Choice><p:transition><p14:vortex/></p:transition></mc:Choice><mc:Fallback><p:transition><p:fade/></p:transition></mc:Fallback></mc:AlternateContent></p:sld>');
    const motion = await pptxMotion(zip);
    expect(motion.map((one) => [one.transition?.effect ?? null, one.effects.map((effect) => `${effect.target.spid} ${effect.effect}`)])).toEqual([
      ["fade", []],
      [null, ["4 fade"]],
    ]);
  });

  it("says which elements each of the slide's own shapes became", () => {
    const shapes = new Map<string, string[]>();
    const slide = slideFromPptx(
      { fill: null, layoutElements: [shape({ id: "4", content: "<p>Layout</p>" })], elements: [shape({ id: "4", content: "<p>Hello</p>", fill: { type: "color", value: "#FF0000" } }), { type: "group", id: "7", left: 0, top: 0, width: 100, height: 100, rotate: 0, isFlipH: false, isFlipV: false, order: 2, elements: [shape({ id: "8", fill: { type: "color", value: "#123456" } })] }], note: "" } as unknown as PptxSlide,
      place,
      files,
      { name: "a.pptx", page: 1 },
      {},
      [],
      shapes,
    );
    // A filled box and its words; a group, and the shape in it. The layout's shapes aren't the slide's.
    expect(shapes.get("4")).toEqual(slide.elements.slice(1, 3).map((element) => element.id));
    expect(shapes.get("7")).toEqual([slide.elements[3]!.id]);
    expect(shapes.get("8")).toEqual([slide.elements[3]!.id]);
  });
});

describe("a PowerPoint's gradients (issue #652's scoring)", () => {
  it("keeps each stop's colour and transparency, turning PowerPoint's angle into the screen's", () => {
    const fill = { type: "gradient", value: { rot: 90, path: "line", colors: [{ pos: "100%", color: "#ffffff" }, { pos: "20%", color: "#342c7900" }] } } as never;
    expect(gradientOf(fill)).toEqual({ kind: "linear", angle: 180, stops: [{ at: 0.2, color: "#342c79", alpha: 0 }, { at: 1, color: "#ffffff" }] });
  });

  it("draws a path gradient from its middle, and leaves one colour alone", () => {
    expect(gradientOf({ type: "gradient", value: { rot: 0, path: "circle", colors: [{ pos: "0%", color: "rgba(255, 0, 0, 0.5)" }, { pos: "100%", color: "#000000" }] } } as never)).toMatchObject({ kind: "radial", stops: [{ color: "#ff0000", alpha: 0.5 }, { color: "#000000" }] });
    expect(gradientOf({ type: "color", value: "#ff0000" } as never)).toBeUndefined();
  });
});

describe("outlines with a width and no colour (a Keynote export)", () => {
  const box = (ln: string, extra = "") => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr>${extra}</p:nvPr></p:nvSpPr><p:spPr><a:prstGeom prst="rect"/>${ln}</p:spPr></p:sp>`;

  it("isn't drawn: given no fill", () => {
    expect(unpaintedLines(box('<a:ln w="12700"><a:miter lim="400000"/></a:ln>'), false)).toBe(box('<a:ln w="12700"><a:noFill/><a:miter lim="400000"/></a:ln>'));
    expect(unpaintedLines(box('<a:ln w="12700"/>'), false)).toBe(box('<a:ln w="12700"><a:noFill/></a:ln>'));
    const pic = '<p:pic><p:nvPicPr><p:cNvPr id="3" name="bg.jpg"/></p:nvPicPr><p:spPr><a:ln w="12700"><a:miter lim="400000"/></a:ln></p:spPr></p:pic>';
    expect(unpaintedLines(pic, false)).toContain("<a:noFill/><a:miter");
  });

  it("keeps a coloured outline, a theme style's, and a slide placeholder's (it may take its colour from the layout)", () => {
    const red = box('<a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>');
    expect(unpaintedLines(red, false)).toBe(red);
    const styled = box('<a:ln w="12700"/>').replace("</p:sp>", '<p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef></p:style></p:sp>');
    expect(unpaintedLines(styled, false)).toBe(styled);
    const ph = box('<a:ln w="12700"/>', '<p:ph type="title"/>');
    expect(unpaintedLines(ph, false)).toBe(ph);
    expect(unpaintedLines(ph, true)).toContain("<a:noFill/>");
  });
});

describe("outlined words (Tennis deck)", () => {
  it("makes a run with an outline and no fill all but see-through in the outline's colour", () => {
    const run = '<a:rPr sz="13800"><a:ln><a:solidFill><a:srgbClr val="DCFC62"/></a:solidFill></a:ln><a:noFill/><a:latin typeface="Poppins"/></a:rPr>';
    expect(outlines(run)).toBe('<a:rPr sz="13800"><a:ln><a:solidFill><a:srgbClr val="DCFC62"/></a:solidFill></a:ln><a:solidFill><a:srgbClr val="DCFC62"><a:alpha val="1"/></a:srgbClr></a:solidFill><a:latin typeface="Poppins"/></a:rPr>');
    const filled = '<a:rPr><a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr>';
    expect(outlines(filled)).toBe(filled);
  });

  it("reads that colour as the words' outline", () => {
    const [paragraph] = paragraphsFromHtml('<p><span style="color: #dcfc6200;font-size: 20pt;">DEUCE</span></p>', 1);
    expect(paragraph!.runs[0]).toMatchObject({ text: "DEUCE", outline: "#dcfc62" });
    expect(paragraph!.runs[0]!.color).toBeUndefined();
  });
});

describe("shadows (issue #846)", () => {
  const made = (fields: Record<string, unknown>) => slideFromPptx({ ...slides[0]!, elements: [shape({ width: 100, height: 100, ...fields })] } as unknown as PptxSlide, place, files, { name: "Shadows.pptx", page: 1 }).elements;
  const words = (look = "") => `<p><span style="font-size: 20pt;${look}">Words</span></p>`;
  const fill = { type: "color", value: "#ff0000" };
  const name = (turns: 0 | 1) => `Box oneverse:shadow #102030 0.5 12700 0 25400 ${turns}`;

  it("falls behind the shape, not the words in it; by the words when nothing is behind them", () => {
    const shadow = { color: "#102030", alpha: 0.5, blur: 2, x: 0, y: 4 };
    expect(made({ name: name(0), fill, content: words() }).map((one) => [one.kind, one.shadow, one.kind === "shape" ? one.morph : null])).toEqual([["shape", shadow, "Box"], ["text", undefined, null]]);
    expect(made({ name: name(0), content: words() }).map((one) => [one.kind, one.shadow])).toEqual([["text", shadow]]);
  });

  it("turns with its shape where the PowerPoint says so", () => {
    expect(made({ name: name(1), fill, rotate: 90 })[0]!.shadow).toMatchObject({ x: -4, y: 0 });
    expect(made({ name: name(0), fill, rotate: 90 })[0]!.shadow).toMatchObject({ x: 0, y: 4 });
  });

  it("is the words' own where they have one", () => {
    expect(made({ fill, content: words("text-shadow: 2.1pt 2.1pt 3pt #0000006e;") }).map((one) => one.shadow)).toEqual([undefined, { color: "#000000", alpha: 0.43, blur: 6, x: 4.2, y: 4.2 }]);
  });
});
