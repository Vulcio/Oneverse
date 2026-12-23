import JSZip from "jszip";
import { parse } from "pptxtojson/dist/index.js";
import sharp from "sharp";
import { describe, expect, it } from "vite-plus/test";
import { pptxFromOdp } from "./odp-package.js";
import { PptUnreadable } from "./ppt-container.js";
import { motionOf } from "./pptx-motion.js";
import { preparePptx } from "./pptx-prepare.js";
import { slideFromPptx } from "./read-pptx.js";

const NAMESPACES = Object.entries({ office: "office", style: "style", text: "text", table: "table", draw: "drawing", presentation: "presentation", smil: "smil-compatible", fo: "xsl-fo-compatible", svg: "svg-compatible", anim: "animation", chart: "chart" })
  .map(([prefix, name]) => `xmlns:${prefix}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .join(" ");

/** What a presentation is made of here: its slides, the styles they use, and its master's. */
interface Parts {
  slides: string;
  automatic?: string;
  /** The document's own styles, and its master page's background. */
  named?: string;
  page?: string;
  master?: string;
  files?: Record<string, string | Buffer>;
}

/** A presentation as LibreOffice saves one: 28 by 15.75 cm, so a point is a point on a canvas 794 wide. */
async function odp({ slides, automatic = "", named = "", page = 'draw:fill="none"', master = "", files = {} }: Parts): Promise<JSZip> {
  const zip = new JSZip();
  zip.file(
    "styles.xml",
    `<office:document-styles ${NAMESPACES}><office:styles>${named}</office:styles><office:automatic-styles><style:page-layout style:name="PM"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout><style:style style:name="Mdp" style:family="drawing-page"><style:drawing-page-properties ${page}/></style:style></office:automatic-styles><office:master-styles><style:master-page style:name="Plain" style:page-layout-name="PM" draw:style-name="Mdp">${master}</style:master-page></office:master-styles></office:document-styles>`,
  );
  zip.file("content.xml", `<office:document-content ${NAMESPACES} xmlns:xlink="http://www.w3.org/1999/xlink"><office:automatic-styles>${automatic}</office:automatic-styles><office:body><office:presentation>${slides}</office:presentation></office:body></office:document-content>`);
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  // As it's read: from its bytes.
  return JSZip.loadAsync(await zip.generateAsync({ type: "nodebuffer" }));
}

const slide = (inside: string, style = "") => `<draw:page draw:name="One" draw:style-name="${style}" draw:master-page-name="Plain">${inside}</draw:page>`;
const graphic = (name: string, look: string, words = "") => `<style:style style:name="${name}" style:family="graphic"><style:graphic-properties ${look}/><style:text-properties ${words}/></style:style>`;
const at = (x: number, y: number, w: number, h: number) => `svg:x="${x}cm" svg:y="${y}cm" svg:width="${w}cm" svg:height="${h}cm"`;

const read = async (parts: Parts) => {
  const zip = await pptxFromOdp(await odp(parts));
  await preparePptx(zip);
  const { slides } = await parse(await zip.generateAsync({ type: "arraybuffer" }), { imageMode: "base64", videoMode: "none", audioMode: "none" });
  return { zip, slides: slides.map((one) => slideFromPptx(one, { scale: 1, x: 0, y: 0 }, (url) => url.slice(0, 20), { name: "Notices", page: 1 })) };
};
/** The points in this many centimetres, as places are rounded to. */
const cm = (value: number) => expect.closeTo((value * 72) / 2.54, 0);

const LIST = `<text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="●"><style:list-level-properties text:min-label-width="0.9cm"/></text:list-level-style-bullet><text:list-level-style-number text:level="2" style:num-format="1" style:num-suffix="." text:start-value="3"><style:list-level-properties text:space-before="1.6cm" text:min-label-width="0.8cm"/></text:list-level-style-number></text:list-style>`;

describe("an OpenDocument presentation (.odp, issue #837)", () => {
  it("comes in with its words, looking as its master's styles say", async () => {
    const { slides } = await read({
      page: 'draw:fill="solid" draw:fill-color="#1f3a5f"',
      named: `<style:style style:name="Plain-title" style:family="presentation"><style:graphic-properties draw:fill="none" draw:stroke="none"/><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:color="#ffcc00" fo:font-size="44pt" fo:font-family="Lato"/></style:style>`,
      automatic: `${LIST}${graphic("gr1", 'draw:fill="none" draw:stroke="none"', 'fo:font-size="20pt"')}<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold" fo:color="#ff0000" fo:font-size="50%"/></style:style>`,
      slides: slide(
        `<draw:frame presentation:style-name="Plain-title" ${at(1, 1, 20, 3)} presentation:class="title"><draw:text-box><text:p>Welcome<text:s text:c="2"/><text:span text:style-name="T1">home</text:span></text:p></draw:text-box></draw:frame>
        <draw:frame draw:style-name="gr1" ${at(1, 5, 20, 8)}><draw:text-box><text:list text:style-name="L1"><text:list-item><text:p>First point</text:p><text:list><text:list-item><text:p>Under it</text:p></text:list-item></text:list></text:list-item></text:list></draw:text-box></draw:frame>
        <draw:frame presentation:class="outline" presentation:placeholder="true" ${at(1, 5, 20, 8)}><draw:text-box/></draw:frame>
        <presentation:notes><draw:frame presentation:class="notes" ${at(1, 1, 5, 5)}><draw:text-box><text:p>Greet the visitors</text:p></draw:text-box></draw:frame></presentation:notes>`,
      ),
    });
    const [one] = slides;
    expect(one).toMatchObject({ background: { color: "#1f3a5f" }, notes: "Greet the visitors" });
    // A place for words left empty isn't shown.
    expect(one!.elements).toHaveLength(2);
    const [title, list] = one!.elements.filter((element) => element.kind === "text");
    expect(title).toMatchObject({ x: cm(1), y: cm(1), w: cm(20), size: 44, color: "#ffcc00" });
    expect(title!.paragraphs[0]).toMatchObject({ align: "center", runs: [{ text: "Welcome  ", font: "Lato" }, { text: "home", bold: true, color: "#ff0000", size: 22 }] });
    // Words of no colour take the one that shows on the background.
    expect(list!.color).toBe("#ffffff");
    expect(list!.paragraphs.map(({ list: kind, level, start, runs }) => [kind, level ?? 0, start, runs[0]!.text])).toEqual([
      ["bullet", 0, undefined, "First point"],
      ["number", 1, 3, "Under it"],
    ]);
  });

  it("…its shapes where they are: turned, in groups, drawn by their own formulas, faded from a colour to another", async () => {
    const { slides } = await read({
      automatic: `${graphic("red", 'draw:fill="solid" draw:fill-color="#ff0000" draw:stroke="none"')}${graphic("line", 'draw:stroke="solid" svg:stroke-color="#00aa00" svg:stroke-width="0.1cm" draw:marker-end="Arrow"')}${graphic("fade", 'draw:fill="gradient" draw:fill-gradient-name="G" draw:stroke="none"')}`,
      named: '<draw:gradient draw:name="G" draw:style="linear" draw:start-color="#ff0000" draw:end-color="#0000ff" draw:angle="0deg" draw:border="0%"/><draw:marker draw:name="Arrow" svg:viewBox="0 0 20 30" svg:d="M10 0l-10 30h20z"/>',
      slides: slide(
        `<draw:rect draw:style-name="red" svg:width="4cm" svg:height="2cm" draw:transform="rotate (-1.5707963267949) translate (10cm 3cm)"/>
        <draw:g><draw:ellipse draw:style-name="red" ${at(12, 1, 2, 2)}/><draw:line draw:style-name="line" svg:x1="20cm" svg:y1="5cm" svg:x2="15cm" svg:y2="5cm"/></draw:g>
        <draw:custom-shape draw:style-name="fade" ${at(1, 8, 6, 3)}><draw:enhanced-geometry svg:viewBox="0 0 100 100" draw:type="non-primitive" draw:modifiers="25" draw:enhanced-path="M ?f0 0 L 100 0 100 100 0 100 Z N"><draw:equation draw:name="f0" draw:formula="$0 *2"/></draw:enhanced-geometry></draw:custom-shape>`,
      ),
    });
    const [rect, round, line, custom] = slides[0]!.elements;
    // Turned a quarter about its corner: it hangs down from there, 2 cm to the left.
    expect(rect).toMatchObject({ kind: "shape", fill: "#ff0000", rotate: 90, w: cm(4), h: cm(2), x: cm(7), y: cm(4) });
    expect(round).toMatchObject({ shape: "ellipse", x: cm(12), y: cm(1) });
    expect(line).toMatchObject({ kind: "shape", shape: "line", stroke: "#00aa00", w: cm(5) });
    expect(custom).toMatchObject({ kind: "shape", shape: "path", gradient: { stops: [expect.objectContaining({ color: "#ff0000" }), expect.objectContaining({ color: "#0000ff" })] } });
    expect((custom as { path: string }).path).toMatch(/^M/);
  });

  it("…its pictures, cut as they were, one that can't be read counted", async () => {
    const picture = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#ff0000" } }).withMetadata({ density: 96 }).png().toBuffer();
    // Half its width (200 pixels at 96 an inch) cut from the left.
    const cut = `${((100 / 96) * 2.54).toFixed(3)}cm`;
    const { zip, slides } = await read({
      automatic: graphic("pic", `draw:stroke="none" draw:fill="none" fo:clip="rect(0cm, 0cm, 0cm, ${cut})"`),
      files: { "Pictures/red.png": picture },
      slides: slide(`<draw:frame draw:style-name="pic" ${at(1, 1, 5, 5)}><draw:image xlink:href="Pictures/red.png"/></draw:frame><draw:frame draw:style-name="pic" ${at(8, 1, 5, 5)}><draw:image xlink:href="Pictures/gone.png"/></draw:frame>`),
    });
    expect(slides[0]!.elements.filter((element) => element.kind === "picture")).toHaveLength(1);
    expect(slides[0]!.elements[0]).toMatchObject({ kind: "picture", x: cm(1), w: cm(5) });
    const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(Number(/<a:srcRect l="(\d+)" t="0" r="0" b="0"\/>/.exec(xml)?.[1])).toBeCloseTo(50000, -2);
    expect(xml.match(/r:embed="none"/g)).toHaveLength(1);
  });

  it("…a table's cells, and a chart's figures", async () => {
    const cell = (words: string, more = "") => `<table:table-cell ${more}><text:p>${words}</text:p></table:table-cell>`;
    const figure = (value: string | number, type = "float") => `<table:table-cell office:value-type="${type}" office:value="${value}"><text:p>${value}</text:p></table:table-cell>`;
    const chart = `<office:document-content ${NAMESPACES}><office:body><office:chart><chart:chart chart:class="chart:bar"><chart:plot-area><chart:axis chart:dimension="x"><chart:categories table:cell-range-address="local-table.$A$2:.$A$3"/></chart:axis><chart:series chart:values-cell-range-address="local-table.$B$2:.$B$3" chart:label-cell-address="local-table.$B$1"/></chart:plot-area><table:table table:name="local-table"><table:table-header-rows><table:table-row>${figure("", "string")}${figure("People", "string")}</table:table-row></table:table-header-rows><table:table-rows><table:table-row>${figure("Morning", "string")}${figure(120)}</table:table-row><table:table-row>${figure("Evening", "string")}${figure(45)}</table:table-row></table:table-rows></table:table></chart:chart></office:chart></office:body></office:document-content>`;
    const { zip, slides } = await read({
      automatic: '<style:style style:name="co" style:family="table-column"><style:table-column-properties style:column-width="4cm"/></style:style><style:style style:name="ce" style:family="table-cell"><style:graphic-properties draw:fill="solid" draw:fill-color="#336699"/></style:style>',
      files: { "Object 1/content.xml": chart },
      slides: slide(
        `<draw:frame ${at(1, 1, 8, 3)}><table:table><table:table-column table:style-name="co" table:number-columns-repeated="2"/><table:table-row>${cell("Service", 'table:number-columns-spanned="2" table:style-name="ce"')}<table:covered-table-cell/></table:table-row><table:table-row>${cell("Sunday")}${cell("10:30")}</table:table-row></table:table></draw:frame>
        <draw:frame ${at(12, 1, 10, 8)}><draw:object xlink:href="./Object 1"/></draw:frame>`,
      ),
    });
    const words = slides[0]!.elements.flatMap((element) => (element.kind === "text" ? [[element.paragraphs[0]!.runs[0]!.text, element.x]] : []));
    expect(words).toEqual(expect.arrayContaining([["Service", expect.any(Number)], ["Sunday", expect.any(Number)], ["10:30", expect.any(Number)]]));
    const figures = await zip.file("ppt/charts/chart1.xml")!.async("string");
    expect(figures).toContain("<c:barChart>");
    for (const said of ["People", "Morning", "Evening", "120", "45"]) expect(figures).toContain(`<c:v>${said}</c:v>`);
  });

  it("…how its slides come in, one the show leaves out, and what comes on a click", async () => {
    const { zip } = await read({
      automatic: '<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties smil:type="pushWipe" smil:subtype="fromLeft" presentation:transition-type="automatic" presentation:duration="PT5S"/></style:style><style:style style:name="dp2" style:family="drawing-page"><style:drawing-page-properties presentation:visibility="hidden"/></style:style>',
      slides: `${slide(
        `<draw:rect xml:id="id1" ${at(1, 1, 4, 4)}/><anim:par presentation:node-type="timing-root"><anim:seq presentation:node-type="main-sequence"><anim:par smil:begin="next"><anim:par smil:begin="0s"><anim:par smil:begin="0s" presentation:node-type="on-click" presentation:preset-class="entrance" presentation:preset-id="ooo-entrance-fade-in"><anim:set smil:dur="0.001s" smil:targetElement="id1" smil:attributeName="visibility" smil:to="visible"/><anim:transitionFilter smil:dur="0.5s" smil:targetElement="id1" smil:type="fade" smil:subtype="crossfade"/></anim:par></anim:par></anim:par></anim:seq></anim:par>`,
        "dp1",
      )}${slide("", "dp2")}`,
    });
    const [first, second] = await Promise.all([1, 2].map((number) => zip.file(`ppt/slides/slide${number}.xml`)!.async("string")));
    const motion = motionOf(first!);
    expect(motion.transition).toMatchObject({ effect: "push" });
    expect(motion.effects).toHaveLength(1);
    expect(first).toContain('advTm="5000"');
    expect(first).not.toContain('show="0"');
    expect(second).toContain('show="0"');
  });

  it("finds an older file's background in the style named after its master, and shows the master's own shapes", async () => {
    const { slides, zip } = await read({
      named: `<style:style style:name="Plain-background" style:family="presentation"><style:graphic-properties draw:fill="solid" draw:fill-color="#224466"/></style:style>${graphic("band", 'draw:fill="solid" draw:fill-color="#ffcc00" draw:stroke="none"')}`,
      master: `<draw:rect draw:style-name="band" ${at(0, 14, 28, 1.75)}/>`,
      slides: slide(""),
    });
    expect(slides[0]!.background.color).toBe("#224466");
    expect(slides[0]!.elements).toEqual([expect.objectContaining({ kind: "shape", fill: "#ffcc00", y: cm(14) })]);
    expect(await zip.file("ppt/slideLayouts/slideLayout1.xml")!.async("string")).toContain('<p:cSld name="Plain">');
  });

  it("says why one can't be read", async () => {
    const locked = await odp({ slides: slide(""), files: { "META-INF/manifest.xml": '<manifest:manifest><manifest:file-entry><manifest:encryption-data manifest:checksum="x"/></manifest:file-entry></manifest:manifest>' } });
    await expect(pptxFromOdp(locked)).rejects.toThrow("protected by a password");
    await expect(pptxFromOdp(new JSZip())).rejects.toThrow("isn't an OpenDocument presentation");
    await expect(pptxFromOdp(await odp({ slides: "" }))).rejects.toThrow("no slides");
  });

  it("never does more than refuse one that makes no sense", async () => {
    const odd = [
      slide('<draw:rect svg:width="NaNcm" svg:height="1e999cm" draw:transform="rotate (x) translate (1e400cm)"/>'),
      slide(`<draw:custom-shape ${at(1, 1, 1, 1)}><draw:enhanced-geometry svg:viewBox="0 0 0 0" draw:enhanced-path="M ?f0 ?f9 X Y U 1 V Z"><draw:equation draw:name="f0" draw:formula="?f0 +(1/0"/></draw:enhanced-geometry></draw:custom-shape>`),
      slide(`<draw:frame ${at(1, 1, 1, 1)}><table:table><table:table-column table:number-columns-repeated="999999999"/><table:table-row table:number-rows-repeated="999999999"/></table:table></draw:frame>`),
      slide(`<draw:frame ${at(1, 1, 1, 1)}><draw:text-box><text:p>a<text:s text:c="999999999"/>b &unknown; &#x110000;</text:p></draw:text-box></draw:frame>`),
      `${"<draw:g>".repeat(5000)}${"</draw:g>".repeat(5000)}`,
      slide("<draw:g>".repeat(3000) + "</draw:g>".repeat(3000)),
    ];
    for (const slides of odd) await pptxFromOdp(await odp({ slides })).catch((error: unknown) => expect(error).toBeInstanceOf(PptUnreadable));
  });
});
