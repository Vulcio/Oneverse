import JSZip from "jszip";
import sharp from "sharp";
import { chartXml } from "./odp-chart.js";
import { everyShape, hasField, OdpDrawer, type OdpDeck } from "./odp-drawer.js";
import { fontsXml } from "./odp-fonts.js";
import { plainFill } from "./odp-look.js";
import { timingXml, transitionXml } from "./odp-motion.js";
import { readPicture, type OdpPicture, type OdpPictureChange } from "./odp-pictures.js";
import { OdpStyles, together, type OdpProps } from "./odp-styles.js";
import { OdpTemplates } from "./odp-table.js";
import { dark, readWords } from "./odp-text.js";
import { allOf, childOf, colorOf, elementsOf, lengthOf, readOdf, wordsIn, type OdpNode } from "./odp-xml.js";
import { PptUnreadable } from "./ppt-container.js";
import { escapeXml } from "./ppt-xml.js";
import { PPTX_UNPACKED_LIMITS, PptxTooBig } from "./pptx-package.js";
import { NAMESPACES, notesXml, Part, themeXml, tree, writeContents } from "./pptx-writer.js";

const MOST_SLIDES = 2000;
const MOST_PICTURES = 5000;

/** A master page: its shapes, and its background, which its slides show. */
interface Master {
  node: OdpNode;
  name: string;
  /** What its background says. */
  behind: OdpProps;
  layout: string;
}

/**
 * An OpenDocument presentation (.odp, as OpenOffice and LibreOffice save them)
 * written as a .pptx's package (issue #837), so the rest of the import reads
 * it as it reads any PowerPoint. Its looks are worked out here and said on
 * each shape and run; its master pages become slide layouts, for new slides
 * to be made from.
 *
 * Read from the format OASIS publishes (OpenDocument 1.3), with what
 * LibreOffice adds to it.
 */
export async function pptxFromOdp(zip: JSZip): Promise<JSZip> {
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  if (/<(?:\w+:)?encryption-data\b/.test((await read("META-INF/manifest.xml")) ?? "")) throw new PptUnreadable("This presentation is protected by a password: save it without one, then import it again");
  const [content, styles] = [await read("content.xml"), await read("styles.xml")];
  const presentation = content && childOf(childOf(readOdf(content), "office:body"), "office:presentation");
  if (!content || !presentation) throw new PptUnreadable("This isn't an OpenDocument presentation, or it's damaged");
  const writer = new OdpWriter(zip, readOdf(content), styles ? readOdf(styles) : undefined, presentation);
  await writer.ready();
  return writer.write();
}

class OdpWriter implements OdpDeck {
  readonly styles: OdpStyles;
  readonly templates: OdpTemplates;
  readonly size: { width: number; height: number };
  readonly hidden: Set<string>;
  private readonly zip = new JSZip();
  private readonly masters = new Map<string, Master>();
  private readonly pictures = new Map<string, OdpPicture | null>();
  private readonly charts = new Map<string, string>();
  /** Pictures kept in the package, by what they're made of; and those changed first, made once all is written. */
  private readonly media = new Map<string, string>();
  private readonly changed: { name: string; data: Buffer; changes: OdpPictureChange[] }[] = [];
  private readonly overrides: string[] = [];
  private left: number = PPTX_UNPACKED_LIMITS.bytes;
  private xmlLeft: number = PPTX_UNPACKED_LIMITS.xml;

  constructor(
    private readonly from: JSZip,
    private readonly content: OdpNode,
    private readonly styled: OdpNode | undefined,
    private readonly presentation: OdpNode,
  ) {
    this.styles = new OdpStyles(content, styled);
    this.templates = new OdpTemplates(styled);
    const kept = childOf(styled, "office:master-styles");
    this.hidden = new Set(allOf(childOf(kept, "draw:layer-set"), "draw:layer").filter((one) => /^(none|printer)$/.test(one.attrs["draw:display"] ?? "")).map((one) => one.attrs["draw:name"] ?? ""));
    for (const node of elementsOf(kept)) {
      if (node.name !== "style:master-page") continue;
      const name = node.attrs["style:name"] ?? "";
      this.masters.set(name, { node, name: node.attrs["style:display-name"] ?? name, behind: this.behind(node), layout: `slideLayout${this.masters.size + 1}.xml` });
    }
    const first = this.masterOf(this.slides()[0])?.node;
    const page = together(this.styles.chain("page-layout", first?.attrs["style:page-layout-name"], "styles"), "layout");
    this.size = { width: Math.round(lengthOf(page["fo:page-width"]) ?? 10080000), height: Math.round(lengthOf(page["fo:page-height"]) ?? 7560000) };
    if (!(this.size.width > 0 && this.size.height > 0 && this.size.width < 1e8 && this.size.height < 1e8)) throw new PptUnreadable("This presentation has no slide size");
  }

  private slides(): OdpNode[] {
    return elementsOf(this.presentation).filter((one) => one.name === "draw:page").slice(0, MOST_SLIDES);
  }

  private masterOf(slide: OdpNode | undefined): Master | undefined {
    return this.masters.get(slide?.attrs["draw:master-page-name"] ?? "") ?? [...this.masters.values()][0];
  }

  /** Whether a page's style says what fills it: one may name a kind, and no picture of it. */
  private fills(page: OdpProps): boolean {
    return !!{ solid: "yes", gradient: page["draw:fill-gradient-name"], bitmap: page["draw:fill-image-name"], hatch: page["draw:fill-hatch-name"] }[page["draw:fill"] ?? ""];
  }

  /** A master's background: its page's style, or in older files (whose page says none, or names nothing) the one named after it. */
  private behind(node: OdpNode): OdpProps {
    const page = together(this.styles.chain("drawing-page", node.attrs["draw:style-name"], "styles"), "page");
    if (this.fills(page)) return page;
    const older = together(this.styles.chain("presentation", `${node.attrs["style:name"]}-background`, "styles"), "graphic");
    return older["draw:fill"] ? older : page;
  }

  /** Reads what takes time before any of it is written: the pictures, and the charts. */
  async ready() {
    const roots = [this.content, this.styled];
    const wanted = new Set(roots.flatMap((root) => ["draw:image", "draw:fill-image"].flatMap((name) => allOf(root, name).map((one) => one.attrs["xlink:href"] ?? ""))));
    const list = [...wanted].filter((href) => href && !/^\w+:/.test(href)).slice(0, MOST_PICTURES);
    let next = 0;
    let room: number = PPTX_UNPACKED_LIMITS.bytes;
    const take = async () => {
      for (let href = list[next++]; href !== undefined; href = list[next++]) {
        const picture = await readPicture(this.from, href);
        room -= picture?.data.length ?? 0;
        if (room < 0) throw new PptxTooBig("This presentation is too big once unpacked: make its pictures smaller, or import it in parts");
        this.pictures.set(href, picture);
      }
    };
    await Promise.all([take(), take(), take(), take()]);
    for (const href of new Set(roots.flatMap((root) => allOf(root, "draw:object").map((one) => one.attrs["xlink:href"] ?? "")))) {
      const folder = href.replace(/^\.\//, "").replace(/\/$/, "");
      const text = folder && (await this.from.file(`${folder}/content.xml`)?.async("string"));
      if (!text || !/<(?:\w+:)?chart\b/.test(text)) continue;
      const own = await this.from.file(`${folder}/styles.xml`)?.async("string");
      const content = readOdf(text);
      const xml = chartXml(content, new OdpStyles(content, own ? readOdf(own) : undefined));
      // The picture kept with a chart of a kind that isn't drawn says more than nothing.
      const pictured = [...this.pictures].some(([name, picture]) => picture && name.replace(/^\.\//, "") === `ObjectReplacements/${folder}`);
      if (xml && (!pictured || /<c:(bar|line|pie|doughnut)Chart>/.test(xml))) this.charts.set(href, xml);
    }
  }

  async write(): Promise<JSZip> {
    const presentation = new Part("ppt/presentation.xml");
    const slides = this.slides();
    if (!slides.length) throw new PptUnreadable("This presentation has no slides");
    const ids = slides.map((slide, index) => {
      this.slide(slide, index + 1, slides.length);
      return `<p:sldId id="${256 + index}" r:id="${presentation.rel("slide", `slides/slide${index + 1}.xml`)}"/>`;
    });
    if (!this.masters.size) this.masters.set("", { node: { name: "style:master-page", attrs: {}, children: [] }, name: "Default", behind: {}, layout: "slideLayout1.xml" });
    const layouts = [...this.masters.values()].map((master) => this.layout(master));
    this.master(layouts);
    const { width, height } = this.size;
    const master = `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${presentation.rel("slideMaster", "slideMasters/slideMaster1.xml")}"/></p:sldMasterIdLst>`;
    const fonts = await fontsXml(this.from, [this.content, this.styled], this.zip, presentation);
    this.part(presentation, "presentationml.presentation.main", `<p:presentation ${NAMESPACES}>${master}<p:sldIdLst>${ids.join("")}</p:sldIdLst><p:sldSz cx="${width}" cy="${height}"/><p:notesSz cx="6858000" cy="9144000"/>${fonts}</p:presentation>`);
    for (const { name, data, changes } of this.changed) {
      let made = data;
      // One that can't be changed is shown as it is.
      for (const { make } of changes) made = await make(made).catch(() => made);
      this.keep(name, made);
    }
    writeContents(this.zip, this.overrides);
    return this.zip;
  }

  /** Written, unless the whole grows over what a PowerPoint may be. */
  private part(part: Part, kind: string, xml: string) {
    this.xmlLeft -= xml.length;
    if (this.xmlLeft < 0) throw new PptxTooBig("This presentation is too big to be read: import it in parts");
    part.write(this.zip, xml);
    this.overrides.push(`<Override PartName="/${part.name}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`);
  }

  private keep(name: string, data: Buffer) {
    this.left -= data.length;
    if (this.left < 0) throw new PptxTooBig("This presentation is too big once unpacked: make its pictures and videos smaller, or import it in parts");
    this.zip.file(`ppt/media/${name}`, data);
  }

  // Slides -------------------------------------------------------------------

  private slide(slide: OdpNode, number: number, count: number) {
    const master = this.masterOf(slide);
    const page = together([...this.styles.usual("drawing-page"), ...this.styles.chain("drawing-page", slide.attrs["draw:style-name"], "content")], "page");
    const own = this.fills(page) ? page : null;
    const shows = (what: string, usual: boolean) => (page[`presentation:${what}`] ?? String(usual)) === "true";
    const plain = !shows("background-visible", true);
    const behind = own ?? (plain ? {} : (master?.behind ?? {}));
    const part = new Part(`ppt/slides/slide${number}.xml`);
    if (master) part.rel("slideLayout", `../slideLayouts/${master.layout}`);
    const drawer = new OdpDrawer(this, part, "content", plainFill(behind, this.styles) ?? "ffffff", this.fields(slide, number, count));

    // The date, footer and number it shows are its master's.
    const follows = shows("background-objects-visible", true);
    const displays: Record<string, boolean> = { "date-time": shows("display-date-time", true), footer: shows("display-footer", true), "page-number": shows("display-page-number", false) };
    const marked = follows ? shapesOf(master?.node).filter((shape) => (shape.attrs["presentation:class"] ? displays[shape.attrs["presentation:class"]] : isMarked(shape))) : [];
    const drawn = `${drawer.from("styles").shapes(marked)}${drawer.shapes(shapesOf(slide))}`;
    const background = own ? drawer.background(own) : plain ? '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="ffffff"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' : "";
    const motion = transitionXml(page, slide);
    if (this.notes(slide, number)) part.rel("notesSlide", `../notesSlides/notesSlide${number}.xml`);
    this.part(
      part,
      "presentationml.slide",
      `<p:sld ${NAMESPACES}${follows ? "" : ' showMasterSp="0"'}${motion.hidden ? ' show="0"' : ""}><p:cSld>${background}${tree(drawn)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${motion.xml}${timingXml(slide, drawer.targets)}</p:sld>`,
    );
  }

  /** What a slide's fields say: its number, its footer. */
  private fields(slide: OdpNode, number: number, count: number): (name: string) => string {
    const said = (kind: string, used: string) => {
      const name = slide.attrs[`presentation:use-${used}-name`];
      const one = name && elementsOf(this.presentation).find((node) => node.name === `presentation:${kind}-decl` && node.attrs["presentation:name"] === name);
      // The day's own date isn't kept anywhere: nothing's shown rather than the day it's imported.
      return one && one.attrs["presentation:source"] !== "current-date" ? wordsIn(one).trim() : "";
    };
    return (name) => {
      switch (name) {
        case "text:page-number":
          return String(number);
        case "text:page-count":
          return String(count);
        case "presentation:footer":
          return said("footer", "footer");
        case "presentation:header":
          return said("header", "header");
        default:
          return said("date-time", "date-time");
      }
    };
  }

  /** A slide's notes: the words of its notes page. */
  private notes(slide: OdpNode, number: number): boolean {
    const boxes = elementsOf(childOf(slide, "presentation:notes")).filter((one) => one.attrs["presentation:class"] === "notes" && one.attrs["presentation:placeholder"] !== "true");
    const words = boxes.flatMap((one) => elementsOf(one)).flatMap((box) => readWords(box, this.styles, { scope: "content", under: () => [], behind: "ffffff", field: () => "" })).map((paragraph) => paragraph.runs.map((run) => run.text.replaceAll("\v", "\n")).join(""));
    if (!words.some((one) => one.trim())) return false;
    const part = new Part(`ppt/notesSlides/notesSlide${number}.xml`);
    part.rel("slide", `../slides/slide${number}.xml`);
    this.part(part, "presentationml.notesSlide", notesXml(words));
    return true;
  }

  // Masters ------------------------------------------------------------------

  /** A master page as a layout: its background, its shapes, and its places for a title and words. */
  private layout(master: Master): string {
    const part = new Part(`ppt/slideLayouts/${master.layout}`);
    part.rel("slideMaster", "../slideMasters/slideMaster1.xml");
    const drawer = new OdpDrawer(this, part, "styles", plainFill(master.behind, this.styles) ?? "ffffff", () => "");
    const shapes = shapesOf(master.node);
    const drawn = drawer.shapes(shapes.filter((shape) => !shape.attrs["presentation:class"] && !isMarked(shape)));
    const holders = shapes.map((shape) => {
      const type = ({ title: "title", outline: "body", subtitle: "subTitle" } as const)[shape.attrs["presentation:class"] ?? ""];
      return type ? drawer.holder(shape, type) : "";
    });
    const background = master.behind["draw:fill"] && master.behind["draw:fill"] !== "none" ? drawer.background(master.behind) : '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="ffffff"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
    this.part(part, "presentationml.slideLayout", `<p:sldLayout ${NAMESPACES} showMasterSp="0"><p:cSld name="${escapeXml(master.name.slice(0, 100))}">${background}${tree(drawn + holders.join(""))}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
    return master.layout;
  }

  /** The one master the layouts share: its theme's colours and fonts. */
  private master(layouts: string[]) {
    const part = new Part("ppt/slideMasters/slideMaster1.xml");
    const ids = layouts.map((name, index) => `<p:sldLayoutId id="${2147483649 + index}" r:id="${part.rel("slideLayout", `../slideLayouts/${name}`)}"/>`);
    part.rel("theme", "../theme/theme1.xml");
    this.part(part, "presentationml.slideMaster", `<p:sldMaster ${NAMESPACES}><p:cSld>${tree("")}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${ids.join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
    this.theme();
  }

  private theme() {
    const master = this.masterOf(this.slides()[0]);
    const behind = (master && plainFill(master.behind, this.styles)) ?? "ffffff";
    const drawer = new OdpDrawer(this, new Part("none"), "styles", behind, () => "");
    const name = master?.node.attrs["style:name"] ?? "";
    const [title, words] = [drawer.look(`${name}-title`), drawer.look(`${name}-outline1`)];
    // Newer files name their colours; the others' are those they use the most.
    const named = new Map(allOf(this.styled, "loext:color").flatMap((one): [string, string][] => (one.attrs["loext:name"] && colorOf(one.attrs["loext:color"]) ? [[one.attrs["loext:name"], colorOf(one.attrs["loext:color"])!]] : [])));
    const accents = this.usedColors([behind, words.color]);
    const night = dark(behind);
    const usual = { dark1: night ? behind : words.color, light1: night ? words.color : behind, dark2: night ? behind : title.color, light2: night ? title.color : behind, accent1: accents[0], accent2: accents[1], accent3: accents[2], accent4: accents[3], accent5: accents[4], accent6: accents[5], hyperlink: "0563c1", "followed-hyperlink": "954f72" };
    const tags = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
    const colors = Object.entries(usual).map(([key, color], index): [string, string] => [tags[index]!, named.get(key) ?? color ?? "4472c4"]);
    this.part(new Part("ppt/theme/theme1.xml"), "theme", themeXml(master?.name || "OpenDocument", colors, title.font ?? "Arial", words.font ?? "Arial"));
  }

  /** The colours its shapes and words use the most, but for these, greys last. */
  private usedColors(but: string[]): string[] {
    const counts = new Map<string, number>();
    for (const root of [this.content, this.styled])
      for (const kind of ["style:graphic-properties", "style:text-properties", "style:drawing-page-properties"])
        for (const { attrs } of allOf(root, kind))
          for (const color of [attrs["draw:fill"] === "solid" ? colorOf(attrs["draw:fill-color"]) : undefined, colorOf(attrs["fo:color"])]) if (color && !but.includes(color)) counts.set(color, (counts.get(color) ?? 0) + 1);
    const grey = (color: string) => {
      const parts = (color.match(/../g) ?? []).map((one) => parseInt(one, 16));
      return Math.max(...parts) - Math.min(...parts) < 24;
    };
    return [...counts].sort(([a, x], [b, y]) => Number(grey(a)) - Number(grey(b)) || y - x).map(([color]) => color).slice(0, 6);
  }

  // What a drawer asks for ---------------------------------------------------

  picture(href: string | undefined): OdpPicture | null {
    return (href && this.pictures.get(href)) || null;
  }

  pictureFor(part: Part, href: string, wanted: (OdpPictureChange | null)[]): string | null {
    const picture = this.picture(href);
    if (!picture) return null;
    const changes = wanted.filter((one): one is OdpPictureChange => !!one);
    const key = [href, ...changes.map((one) => one.key)].join(" ");
    let name = this.media.get(key);
    if (!name) {
      name = `image${this.media.size + 1}.${changes.length ? "png" : picture.extension}`;
      this.media.set(key, name);
      if (changes.length) this.changed.push({ name, data: picture.data, changes });
      else this.keep(name, picture.data);
    }
    return part.rel("image", `../media/${name}`);
  }

  /** A drawing (SVG) as a picture's relationship, for what a slide has no look of its own for. */
  drawnFor(part: Part, svg: string): string {
    let name = this.media.get(svg);
    if (!name) {
      name = `image${this.media.size + 1}.png`;
      this.media.set(svg, name);
      this.changed.push({ name, data: Buffer.from(svg), changes: [{ key: "", make: (data) => sharp(data).png().toBuffer() }] });
    }
    return part.rel("image", `../media/${name}`);
  }

  mediaFor(part: Part, href: string): string | null {
    const file = this.from.file(href.replace(/^\.\//, ""));
    const extension = /\.(\w{2,4})$/.exec(href)?.[1]?.toLowerCase();
    if (!file || !extension) return null;
    let name = this.media.get(href);
    if (!name) {
      name = `media${this.media.size + 1}.${extension}`;
      this.media.set(href, name);
      this.zip.file(`ppt/media/${name}`, file.async("nodebuffer"));
    }
    return part.rel("video", `../media/${name}`);
  }

  chartFor(part: Part, href: string): string | null {
    const xml = this.charts.get(href);
    if (!xml) return null;
    const name = `ppt/charts/chart${[...this.charts.keys()].indexOf(href) + 1}.xml`;
    if (!this.zip.file(name)) this.part(new Part(name), "drawingml.chart", xml);
    return part.rel("chart", `../charts/${name.split("/").pop()}`);
  }
}

/** The shapes of a slide or a master: not its notes, animations or forms. */
const shapesOf = (page: OdpNode | undefined) => elementsOf(page).filter((one) => /^(draw|dr3d):/.test(one.name) && one.name !== "draw:page-thumbnail");
/** A master's own shape with words that change with the slide: drawn on each. */
const isMarked = (shape: OdpNode) => everyShape([shape]).some((one) => one.name !== "draw:g" && hasField(one));
