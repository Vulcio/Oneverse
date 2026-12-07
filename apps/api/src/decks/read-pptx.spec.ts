import { readDeckDocument, emptyDeckDocument } from "@oneverse/core";
import type { Slide as PptxSlide } from "pptxtojson/dist/index.js";
import { describe, expect, it } from "vite-plus/test";
import JSZip from "jszip";
import { alphaOf, elbow, hex, htmlText, paragraphsFromHtml, pptxPictures, pptxPlacement, slideFromPptx, turned, type PptxLeftOut } from "./read-pptx.js";
import { preparePptx } from "./pptx-prepare.js";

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
    expect(title).toMatchObject({ kind: "text", x: 158, y: 151, w: 1555, h: 202, size: 108, color: "#ffffff", valign: "middle", paragraphs: [{ align: "center", runs: [{ text: "Welcome home", bold: true, font: "Georgia" }] }] });
    expect(sub).toMatchObject({ kind: "text", size: 56, color: "#ffcc00", paragraphs: [{ runs: [{ text: "Coffee & " }, { text: "cake", italic: true, color: "#ffffff" }] }] });
  });

  it("brings in lists, shapes, pictures, groups and tables, and counts what it leaves out", () => {
    const leftOut: PptxLeftOut = {};
    const slide = slideFromPptx(slides[1]!, place, files, { name: "Notices.pptx", page: 2 }, leftOut);
    const kinds = slide.elements.map((element) => (element.kind === "shape" ? element.shape : element.kind));
    expect(kinds).toEqual(["picture", "text", "rect", "ellipse", "rect", "rect", "rect", "text", "text", "text", "text"]);
    expect(slide.elements[0]).toMatchObject({ kind: "picture", file: "file_png", x: 1800, y: 20, w: 100, h: 40 });
    expect(slide.elements[1]).toMatchObject({ paragraphs: [{ list: "bullet", runs: [{ text: "First point" }] }, { list: "bullet", runs: [{ text: "Second point" }] }] });
    expect(slide.elements[3]).toMatchObject({ shape: "ellipse", fill: "#00aa00", stroke: "#000000", strokeWidth: 4 });
    // In a group, placed in it.
    expect(slide.elements[5]).toMatchObject({ fill: "#123456", x: 220, y: 820, w: 100, h: 40 });
    expect(slide.elements[6]).toMatchObject({ shape: "rect", fill: "#eeeeee", x: 144, y: 936, w: 288, h: 72 });
    expect(leftOut).toEqual({ shapes: 1, charts: 1, media: 1 });
    expect(() => readDeckDocument({ ...emptyDeckDocument(), slides: [slide] })).not.toThrow();
  });

  it("lists the pictures a slide needs, once each", () => {
    expect(pptxPictures(slides[1]!)).toEqual([PNG]);
    expect(pptxPictures(slides[0]!)).toEqual([]);
  });

  it("reads colours and HTML as PowerPoint wrote them", () => {
    expect(hex("#ABC")).toBe("#aabbcc");
    expect(hex("rgba(255, 0, 16, 0.5)")).toBe("#ff0010");
    expect(hex("rgba(0,0,0,0)")).toBeUndefined();
    expect(hex("#11223300")).toBeUndefined();
    expect(htmlText("<p>One<br>two</p><p>three</p>")).toBe("One\ntwo\nthree");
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
    expect(arrow).toMatchObject({ shape: "path", path: "M0 0 L100 25 L0 50 Z", pathBox: [100, 50], rotate: -10, flip: "h", fill: "#00ff00" });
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
    // Mirrored upside down: it rises, the middle part going up.
    expect(elbow({ x: 0, y: 0, w: 100, h: 40, flip: "v" }, 0.5)[1]).toEqual({ x: 50, y: 0, w: 0, h: 40 });
    expect(turned(-370)).toBe(-10);
    expect(turned(350)).toBe(-10);
    expect(turned(540)).toBe(180);
  });

  it("keeps a paragraph's spacing, letter spacing and a cell's own colours", () => {
    expect(alphaOf("#11223380")).toBe(0.5);
    expect(alphaOf("rgba(0, 0, 0, 0.25)")).toBe(0.25);
    expect(alphaOf("#112233")).toBe(1);
    expect(paragraphsFromHtml(`<p style="line-height: 0.9;margin-top: 10pt;margin-bottom: 5pt;">${span("font-size: 20pt;letter-spacing: 3pt;", "Wide")}</p>`, 2)).toEqual([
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
    const ready = await JSZip.loadAsync(await preparePptx((await zip.generateAsync({ type: "uint8array" })).buffer as ArrayBuffer));
    const slide = await ready.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide).toContain('<p:spPr><a:xfrm rot="16200000">');
    expect(slide).toContain("<a:t>SEPTEMBER</a:t>");
    expect(slide).not.toContain('idx="17"');
    expect(slide).toContain("<a:t>LOUD &amp; CLEAR</a:t>");
  });
});
