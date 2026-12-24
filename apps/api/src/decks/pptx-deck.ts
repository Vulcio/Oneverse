import type JSZip from "jszip";
import { allOf, childOf, elementsOf, type XmlNode } from "./office-xml.js";
import { EMU_PER_POINT, pptxColor, type PaintContext, type PptxStyles } from "./pptx-paint.js";
import { PptxParts, relOf, type PptxPart } from "./pptx-parts.js";
import { plainWords, type PptxFaces, type PptxFonts } from "./pptx-text.js";

/** A slide with all it's drawn from: its own part, the layout and master under it, their theme's colours, fonts and styles, and the charts and diagrams it shows. */
export interface PptxSlide {
  part: PptxPart;
  layout: PptxPart | null;
  master: PptxPart | null;
  colors: Readonly<Record<string, string>>;
  fonts: PptxFonts;
  styles: PptxStyles;
  /** The presentation's looks for any text (`p:defaultTextStyle`), and its tables' styles. */
  usual: XmlNode | undefined;
  tables: XmlNode | undefined;
  /** Parts named by what's on it: charts by their name, diagrams' drawings by the name of their data. */
  charts: Map<string, PptxPart>;
  diagrams: Map<string, PptxPart>;
  /** The pictures of older Office's objects, kept in a drawing beside the slide: files of the package, by the shape they name. */
  objects: Map<string, string>;
  number: number;
  notes: string;
}

/** The theme's colours (dark, light, accents) and fonts (headings, body), as PowerPoint names them. */
export interface PptxTheme {
  colors: { name: string; color: string }[];
  fonts: { heading?: string; body?: string };
}

const SCHEME: [string, string][] = [
  ["dk1", "Dark 1"],
  ["lt1", "Light 1"],
  ["dk2", "Dark 2"],
  ["lt2", "Light 2"],
  ["accent1", "Accent 1"],
  ["accent2", "Accent 2"],
  ["accent3", "Accent 3"],
  ["accent4", "Accent 4"],
  ["accent5", "Accent 5"],
  ["accent6", "Accent 6"],
];
const USUAL_MAP: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
/** Office's own colours, for a presentation without a theme. */
const USUAL_COLORS: Record<string, string> = { dk1: "000000", lt1: "ffffff", dk2: "44546a", lt2: "e7e6e6", accent1: "4472c4", accent2: "ed7d31", accent3: "a5a5a5", accent4: "ffc000", accent5: "5b9bd5", accent6: "70ad47", hlink: "0563c1", folHlink: "954f72" };

const PRESENTATION = "ppt/presentation.xml";

/** A PowerPoint opened: its slides in their order, each read whole when it's asked for. */
export class PptxDeck {
  private constructor(
    private readonly parts: PptxParts,
    private readonly presentation: PptxPart,
    /** Its slides' parts, by name. */
    readonly names: string[],
    /** The section each is in (issue #719): its name, or null. */
    readonly sections: (string | null)[],
    /** In points. */
    readonly size: { width: number; height: number },
  ) {}

  static async open(zip: JSZip): Promise<PptxDeck | null> {
    const parts = new PptxParts(zip);
    // Where the package says it is; nearly always the usual place.
    const presentation = (await parts.part(PRESENTATION)) ?? (await parts.related(await parts.part("_rels/.rels").then((rels) => rels && { name: "", root: rels.root, rels: new Map(elementsOf(rels.root).map(({ attrs }) => [attrs.Id ?? "", { kind: attrs.Type?.split("/").pop() ?? "", target: (attrs.Target ?? "").replace(/^\//, ""), outside: false }])) }), "officeDocument"));
    if (!presentation) return null;
    const { cx, cy } = childOf(presentation.root, "p:sldSz")?.attrs ?? { cx: "9144000", cy: "6858000" };
    const sections = new Map<string, string>();
    for (const section of allOf(presentation.root, "p14:section")) for (const { attrs } of allOf(section, "p14:sldId")) sections.set(attrs.id ?? "", section.attrs.name?.trim() ?? "");
    const slides = elementsOf(childOf(presentation.root, "p:sldIdLst")).flatMap(({ attrs }) => {
      const name = relOf(presentation, "slide", attrs["r:id"] ?? "")?.target;
      return name ? [{ name, section: sections.get(attrs.id ?? "") || null }] : [];
    });
    return new PptxDeck(parts, presentation, slides.map((one) => one.name), slides.map((one) => one.section), { width: (Number(cx) || 0) / EMU_PER_POINT, height: (Number(cy) || 0) / EMU_PER_POINT });
  }

  /** A slide by its place among the others, from 0; null when its part is missing. */
  async slide(index: number): Promise<PptxSlide | null> {
    const part = await this.parts.part(this.names[index]);
    return part && this.around(part, await this.parts.related(part, "slideLayout"), index + (Number(this.presentation.root.attrs.firstSlideNum ?? 1) || 0));
  }

  /** What a slide made from a layout is drawn with: `root` is what's on it. */
  layoutSlide(layout: PptxPart, root: XmlNode): Promise<PptxSlide> {
    return this.around({ name: layout.name, root, rels: new Map() }, layout, 1);
  }

  /** The slide layouts its slides use, each once, in the slides' order. */
  async layouts(): Promise<PptxPart[]> {
    const used = new Map<string, PptxPart>();
    for (const name of this.names) {
      const layout = await this.parts.related(await this.parts.part(name), "slideLayout");
      if (layout) used.set(layout.name, layout);
    }
    return [...used.values()];
  }

  private async around(part: PptxPart, layout: PptxPart | null, number: number): Promise<PptxSlide> {
    const master = await this.parts.related(layout, "slideMaster");
    const theme = await this.parts.related(master, "theme");
    const overrides = [await this.parts.related(layout, "themeOverride"), await this.parts.related(part, "themeOverride")];
    const elements = childOf(theme?.root, "a:themeElements");
    const formats = childOf(elements, "a:fmtScheme");
    const listed = (name: string) => elementsOf(childOf(formats, name));
    const map = { ...USUAL_MAP, ...childOf(master?.root, "p:clrMap")?.attrs, ...mapOf(layout), ...mapOf(part) };
    const scheme: Record<string, string> = { ...USUAL_COLORS, ...schemeOf(childOf(elements, "a:clrScheme")), ...overrides.reduce((all, one) => ({ ...all, ...schemeOf(childOf(one?.root, "a:clrScheme")) }), {}) };
    const colors: Record<string, string> = { ...scheme };
    for (const [name, from] of Object.entries(map)) if (scheme[from]) colors[name] = scheme[from];
    const notes = await this.parts.related(part, "notesSlide");
    return {
      part,
      layout,
      master,
      colors,
      fonts: fontsOf(childOf(elements, "a:fontScheme")),
      styles: { part: theme, fills: listed("a:fillStyleLst"), lines: listed("a:lnStyleLst"), effects: listed("a:effectStyleLst"), backgrounds: listed("a:bgFillStyleLst") },
      usual: childOf(this.presentation.root, "p:defaultTextStyle"),
      tables: (await this.parts.related(this.presentation, "tableStyles"))?.root,
      ...(await this.shown([part, layout, master])),
      number,
      notes: allOf(notes?.root, "p:sp")
        .filter((shape) => allOf(shape, "p:ph")[0]?.attrs.type === "body")
        .map((shape) => plainWords(childOf(shape, "p:txBody")))
        .join("\n")
        .trim(),
    };
  }

  /** The charts, diagrams and objects' pictures on a slide and what's under it. */
  private async shown(from: (PptxPart | null)[]) {
    const charts = new Map<string, PptxPart>();
    const diagrams = new Map<string, PptxPart>();
    const objects = new Map<string, string>();
    for (const part of from) {
      if (!part) continue;
      if (allOf(part.root, "p:oleObj").some((one) => one.attrs.spid)) {
        const drawing = await this.parts.related(part, "vmlDrawing").catch(() => null);
        for (const shape of allOf(drawing?.root, "v:shape")) {
          const picture = drawing!.rels.get(allOf(shape, "v:imagedata")[0]?.attrs["o:relid"] ?? "");
          const name = shape.attrs["o:spid"] ?? shape.attrs.id;
          if (picture && !picture.outside && name) objects.set(name, picture.target);
        }
      }
      for (const frame of allOf(part.root, "a:graphicData")) {
        const chart = childOf(frame, "c:chart")?.attrs["r:id"];
        const read = chart && (await this.parts.related(part, "chart", chart));
        if (read) charts.set(read.name, read);
        const ids = childOf(frame, "dgm:relIds")?.attrs;
        const data = ids?.["r:dm"] ? await this.parts.related(part, "diagramData", ids["r:dm"]) : null;
        if (!data) continue;
        // Its data says which drawing is its own; the only one there, when it doesn't.
        const own = drawingOf(data.root);
        const drawing = (own ? await this.parts.related(part, "diagramDrawing", own) : null) ?? (await this.parts.related(part, "diagramDrawing"));
        if (drawing) diagrams.set(data.name, drawing);
      }
    }
    return { charts, diagrams, objects };
  }

  /** Its first master's theme (issue #720): its colours, and its headings' and body's fonts. Null when it has none. */
  async theme(): Promise<PptxTheme | null> {
    const masters = [...this.presentation.rels.values()].filter((rel) => rel.kind === "slideMaster").map((rel) => rel.target);
    const theme = await this.parts.related(await this.parts.part(masters.sort((a, b) => numberIn(a) - numberIn(b))[0]), "theme");
    const elements = childOf(theme?.root, "a:themeElements");
    if (!elements) return null;
    const scheme = schemeOf(childOf(elements, "a:clrScheme"));
    const fonts = fontsOf(childOf(elements, "a:fontScheme"));
    const named = (font: string | undefined) => (font && !font.startsWith("+") ? font.slice(0, 80) : undefined);
    const [heading, body] = [named(fonts.heading.latin), named(fonts.body.latin)];
    return { colors: SCHEME.flatMap(([tag, name]) => (scheme[tag] ? [{ name, color: `#${scheme[tag]}` }] : [])), fonts: { ...(heading ? { heading } : {}), ...(body ? { body } : {}) } };
  }
}

const numberIn = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);

/** A slide's or layout's own names for the scheme's colours, when it changes its master's. */
const mapOf = (part: PptxPart | null) => childOf(childOf(part?.root, "p:clrMapOvr"), "a:overrideClrMapping")?.attrs;

function schemeOf(scheme: XmlNode | undefined): Record<string, string> {
  const plain: PaintContext = { part: null, colors: {}, styles: { part: null, fills: [], lines: [], effects: [], backgrounds: [] } };
  return Object.fromEntries(
    elementsOf(scheme).flatMap((one) => {
      const color = pptxColor(one, plain);
      return color ? [[one.name.slice(2), color.color.slice(1)]] : [];
    }),
  );
}

function fontsOf(scheme: XmlNode | undefined): PptxFonts {
  const faces = (name: string): PptxFaces => {
    const fonts = childOf(scheme, name);
    const face = (script: string) => childOf(fonts, script)?.attrs.typeface?.trim() || undefined;
    return { latin: face("a:latin"), eastAsian: face("a:ea") };
  };
  return { heading: faces("a:majorFont"), body: faces("a:minorFont") };
}

/** The drawing a diagram's data names, by its number on the slide. */
function drawingOf(data: XmlNode): string | undefined {
  const lists = elementsOf(childOf(data, "dgm:extLst")).concat(elementsOf(childOf(data, "a:extLst")));
  return lists.flatMap(elementsOf).find((one) => one.name.endsWith(":dataModelExt"))?.attrs.relId;
}
