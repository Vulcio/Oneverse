import { DeckSlideSchema, readDeckDocument, emptyDeckDocument } from "@oneverse/core";
import { describe, expect, it } from "vite-plus/test";
import { PptxDeck } from "./pptx-deck.js";
import { openPptx } from "./pptx-package.js";
import { motionOf } from "./pptx-motion.js";
import { line, preset, readSample, SAMPLE_THEME, samplePptx, solid, sp, xfrm } from "./pptx.sample.js";
import { pptxFiles, pptxPlacement, turned } from "./read-pptx.js";

const RED = solid("FF0000");
const LINE = `<a:ln w="12700">${solid("000000")}</a:ln>`;
const files = { "ppt/media/photo.png": "png", "ppt/media/clip.mp4": "mp4" };
const rels = [
  { id: "photo", kind: "image", target: "../media/photo.png" },
  { id: "gone", kind: "image", target: "../media/gone.png" },
  { id: "clip", kind: "video", target: "../media/clip.mp4" },
];
const pic = (spPr: string, { ph = "", crop = "", id = "photo", name = "Photo" } = {}) => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="${name}"/><p:cNvPicPr/><p:nvPr>${ph}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/>${crop}<a:stretch/></p:blipFill><p:spPr>${spPr}</p:spPr></p:pic>`;
const bg = (fill: string) => `<p:bg><p:bgPr>${fill}</p:bgPr></p:bg>`;
const cSld = (shapes: string, ground = "") => `<p:cSld>${ground}<p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
/** What a slide of these shapes becomes. */
const drawn = async (shapes: string, more: Partial<Parameters<typeof samplePptx>[0]> = {}) => (await readSample({ files, rels, ...more, slides: [shapes] })).slides[0]!.elements;

describe("PowerPoint slides into a deck's (#647)", () => {
  it("scales the page into the canvas, centred when the shapes differ", () => {
    expect(pptxPlacement({ width: 960, height: 540 }, { width: 1920, height: 1080 })).toEqual({ scale: 2, x: 0, y: 0 });
    expect(pptxPlacement({ width: 720, height: 540 }, { width: 1920, height: 1080 })).toEqual({ scale: 2, x: 240, y: 0 });
  });

  it("keeps a text box's words, looks and place, and the slide's background", async () => {
    const welcome = '<a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="5400" b="1"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:latin typeface="Georgia"/></a:rPr><a:t>Welcome home</a:t></a:r></a:p>';
    const cake = `<a:p><a:r><a:rPr sz="2800">${solid("FFCC00")}</a:rPr><a:t>Coffee &amp; </a:t></a:r><a:r><a:rPr sz="2800" i="1">${solid("FFFFFF")}</a:rPr><a:t>cake</a:t></a:r></a:p>`;
    const { slides } = await readSample({ slides: [cSld(sp({ box: xfrm(72, 72, 792, 108), body: '<a:bodyPr anchor="ctr"/>', words: welcome }) + sp({ box: xfrm(72, 216, 792, 72), words: cake }), bg(solid("1F3A5F")))] });
    const slide = slides[0]!;
    expect(slide.background.color).toBe("#1f3a5f");
    expect(slide.source).toEqual({ kind: "pptx", name: "Notices.pptx", page: 1 });
    const [title, sub] = slide.elements;
    // Its inner margins (7.2pt, 3.6pt) taken off its box; 54pt is 108 canvas units at twice the size.
    expect(title).toMatchObject({ kind: "text", x: 158, y: 151, h: 202, size: 108, color: "#ffffff", font: "Georgia", valign: "middle", paragraphs: [{ align: "center", runs: [{ text: "Welcome home", bold: true }] }] });
    expect(sub).toMatchObject({ kind: "text", size: 56, color: "#ffcc00", paragraphs: [{ runs: [{ text: "Coffee & " }, { text: "cake", italic: true, color: "#ffffff" }] }] });
  });

  it("brings in shapes and groups, and counts what it leaves out, and where", async () => {
    const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Group"/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="1270000" y="5080000"/><a:ext cx="2540000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr>${sp({ box: xfrm(10, 10, 50, 20) + preset("rect") + solid("123456") })}</p:grpSp>`;
    const chart = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="10" name="Chart"/></p:nvGraphicFramePr>${xfrm(0, 0, 10, 10, "", "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="none"/></a:graphicData></a:graphic></p:graphicFrame>`;
    const from = [cSld(sp({ box: xfrm(504, 72, 216, 144) + preset("rect") + RED }) + sp({ box: xfrm(504, 288, 144, 144) + preset("ellipse") + solid("00AA00") + `<a:ln w="25400">${solid("000000")}</a:ln>` }) + sp({ box: xfrm(0, 0, 50, 50) + preset("star5") + solid("0000FF") }) + group + chart + pic(xfrm(0, 0, 10, 10), { id: "gone" }))];
    const { slides, leftOut, places } = await readSample({ slides: from, files, rels });
    const slide = slides[0]!;
    expect(slide.elements.map((element) => element.kind === "shape" && element.shape)).toEqual(["rect", "ellipse", "path", "rect"]);
    expect(slide.elements[1]).toMatchObject({ fill: "#00aa00", stroke: "#000000", strokeWidth: 4 });
    // In a group twice as wide as what's in it.
    expect(slide.elements[3]).toMatchObject({ fill: "#123456", x: 240, y: 820, w: 200, h: 40 });
    expect(leftOut).toEqual({ charts: 1, pictures: 1 });
    // And where, on the deck's canvas (issue #683).
    expect(places).toEqual([{ kind: "charts", slideId: slide.id, x: 0, y: 0, w: 20, h: 20 }, { kind: "pictures", slideId: slide.id, x: 0, y: 0, w: 20, h: 20 }]);
    expect(() => readDeckDocument({ ...emptyDeckDocument(), slides: [slide] })).not.toThrow();
  });

  it("lists the files a slide shows, once each, a background's and a video's among them", async () => {
    const video = pic(xfrm(0, 0, 10, 10), { ph: '<a:videoFile r:link="clip"/>' });
    const { deck } = await readSample({ slides: [cSld(pic(xfrm(0, 0, 10, 10)) + pic(xfrm(9, 9, 10, 10)) + video, bg('<a:blipFill><a:blip r:embed="photo"/></a:blipFill>')), ""], files, rels });
    expect(pptxFiles((await deck.slide(0))!).sort()).toEqual(["ppt/media/clip.mp4", "ppt/media/photo.png"]);
    expect(pptxFiles((await deck.slide(1))!)).toEqual([]);
  });

  it("keeps a see-through background picture see-through, over white (issue #935)", async () => {
    const ground = (blip: string) => bg(`<a:blipFill><a:blip r:embed="photo">${blip}</a:blip><a:stretch/></a:blipFill>`);
    const { slides } = await readSample({ slides: [cSld("", ground('<a:alphaModFix amt="46000"/>')), cSld("", ground("<a:alphaModFix/>"))], files, rels });
    expect(slides[0]!.background).toMatchObject({ color: "#ffffff", kind: "picture", opacity: 0.46 });
    expect(slides[1]!.background).toMatchObject({ color: "#000000", kind: "picture" });
    expect(slides[1]!.background).not.toHaveProperty("opacity");
  });

  it("keeps a picture whose name in the package is a long one", async () => {
    const name = "ppt/media/a-picture-with-a-name-much-longer-than-the-id-of-a-file-in-a-deck.png";
    const bullet = '<a:pPr><a:buBlip><a:blip r:embed="long"/></a:buBlip></a:pPr>';
    const zip = await samplePptx({ slides: [sp({ box: xfrm(0, 0, 100, 40), words: line("Starred", undefined, bullet) })], files: { [name]: "png" }, rels: [{ id: "long", kind: "image", target: `/${name}` }] });
    const deck = (await PptxDeck.open(zip))!;
    expect(pptxFiles((await deck.slide(0))!)).toEqual([name]);
  });

  it("turns, mirrors and draws shapes as PowerPoint does, in turned groups too", async () => {
    expect([370, -10, 270, 540].map(turned)).toEqual([10, -10, -90, 180]);
    const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name=""/></p:nvGrpSpPr><p:grpSpPr><a:xfrm rot="5400000"><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr>${sp({ box: xfrm(0, 0, 20, 10) + preset("rect") + RED })}</p:grpSp>`;
    const [mirrored, words, inside] = await drawn(sp({ box: xfrm(0, 0, 100, 50, 'rot="2700000" flipH="1" flipV="1"') + preset("rtTriangle") + RED, words: line("Read me") }) + group);
    expect(mirrored).toMatchObject({ shape: "path", rotate: 45, flip: "hv" });
    // Words are never mirrored: upside down, they're turned.
    expect(words).toMatchObject({ kind: "text", rotate: -135 });
    expect(words).not.toHaveProperty("flip");
    // The group's top left corner, turned a quarter, is at its top right.
    expect(inside).toMatchObject({ rotate: 90, x: 170, y: 10, w: 40, h: 20 });
  });

  it("draws lines with their ends, an elbow as its straight parts", async () => {
    const straight = sp({ box: xfrm(0, 0, 200, 0) + preset("straightConnector1") + `<a:ln w="12700">${solid("000000")}<a:headEnd type="oval"/><a:tailEnd type="triangle" w="lg" len="sm"/></a:ln>` });
    const elbow = sp({ box: xfrm(0, 0, 100, 40) + preset("bentConnector3") + `<a:ln w="12700">${solid("000000")}<a:tailEnd type="arrow"/></a:ln>` });
    const [one, ...parts] = await drawn(straight + elbow);
    expect(one).toMatchObject({ shape: "line", start: { kind: "oval", width: "medium", length: "medium" }, end: { kind: "triangle", width: "large", length: "small" } });
    expect(parts).toHaveLength(3);
    expect(parts[0]).not.toHaveProperty("end");
    expect(parts[2]).toMatchObject({ end: { kind: "arrow" } });
  });

  it("crops pictures and cuts them to their outline, their layout's when they say none", async () => {
    const place = xfrm(0, 0, 100, 100);
    const custom = '<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="0"/></a:lnTo><a:lnTo><a:pt x="5" y="10"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>';
    const layout = sp({ ph: '<p:ph type="pic" idx="14"/>', box: custom }) + sp({ ph: '<p:ph type="pic" idx="15"/>', box: preset("ellipse") });
    const elements = await drawn(
      [pic(place + preset("rect"), { crop: '<a:srcRect l="25000" r="25000" t="-10000"/>' }), pic(place, { ph: '<p:ph type="pic" idx="14"/>' }), pic(place, { ph: '<p:ph type="pic" idx="15"/>' }), pic(place + preset("roundRect")), sp({ box: place + custom + '<a:blipFill><a:blip r:embed="photo"/><a:stretch/></a:blipFill>' })].join(""),
      { layout },
    );
    const cut = { kind: "picture", file: "ppt/media/photo.png", fit: "fill", path: expect.stringMatching(/^M0 0L100 0L50 100Z$/), pathBox: [100, 100] };
    expect(elements).toMatchObject([{ kind: "picture", fit: "fill", crop: { l: 0.25, r: 0.25, t: -0.1, b: 0 } }, cut, { round: true }, { radius: 33 }, cut]);
  });

  it("splits a see-through fill from the solid line around it, and keeps gradients as they fade", async () => {
    const [fill, outline, faded, round] = await drawn(
      sp({ box: xfrm(0, 0, 100, 50) + preset("rect") + solid("FF0000", '<a:alpha val="50000"/>') + LINE }) +
        sp({ box: xfrm(0, 0, 100, 100) + preset("rect") + '<a:gradFill><a:gsLst><a:gs pos="20000"><a:srgbClr val="342C79"><a:alpha val="0"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>' }) +
        sp({ box: xfrm(0, 0, 100, 100) + preset("rect") + '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="000000"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>' }),
    );
    expect(fill).toMatchObject({ fill: "#ff0000", opacity: 0.5 });
    expect(outline).toMatchObject({ stroke: "#000000" });
    expect(outline).not.toHaveProperty("fill");
    expect(faded).toMatchObject({ gradient: { kind: "linear", angle: 180, stops: [{ color: "#342c79", alpha: 0 }, { color: "#ffffff" }] } });
    expect(round).toMatchObject({ gradient: { kind: "radial" } });
  });

  it("doesn't draw an outline given a width and no colour (a Keynote export), and draws a theme style's", async () => {
    const bare = '<a:ln w="12700"><a:miter lim="400000"/></a:ln>';
    const style = '<p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="0"/><a:effectRef idx="0"/></p:style>';
    expect(await drawn(sp({ box: xfrm(0, 0, 10, 10) + preset("rect") + bare }))).toEqual([]);
    expect(await drawn(sp({ box: xfrm(0, 0, 10, 10) + preset("rect") + bare, style }))).toMatchObject([{ stroke: "#ff0000", strokeWidth: 2 }]);
  });

  it("leaves arcs, brackets and braces open: their lines, no fill", async () => {
    const [brace] = await drawn(sp({ box: xfrm(0, 0, 10, 100) + preset("leftBrace") + LINE }));
    expect(brace).toMatchObject({ shape: "path", stroke: "#000000" });
    expect(brace).not.toHaveProperty("fill");
  });
});

describe("what a slide's placeholders take from its layout and master (#647)", () => {
  it("takes their place, turn and looks, hides the empty ones, and never shows a prompt", async () => {
    const [month, looks] = [xfrm(10, 20, 100, 40, 'rot="16200000"'), '<a:bodyPr anchor="b"/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="3000"/></a:lvl1pPr></a:lstStyle>'];
    const layout = sp({ ph: '<p:ph type="body" idx="20"/>', box: month, body: looks, words: line("Click to add text") }) + sp({ ph: '<p:ph type="body" idx="17"/>', box: month, words: line("Another") });
    const styles = `<p:titleStyle/><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1000" b="1">${solid("00AA00")}</a:defRPr></a:lvl1pPr></p:bodyStyle>`;
    const elements = await drawn(sp({ ph: '<p:ph type="body" idx="20"/>', words: line("September", "") }) + sp({ id: 3, ph: '<p:ph type="body" idx="17"/>', words: "<a:p><a:endParaRPr/></a:p>" }), { layout, styles });
    expect(elements).toHaveLength(1);
    expect(elements[0]).toMatchObject({ kind: "text", rotate: -90, valign: "bottom", size: 60, color: "#00aa00", paragraphs: [{ align: "right", runs: [{ text: "September", bold: true }] }] });
  });

  it("shows what the layout and master draw under it, unless it hides them", async () => {
    const [master, layout] = [sp({ box: xfrm(0, 0, 10, 10) + preset("rect") + RED }), sp({ box: xfrm(0, 0, 10, 10) + preset("rect") + solid("0000FF") })];
    expect((await drawn("", { master, layout })).map((one) => one.kind === "shape" && one.fill)).toEqual(["#ff0000", "#0000ff"]);
    const zip = await samplePptx({ slides: [""], master, layout });
    zip.file("ppt/slides/slide1.xml", (await zip.file("ppt/slides/slide1.xml")!.async("string")).replace("<p:sld ", '<p:sld showMasterSp="0" '));
    expect((await readSample(zip)).slides[0]!.elements).toEqual([]);
  });

  it("opens a package whose parts are named with backslashes", async () => {
    const zip = await samplePptx({ slides: [sp({ box: xfrm(0, 0, 100, 40), words: line("Hello") })] });
    for (const name of Object.keys(zip.files).filter((one) => one.startsWith("ppt/") && !zip.files[one]!.dir)) {
      zip.file(name.replace(/\//g, "\\"), await zip.file(name)!.async("string"));
      zip.remove(name);
    }
    expect((await readSample(await openPptx(await zip.generateAsync({ type: "uint8array" })))).slides[0]!.elements).toHaveLength(1);
  });
});

describe("a PowerPoint's tables", () => {
  const cell = (words: string, tcPr = "<a:tcPr/>", attrs = "") => `<a:tc ${attrs}><a:txBody><a:bodyPr/>${line(words, 'sz="1000"')}</a:txBody>${tcPr}</a:tc>`;
  const table = (columns: number, rows: string[], tblPr = "<a:tblPr/>") => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="8" name="Table"/></p:nvGraphicFramePr>${xfrm(0, 0, columns * 100, rows.length * 20, "", "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>${tblPr}<a:tblGrid>${'<a:gridCol w="1270000"/>'.repeat(columns)}</a:tblGrid>${rows.map((row) => `<a:tr h="254000">${row}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const ln = (side: string, color: string) => `<a:ln${side} w="12700">${solid(color)}</a:ln${side}>`;

  it("draws each cell's colour, frame and words, one cell over two columns", async () => {
    const framed = `<a:tcPr anchor="ctr">${["L", "R", "T", "B"].map((side) => ln(side, "000000")).join("")}${solid("333333")}</a:tcPr>`;
    const elements = await drawn(table(2, [cell("Head", framed, 'gridSpan="2"') + cell("", "<a:tcPr/>", 'hMerge="1"'), cell("Sunday") + cell("10:30")]));
    expect(elements).toMatchObject([
      { shape: "rect", fill: "#333333", stroke: "#000000", strokeWidth: 2 },
      { kind: "text", valign: "middle", paragraphs: [{ runs: [{ text: "Head" }] }] },
      { kind: "text", paragraphs: [{ runs: [{ text: "Sunday" }] }] },
      { kind: "text", x: 214, y: 47, paragraphs: [{ runs: [{ text: "10:30" }] }] },
    ]);
    expect(elements[0]!.w).toBeGreaterThanOrEqual(398);
  });

  it("knows PowerPoint's usual table style, which files name without writing it", async () => {
    const usual = '<a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr>';
    const elements = await drawn(table(1, [cell("Head"), cell("One"), cell("Two")], usual));
    const fills = elements.flatMap((one) => (one.kind === "shape" && one.fill ? [one.fill] : []));
    // The accent for its first row, then two paler bands of it.
    expect(fills[0]).toBe("#ff0000");
    expect(new Set(fills).size).toBe(3);
    expect(elements.find((one) => one.kind === "text")).toMatchObject({ color: "#ffffff", paragraphs: [{ runs: [{ bold: true }] }] });
    // In the theme's font for words, not the one the presentation's usual text has.
    const arial = '<p:defaultTextStyle><a:lvl1pPr><a:defRPr><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle>';
    const { slides } = await readSample({ slides: [table(1, [cell("Head"), cell("One")], usual)], usual: arial });
    expect(slides[0]!.elements.find((one) => one.kind === "text")).toMatchObject({ font: "Lato" });
  });

  it("draws a big table with few elements: its lines and colours joined", async () => {
    const all = `<a:tcPr>${["L", "R", "T", "B"].map((side) => ln(side, "000000")).join("")}${solid("EEEEEE")}</a:tcPr>`;
    const elements = await drawn(table(10, Array.from({ length: 10 }, () => cell("x", all).repeat(10))));
    expect(elements.filter((one) => one.kind === "text")).toHaveLength(100);
    // One box of colour, eleven lines across and eleven down.
    expect(elements.filter((one) => one.kind === "shape")).toHaveLength(23);
  });
});

describe("a PowerPoint's shadows (issue #846)", () => {
  const own = (attrs = 'blurRad="12700" dist="25400" dir="5400000" rotWithShape="0"', color = '<a:srgbClr val="102030"><a:alpha val="50000"/></a:srgbClr>') => `<a:effectLst><a:outerShdw ${attrs}>${color}</a:outerShdw></a:effectLst>`;
  const shadow = { color: "#102030", alpha: 0.5, blur: 2, x: 0, y: 4 };
  const box = (effects: string, { fill = RED, words = "", style = "", more = "" } = {}) => sp({ box: xfrm(0, 0, 100, 100, more) + preset("rect") + fill + effects, words, style });
  const shadows = async (shapes: string, theme?: string) => (await drawn(shapes, theme ? { theme } : {})).map((one) => [one.kind, one.shadow]);

  it("falls behind the shape, not the words in it; by the words when nothing is behind them", async () => {
    expect(await shadows(box(own(), { words: line("Words") }))).toEqual([["shape", shadow], ["text", undefined]]);
    expect(await shadows(box(own(), { fill: "", words: line("Words") }))).toEqual([["text", shadow]]);
    expect(await shadows(pic(xfrm(0, 0, 10, 10) + preset("rect") + own()))).toEqual([["picture", shadow]]);
  });

  it("turns with its shape where the PowerPoint says so", async () => {
    expect((await shadows(box(own('dist="25400" dir="5400000"'), { more: 'rot="5400000"' })))[0]![1]).toMatchObject({ x: -4, y: 0 });
    expect((await shadows(box(own(), { more: 'rot="5400000"' })))[0]![1]).toMatchObject({ x: 0, y: 4 });
  });

  it("is its theme's in the shape's colour, unless the shape says otherwise", async () => {
    const theme = SAMPLE_THEME.replace(/<a:effectStyleLst>.*<\/a:effectStyleLst>/, `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle>${own(undefined, '<a:schemeClr val="phClr"/>')}</a:effectStyle></a:effectStyleLst>`);
    const style = (idx: number) => `<p:style><a:lnRef idx="0"/><a:fillRef idx="0"/><a:effectRef idx="${idx}"><a:schemeClr val="accent3"/></a:effectRef></p:style>`;
    expect(await shadows(box("", { style: style(2) }), theme)).toMatchObject([["shape", { color: "#0000ff" }]]);
    expect(await shadows(box("<a:effectLst/>", { style: style(2) }), theme)).toEqual([["shape", undefined]]);
    expect(await shadows(box("", { style: style(1) }), theme)).toEqual([["shape", undefined]]);
  });
});

describe("a PowerPoint's animations, transitions and sections (issue #652)", () => {
  it("reads them slide by slide in the PowerPoint's order, a transition said in two ways by the one we have", async () => {
    const zip = await samplePptx({ slides: ["", ""] });
    const presentation = await zip.file("ppt/presentation.xml")!.async("string");
    const sections = '<p:extLst><p:ext><p14:sectionLst><p14:section name="Welcome &amp; songs"><p14:sldIdLst><p14:sldId id="257"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>';
    zip.file("ppt/presentation.xml", presentation.replace(/(<p:sldId [^>]*>)(<p:sldId [^>]*>)/, "$2$1").replace("</p:presentation>", `${sections}</p:presentation>`));
    const second = await zip.file("ppt/slides/slide2.xml")!.async("string");
    zip.file("ppt/slides/slide2.xml", second.replace("</p:sld>", '<mc:AlternateContent><mc:Choice Requires="p14"><p:transition p14:dur="2000"><p14:vortex/></p:transition></mc:Choice><mc:Fallback><p:transition><p:push/></p:transition></mc:Fallback></mc:AlternateContent></p:sld>'));
    const { deck } = await readSample(zip);
    expect(deck.names).toEqual(["ppt/slides/slide2.xml", "ppt/slides/slide1.xml"]);
    expect(deck.sections).toEqual(["Welcome & songs", null]);
    expect(motionOf((await deck.slide(0))!.part.root).transition).toMatchObject({ effect: "push" });
    expect(motionOf((await deck.slide(1))!.part.root).transition).toBeNull();
  });

  it("says which elements each of the slide's own shapes became, and names them for a Morph", async () => {
    const box = xfrm(0, 0, 100, 40);
    const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Group"/></p:nvGrpSpPr><p:grpSpPr/>${sp({ id: 8, name: "Dot", box: box + preset("rect") + RED })}</p:grpSp>`;
    const { slides, shapes } = await readSample({ layout: sp({ id: 4, box, words: line("Layout") }), slides: [sp({ id: 4, name: "Box", box: box + preset("rect") + RED, words: line("Hello") }) + group] });
    const { elements } = slides[0]!;
    // A filled box and its words; a group, and the shape in it. The layout's shapes aren't the slide's.
    expect(shapes.get("4")).toEqual(elements.slice(1, 3).map((element) => element.id));
    expect(shapes.get("7")).toEqual([elements[3]!.id]);
    expect(shapes.get("8")).toEqual([elements[3]!.id]);
    expect(elements.map((one) => one.morph)).toEqual([undefined, "Box", undefined, "Dot"]);
  });
});

describe("a PowerPoint that makes no sense", () => {
  it("loses only what can't be read", async () => {
    const odd = [
      sp({ box: '<a:xfrm rot="x"><a:off x="NaN" y="1e999"/><a:ext cx="-5" cy="99999999999999999"/></a:xfrm>' + preset("nothing") + RED, words: line("Still here") }),
      sp({ box: xfrm(0, 0, 100, 100) + '<a:custGeom><a:gdLst><a:gd name="a" fmla="*/ b a 0"/><a:gd name="b" fmla="+- a"/></a:gdLst><a:pathLst><a:path w="0" h="0"><a:lnTo><a:pt x="a" y="b"/></a:lnTo><a:arcTo/><a:close/></a:path></a:pathLst></a:custGeom>' + RED }),
      `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>${"<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>".repeat(3000)}${"</p:grpSp>".repeat(3000)}</p:grpSp>`,
      "<p:graphicFrame/><p:pic/><p:sp/><p:cxnSp/>",
      "<p:sp><p:spPr><a:xfrm",
    ];
    for (const shapes of odd) {
      const { slides } = await readSample({ slides: [shapes] });
      expect(DeckSlideSchema.safeParse(slides[0]).error?.issues).toBeUndefined();
    }
  });
});
