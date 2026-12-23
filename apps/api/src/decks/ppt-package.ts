import JSZip from "jszip";
import { PptUnreadable } from "./ppt-container.js";
import { OPT, pptPictures, readDrawing, readOptions, type PptOptions, type PptShape } from "./ppt-drawing.js";
import { entranceOf, timingXml, transitionXml, type PptEntrance } from "./ppt-motion.js";
import { newerParts, newerTimingXml } from "./ppt-timing.js";
import { PptFile, RT, type PptRecord } from "./ppt-records.js";
import { numbering, pptDefaults, pptStyles, readText, styleOf, TEXT, textsOf, type PptField, type PptParagraph, type PptStyles } from "./ppt-text.js";
import { bodyXml, EMU, escapeXml, fillXml, lineXml, paragraphsXml, paragraphXml, placeOf, PptLook, runXml, shadowXml, shapeXml, xfrmXml, type PptScheme, type PptTextContext } from "./ppt-xml.js";
import { seenThrough } from "./bitmap.js";
import { backdrop } from "./ppt-backdrop.js";
import { PPTX_UNPACKED_LIMITS, PptxTooBig } from "./pptx-package.js";

const NAMESPACES = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MOST_SLIDES = 2000;

/** Placeholders by number (`PlaceholderEnum`): on a master, and on a slide. */
const HOLDER = { masterTitle: 1, masterBody: 2, masterCentredTitle: 3, masterSubtitle: 4, notesBody: 12, date: 7, number: 8, footer: 9, header: 10 } as const;
const isFooter = (holder: number) => holder >= HOLDER.date && holder <= HOLDER.header;

/** A part being written, with the relationships it names. */
class Part {
  private readonly rels: string[] = [];
  constructor(readonly name: string) {}
  rel(kind: string, target: string, outside = false): string {
    const known = this.rels.findIndex((one) => one.includes(`Type="${RELS}/${kind}" Target="${escapeXml(target)}"`));
    if (known >= 0) return `rId${known + 1}`;
    this.rels.push(`<Relationship Id="rId${this.rels.length + 1}" Type="${RELS}/${kind}" Target="${escapeXml(target)}"${outside ? ' TargetMode="External"' : ""}/>`);
    return `rId${this.rels.length}`;
  }
  write(zip: JSZip, xml: string) {
    zip.file(this.name, XML + xml);
    if (this.rels.length) zip.file(this.name.replace(/([^/]+)$/, "_rels/$1.rels"), `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rels.join("")}</Relationships>`);
  }
}

/** A master, or a title master (which a title slide follows, and follows a master itself). */
interface Master {
  record: PptRecord;
  /** What it follows, for a title master. */
  above: Master | null;
  name: string;
  styles: PptStyles;
  scheme: PptScheme;
  shapes: PptShape[];
  background: PptShape | null;
  /** Its place among the package's masters: a title master shares its master's. */
  number: number;
}

/** A slide's, master's or notes page's first atom: what it follows, and what it takes from it. */
interface PageInfo {
  geometry: number;
  master: number;
  notes: number;
  followsShapes: boolean;
  followsScheme: boolean;
  followsBackground: boolean;
}

/**
 * An old PowerPoint (.ppt, PowerPoint 97 to 2003) written as a .pptx's package
 * (issue #841), so the rest of the import reads it as it reads any PowerPoint.
 * Its looks are worked out here and said on each shape and run (its master's,
 * its scheme's); its masters become slide layouts, for new slides to be made
 * from. It never holds sounds or videos a browser plays, so those stay behind.
 *
 * Read from the format Microsoft publishes (MS-PPT, MS-ODRAW).
 */
export async function pptxFromPpt(bytes: Uint8Array): Promise<JSZip> {
  return new PptWriter(new PptFile(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))).write();
}

class PptWriter {
  private readonly zip = new JSZip();
  private readonly children: PptRecord[];
  private readonly picture: ReturnType<typeof pptPictures>;
  private readonly defaults: PptOptions;
  private readonly fonts: string[];
  private readonly base: PptStyles;
  private readonly links = new Map<number, string>();
  private readonly size: { width: number; height: number };
  private readonly firstNumber: number;
  private readonly masters = new Map<number, Master>();
  private readonly media = new Map<string, string | null>();
  /** Pictures with a colour that's seen through, made so once all is written. */
  private readonly clear: { name: string; color: string }[] = [];
  private readonly backs: { name: string; color: string }[] = [];
  /** Numbered lists of the words kept in the outline, by slide and kind of text. */
  private readonly outlineLists = new Map<string, Buffer>();
  private readonly overrides: string[] = [];
  private readonly layouts = new Map<string, string>();
  /** Each master's part and its layouts, written last (it names them). */
  private readonly masterParts: { part: Part; master: Master; layouts: string[] }[] = [];
  private left: number = PPTX_UNPACKED_LIMITS.bytes;
  private xmlLeft: number = PPTX_UNPACKED_LIMITS.xml;

  constructor(private readonly file: PptFile) {
    this.children = file.children(file.document);
    const atom = this.children.find((one) => one.type === RT.documentAtom)?.data;
    if (!atom || atom.length < 36) throw new PptUnreadable("This PowerPoint is damaged");
    this.size = { width: atom.readInt32LE(0), height: atom.readInt32LE(4) };
    if (!(this.size.width > 0 && this.size.height > 0 && this.size.width < 100_000 && this.size.height < 100_000)) throw new PptUnreadable("This PowerPoint has no slide size");
    this.firstNumber = atom.readUInt16LE(32);
    this.picture = pptPictures(file);
    const drawings = file.child(
      this.children.find((one) => one.type === RT.drawingGroup),
      RT.drawings,
    );
    const usual = file.child(drawings, RT.options);
    // Only these colours: the rest is how the next shape someone draws would look, not how these do (a gradient's other colour is white where it says none).
    this.defaults = new Map(usual ? [...readOptions(usual)].filter(([id]) => [OPT.fillColor, OPT.lineColor].includes(id as never)) : []);
    const environment = file.children(this.children.find((one) => one.type === RT.environment));
    this.fonts = [];
    for (const font of file.children(environment.find((one) => one.type === RT.fonts))) if (font.type === RT.fontEntity) this.fonts[font.instance] = untilNull(font.data.subarray(0, 64));
    this.base = pptDefaults(environment);
    for (const link of file.children(this.children.find((one) => one.type === RT.externalObjects)).filter((one) => one.type === RT.hyperlink)) {
      const id = file.child(link, RT.hyperlinkAtom)?.data;
      const target = file.child(link, RT.string, 1);
      if (id && id.length >= 4 && target) this.links.set(id.readUInt32LE(0), untilNull(target.data));
    }
    for (const { type, data } of newerParts(
      file,
      file.children(this.children.find((one) => one.type === RT.list)),
      "___PPT9",
    )) {
      if (type !== RT.outlineStyle9) continue;
      const parts = file.records(data);
      parts.forEach((part, index) => {
        const next = parts[index + 1];
        if (part.type === RT.outlineStyle9Header && part.data.length >= 8 && next?.type === RT.textStyle9) this.outlineLists.set(`${part.data.readUInt32LE(0)} ${part.data.readUInt32LE(4)}`, next.data);
      });
    }
  }

  async write(): Promise<JSZip> {
    this.readMasters();
    const list = this.listed(0).slice(0, MOST_SLIDES);
    const notes = new Map(this.listed(2).map((one) => [one.id, one]));
    const slides: string[] = [];
    const presentation = new Part("ppt/presentation.xml");
    const ids: string[] = [];
    for (const [index, entry] of list.entries()) {
      const record = this.file.part(entry.part);
      if (record?.type !== RT.slide) continue;
      const number = slides.length + 1;
      const name = this.slide(record, entry, number, this.firstNumber + index, notes);
      slides.push(name);
      ids.push(`<p:sldId id="${255 + number}" r:id="${presentation.rel("slide", `slides/slide${number}.xml`)}"/>`);
    }
    if (!slides.length) throw new PptUnreadable("This PowerPoint has no slides");
    const masters = this.masterParts.map((_, index) => `<p:sldMasterId id="${2147483648 + index * 100}" r:id="${presentation.rel("slideMaster", `slideMasters/slideMaster${index + 1}.xml`)}"/>`);
    this.masterParts.forEach((one, index) => this.masterXml(one, index + 1));
    const { width, height } = this.size;
    this.part(presentation, "presentationml.presentation.main", `<p:presentation ${NAMESPACES}><p:sldMasterIdLst>${masters.join("")}</p:sldMasterIdLst><p:sldIdLst>${ids.join("")}</p:sldIdLst><p:sldSz cx="${Math.round(width * EMU)}" cy="${Math.round(height * EMU)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
    for (const { name, color } of this.clear) {
      const data = await this.zip.file(`ppt/media/${name}`)!.async("nodebuffer");
      this.zip.file(`ppt/media/${name}`, await seenThrough(data, color).catch(() => data));
    }
    for (const { name, color } of this.backs) {
      const data = await this.zip.file(`ppt/media/${name}`)!.async("nodebuffer");
      this.zip.file(`ppt/media/${name}`, await backdrop(data, color, width / height).catch(() => data));
    }
    this.zip.file("_rels/.rels", `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
    const kinds = { rels: "application/vnd.openxmlformats-package.relationships+xml", xml: "application/xml", png: "image/png", jpeg: "image/jpeg", tiff: "image/tiff", bmp: "image/bmp", emf: "image/x-emf", wmf: "image/x-wmf", pict: "image/x-pict" };
    this.zip.file(
      "[Content_Types].xml",
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${Object.entries(kinds)
        .map(([extension, type]) => `<Default Extension="${extension}" ContentType="${type}"/>`)
        .join("")}${this.overrides.join("")}</Types>`,
    );
    return this.zip;
  }

  /** Written, unless the whole grows over what a PowerPoint may be. */
  private part(part: Part, kind: string, xml: string) {
    this.xmlLeft -= xml.length;
    if (this.xmlLeft < 0) throw new PptxTooBig("This PowerPoint is too big to be read: import it in parts");
    part.write(this.zip, xml);
    this.overrides.push(`<Override PartName="/${part.name}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`);
  }

  /** The document's slides (0), masters (1) or notes (2), in order: their number, id, and the words the outline keeps for them. */
  private listed(instance: number): { part: number; id: number; texts: PptRecord[][] }[] {
    const found: { part: number; id: number; records: PptRecord[] }[] = [];
    for (const list of this.children.filter((one) => one.type === RT.slideList && one.instance === instance))
      for (const record of this.file.children(list)) {
        if (record.type === RT.slidePersistAtom && record.data.length >= 16) found.push({ part: record.data.readUInt32LE(0), id: record.data.readUInt32LE(12), records: [] });
        else found.at(-1)?.records.push(record);
      }
    return found.map(({ records, ...one }) => ({ ...one, texts: textsOf(records) }));
  }

  private info(record: PptRecord): PageInfo {
    const data = this.file.child(record, RT.slideAtom)?.data;
    if (!data || data.length < 22) return { geometry: 0, master: 0, notes: 0, followsShapes: true, followsScheme: true, followsBackground: true };
    const flags = data.readUInt16LE(20);
    return { geometry: data.readUInt32LE(0), master: data.readUInt32LE(12), notes: data.readUInt32LE(16), followsShapes: !!(flags & 1), followsScheme: !!(flags & 2), followsBackground: !!(flags & 4) };
  }

  private scheme(record: PptRecord, usual: PptScheme): PptScheme {
    const data = this.file.child(record, RT.colorScheme, 1)?.data;
    if (!data || data.length < 32) return usual;
    return Array.from({ length: 8 }, (_, index) => data.subarray(index * 4, index * 4 + 3).toString("hex"));
  }

  private readMasters() {
    const listed = this.listed(1).map((one) => ({ ...one, record: this.file.part(one.part) }));
    // The masters first, then the title masters that follow them.
    for (const { id, record } of listed) {
      if (record?.type !== RT.mainMaster) continue;
      const name = this.file.child(record, RT.string, 3) ?? this.file.child(record, RT.string, 0);
      // A box of its own follows the document's style alone: PowerPoint passes over the one some masters have.
      const styles = pptStyles(this.file.children(record).filter((one) => !(one.type === RT.masterStyle && one.instance === TEXT.other)), this.base);
      this.masters.set(id, { record, above: null, name: name ? untilNull(name.data) : "", styles, scheme: this.scheme(record, USUAL_SCHEME), ...readDrawing(this.file, record), number: this.masters.size });
    }
    for (const { id, record } of listed) {
      if (record?.type !== RT.slide) continue;
      const above = this.masters.get(this.info(record).master) ?? [...this.masters.values()].find((one) => !one.above) ?? null;
      if (!above) continue;
      this.masters.set(id, { record, above, name: above.name, styles: above.styles, scheme: this.info(record).followsScheme ? above.scheme : this.scheme(record, above.scheme), ...readDrawing(this.file, record), number: above.number });
    }
    if (!this.masters.size) this.masters.set(0, { record: this.file.document, above: null, name: "", styles: this.base, scheme: USUAL_SCHEME, shapes: [], background: null, number: 0 });
    for (const master of this.masters.values()) if (!master.above) this.masterParts.push({ part: new Part(`ppt/slideMasters/slideMaster${this.masterParts.length + 1}.xml`), master, layouts: [] });
  }

  // Slides -------------------------------------------------------------------

  private slide(record: PptRecord, entry: { id: number; texts: PptRecord[][] }, number: number, shown: number, notes: Map<number, { part: number; texts: PptRecord[][] }>): string {
    const info = this.info(record);
    const master = this.masters.get(info.master) ?? [...this.masters.values()][0]!;
    const scheme = info.followsScheme ? master.scheme : this.scheme(record, master.scheme);
    const part = new Part(`ppt/slides/slide${number}.xml`);
    part.rel("slideLayout", `../slideLayouts/${this.layout(master, scheme, info.geometry)}`);
    const { shapes, background } = readDrawing(this.file, record);
    const drawer = new Drawer(this, part, master, scheme, entry, this.headers(record, shown));

    // The date, footer and number the slide shows are its master's, unless it has its own.
    const own = new Set(everyShape(shapes).map((shape) => footerHolder(shape)));
    const footers = master.shapes.filter((shape) => {
      const holder = holderOf(shape);
      return info.followsShapes && ((isFooter(holder) && !own.has(holder) && drawer.headers.shows(holder)) || isMarked(shape));
    });
    const drawn = [...footers.map((shape) => drawer.shape(shape, true)), ...shapes.map((shape) => drawer.shape(shape))].join("");
    const backdrop = info.followsBackground || !background ? "" : drawer.background(background);
    const motion = transitionXml(this.file.child(record, RT.slideShowInfoAtom));
    const notesName = this.notes(notes.get(info.notes), number);
    if (notesName) part.rel("notesSlide", `../notesSlides/${notesName}`);
    this.part(
      part,
      "presentationml.slide",
      `<p:sld ${NAMESPACES}${info.followsShapes ? "" : ' showMasterSp="0"'}${motion.hidden ? ' show="0"' : ""}><p:cSld>${backdrop}${tree(drawn)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${motion.xml}${newerTimingXml(this.file, newerParts(this.file, this.file.children(record), "___PPT10"), drawer.starts) || timingXml(drawer.entrances)}</p:sld>`,
    );
    return part.name;
  }

  /** What a slide's date, footer and number say, and which show: its own word, else the document's. */
  private headers(record: PptRecord, shown: number): Headers {
    const kept = this.file.child(record, RT.headersFooters) ?? this.children.find((one) => one.type === RT.headersFooters && one.instance === 3);
    const atom = this.file.child(kept, RT.headersFootersAtom)?.data;
    const flags = atom && atom.length >= 4 ? atom.readUInt16LE(2) : 0;
    const words = (instance: number) => {
      const text = this.file.child(kept, RT.string, instance);
      return text ? untilNull(text.data) : "";
    };
    const date = flags & 4 ? words(0) : "";
    return {
      // The day's own date isn't kept anywhere: nothing's shown rather than the day it's imported.
      shows: (holder) => (holder === HOLDER.date ? !!(flags & 1) && !!date : holder === HOLDER.number ? !!(flags & 8) : holder === HOLDER.footer ? !!(flags & 0x20) : false),
      says: (field) => (field === "number" ? String(shown) : field === "date" ? date : field === "footer" ? words(2) : words(1)),
    };
  }

  /** A slide's notes: the words of its notes page. */
  private notes(entry: { part: number; texts: PptRecord[][] } | undefined, number: number): string | null {
    const record = entry && this.file.part(entry.part);
    if (!entry || record?.type !== RT.notes) return null;
    const master = [...this.masters.values()][0]!;
    const part = new Part(`ppt/notesSlides/notesSlide${number}.xml`);
    const drawer = new Drawer(this, part, master, master.scheme, { id: 0, texts: entry.texts }, NO_HEADERS);
    const words = everyShape(readDrawing(this.file, record).shapes)
      .map((shape) => ({ holder: holderOf(shape), text: drawer.text(shape) }))
      .filter(({ holder, text }) => text && (holder === HOLDER.notesBody || text.type === TEXT.notes))
      .flatMap(({ text }) => text!.paragraphs);
    if (!words.some((paragraph) => paragraph.runs.some((run) => run.text.trim()))) return null;
    part.rel("slide", `../slides/slide${number}.xml`);
    this.part(part, "presentationml.notesSlide", `<p:notes ${NAMESPACES}><p:cSld>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${words.map((paragraph) => `<a:p>${paragraph.runs.map((run) => `<a:r><a:t>${escapeXml(run.text.replaceAll("\v", "\n"))}</a:t></a:r>`).join("")}</a:p>`).join("")}</p:txBody></p:sp>`)}</p:cSld></p:notes>`);
    return part.name.split("/").pop()!;
  }

  // Masters and layouts ------------------------------------------------------

  /**
   * The layout for a slide: its master as it looks in the slide's colours, with
   * the places its kind of slide has (a title and text, a title, nothing).
   */
  private layout(master: Master, scheme: PptScheme, geometry: number): string {
    const kind = master.above || geometry === 0 ? "title" : geometry === 16 ? "blank" : geometry === 7 ? "only" : "text";
    const key = `${[...this.masters.values()].indexOf(master)} ${kind} ${scheme.join("")}`;
    const known = this.layouts.get(key);
    if (known) return known;
    const name = `slideLayout${this.layouts.size + 1}.xml`;
    this.layouts.set(key, name);
    const part = new Part(`ppt/slideLayouts/${name}`);
    part.rel("slideMaster", `../slideMasters/slideMaster${master.number + 1}.xml`);
    this.masterParts[master.number]!.layouts.push(name);
    const drawer = new Drawer(this, part, master, scheme, { id: 0, texts: [] }, NO_HEADERS);
    // A title master keeps its master's shapes behind its own when it says so.
    const behind = master.above && this.info(master.record).followsShapes ? master.above.shapes : [];
    const own = [...behind, ...master.shapes].filter((shape) => holderOf(shape) === 0 && !isMarked(shape)).map((shape) => drawer.shape(shape));
    const wanted = { title: ["ctrTitle", "subTitle", "title", "body"], text: ["title", "body"], only: ["title"], blank: [] as string[] }[kind];
    const holders = master.shapes.flatMap((shape) => {
      const type = holderType(shape);
      return type && wanted.includes(type) ? [drawer.holder(shape, type)] : [];
    });
    const background = master.background && !(master.above && this.info(master.record).followsBackground) ? drawer.background(master.background) : master.above?.background ? drawer.background(master.above.background) : "";
    const title = { title: "Title slide", text: "Title and text", only: "Title only", blank: "Blank" }[kind];
    this.part(
      part,
      "presentationml.slideLayout",
      `<p:sldLayout ${NAMESPACES} showMasterSp="0"><p:cSld name="${escapeXml(this.masterParts.length > 1 && master.name ? `${title}, ${master.name}` : title)}">${background}${tree(own.join("") + holders.join(""))}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    );
    return name;
  }

  /** A master holds what its layouts share: its styles, its theme's colours and fonts. Its shapes are drawn on its layouts. */
  private masterXml({ part, master, layouts }: { part: Part; master: Master; layouts: string[] }, number: number) {
    const drawer = new Drawer(this, part, master, master.scheme, { id: 0, texts: [] }, NO_HEADERS);
    const ids = layouts.map((name, index) => `<p:sldLayoutId id="${2147483649 + (number - 1) * 100 + index}" r:id="${part.rel("slideLayout", `../slideLayouts/${name}`)}"/>`);
    part.rel("theme", `../theme/theme${number}.xml`);
    const holders = master.shapes.flatMap((shape) => {
      const type = holderType(shape);
      return type === "title" || type === "body" ? [drawer.holder(shape, type)] : [];
    });
    const levels = (type: number) => drawer.levels(type);
    this.part(
      part,
      "presentationml.slideMaster",
      `<p:sldMaster ${NAMESPACES}><p:cSld>${master.background ? drawer.background(master.background) : ""}${tree(holders.join(""))}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${ids.join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle>${levels(TEXT.title)}</p:titleStyle><p:bodyStyle>${levels(TEXT.body)}</p:bodyStyle><p:otherStyle>${levels(TEXT.other)}</p:otherStyle></p:txStyles></p:sldMaster>`,
    );
    this.themeXml(master, number);
  }

  private themeXml(master: Master, number: number) {
    const [background, words, shadows, titles, fills, accent, link, followed] = master.scheme as [string, string, string, string, string, string, string, string];
    // A theme's lights are light and its darks dark, whichever of them a slide's background is.
    const dark = brightness(background) < brightness(words);
    const colors: [string, string][] = [["dk1", dark ? background : words], ["lt1", dark ? words : background], ["dk2", dark ? shadows : titles], ["lt2", dark ? titles : shadows], ["accent1", fills], ["accent2", accent], ["accent3", titles], ["accent4", shadows], ["accent5", link], ["accent6", followed], ["hlink", link], ["folHlink", followed]];
    const font = (type: number) => escapeXml(this.fonts[styleOf(master.styles, type)[0]?.run.font ?? 0] ?? "Arial");
    const face = (tag: string, name: string) => `<a:${tag}><a:latin typeface="${name}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
    const three = (xml: string) => xml.repeat(3);
    this.part(
      new Part(`ppt/theme/theme${number}.xml`),
      "theme",
      `<a:theme ${NAMESPACES} name="${escapeXml(master.name || "PowerPoint")}"><a:themeElements><a:clrScheme name="PowerPoint">${colors.map(([tag, color]) => `<a:${tag}><a:srgbClr val="${color}"/></a:${tag}>`).join("")}</a:clrScheme><a:fontScheme name="PowerPoint">${face("majorFont", font(TEXT.title))}${face("minorFont", font(TEXT.body))}</a:fontScheme><a:fmtScheme name="PowerPoint"><a:fillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:fillStyleLst><a:lnStyleLst>${three('<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>')}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
    );
  }

  // What a drawer asks for ---------------------------------------------------

  look(shape: PptShape, master: Master | null, scheme: PptScheme): PptLook {
    const options = [shape.options];
    // The master's shape it follows, and the one that one follows (a title master's its master's).
    const shapes = master ? everyShape([...master.shapes, ...(master.above?.shapes ?? [])]) : [];
    for (let at = shape, step = 0; step < 3; step++) {
      const from = at.options.get(OPT.masterShape)?.value;
      const above = from === undefined ? undefined : shapes.find((one) => one.id === from);
      if (!above || above === at) break;
      options.push(above.options);
      at = above;
    }
    return new PptLook([...options, this.defaults], scheme);
  }

  /** One of the document's pictures, kept once in the package; null when it can't be read. As a slide's background (`back` the colour under it), it's made to fill the slide. */
  pictureFor(part: Part, number: number, clear?: string, back?: string): string | null {
    const key = `${number}${clear ? `-${clear}` : ""}${back ? `-on-${back}` : ""}`;
    let name = this.media.get(key);
    if (name === undefined) {
      const picture = this.picture(number);
      const seen = clear && picture && ["png", "jpeg", "bmp"].includes(picture.extension) ? clear : undefined;
      name = picture ? `image${seen || back ? key : number}.${seen || (back && !["png", "jpeg"].includes(picture.extension)) ? "png" : picture.extension}` : null;
      this.media.set(key, name);
      if (name && seen) this.clear.push({ name, color: seen });
      if (name && back) this.backs.push({ name, color: back });
      if (picture) {
        this.left -= picture.data.length;
        if (this.left < 0) throw new PptxTooBig("This PowerPoint is too big once unpacked: make its pictures smaller, or import it in parts");
        this.zip.file(`ppt/media/${name}`, picture.data);
      }
    }
    return name && part.rel("image", `../media/${name}`);
  }

  linkFor(part: Part, id: number): string | null {
    const target = this.links.get(id);
    return target && /^https?:\/\//i.test(target) ? part.rel("hyperlink", target, true) : null;
  }

  context(part: Part, scheme: PptScheme): PptTextContext {
    return { scheme, fonts: this.fonts, link: (id) => this.linkFor(part, id) };
  }

  wordsOf(shape: PptShape, master: Master, entry: { id: number; texts: PptRecord[][] }, headers: Headers): { type: number; paragraphs: PptParagraph[] } | null {
    if (!shape.text) return null;
    const reference = shape.text.find((one) => one.type === RT.outlineTextRef);
    const kept = reference && reference.data.length >= 4 ? entry.texts[reference.data.readUInt32LE(0)] : undefined;
    const records = kept ? [...kept, ...shape.text.filter((one) => one.type !== RT.textHeader)] : shape.text;
    const header = records.find((one) => one.type === RT.textHeader)?.data;
    const lists = newerParts(this.file, shape.extra, "___PPT9").find((one) => one.type === RT.textStyle9)?.data ?? (kept && header && header.length >= 4 ? this.outlineLists.get(`${entry.id} ${header.readUInt32LE(0)}`) : undefined);
    return readText(this.file, records, master.styles, headers.says, lists ? numbering(lists) : []);
  }

  entrance(shape: PptShape, levels: number[]): PptEntrance | null {
    const kept = shape.extra.find((one) => one.type === RT.animation);
    return entranceOf(shape.id, this.file.child(kept, RT.animationAtom), levels);
  }
}

interface Headers {
  shows: (holder: number) => boolean;
  says: (field: PptField) => string;
}
const NO_HEADERS: Headers = { shows: () => false, says: () => "" };

type On = (box: { x: number; y: number; w: number; h: number }) => { x: number; y: number; w: number; h: number };

/** Draws the shapes of one part, in one scheme's colours. */
class Drawer {
  readonly entrances: PptEntrance[] = [];
  /** The shapes drawn, each with where its words' paragraphs begin, in letters. */
  readonly starts = new Map<number, number[]>();
  private readonly context: PptTextContext;

  constructor(
    private readonly deck: PptWriter,
    private readonly part: Part,
    private readonly master: Master,
    private readonly scheme: PptScheme,
    private readonly entry: { id: number; texts: PptRecord[][] },
    readonly headers: Headers,
  ) {
    this.context = deck.context(part, scheme);
  }

  private readonly picture = (number: number) => this.deck.pictureFor(this.part, number);

  text(shape: PptShape) {
    return this.deck.wordsOf(shape, this.master, this.entry, this.headers);
  }

  background(shape: PptShape): string {
    // White, where it says no colour: not its scheme's, nor what's usual for shapes.
    const look = new PptLook([shape.options], this.scheme);
    return `<p:bg><p:bgPr>${fillXml(look, (number) => this.deck.pictureFor(this.part, number, undefined, look.get(OPT.fillType) === 3 ? look.color(look.get(OPT.fillColor) ?? 0xffffff) : undefined))}<a:effectLst/></p:bgPr></p:bg>`;
  }

  /** A shape, or a group with what's in it. `footer`: one of the master's, shown on the slide. */
  shape(shape: PptShape, footer = false, on: On = (box) => box): string {
    const look = this.deck.look(shape, this.master, this.scheme);
    if (look.is(OPT.shapeFlags, 0x2, false)) return "";
    const place = placeOf(shape, look, on);
    if (shape.children) {
      const inside = shape.inside ?? { left: 0, top: 0, right: 1, bottom: 1 };
      // Its own room, stretched over its box on the slide.
      const [across, down] = [place.w / (inside.right - inside.left || 1), place.h / (inside.bottom - inside.top || 1)];
      const within: On = (box) => ({ x: place.x + (box.x - inside.left) * across, y: place.y + (box.y - inside.top) * down, w: box.w * across, h: box.h * down });
      const parts = shape.children.map((one) => this.shape(one, false, within)).join("");
      if (!parts) return "";
      this.moves(shape, []);
      const room = `<a:chOff x="${Math.round(place.x * EMU)}" y="${Math.round(place.y * EMU)}"/><a:chExt cx="${Math.round(place.w * EMU)}" cy="${Math.round(place.h * EMU)}"/>`;
      return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${shape.id}" name="${this.name(look)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrmXml(place, "a:xfrm", room)}</p:grpSpPr>${parts}</p:grpSp>`;
    }

    const id = `<p:cNvPr id="${shape.id}" name="${this.name(look)}"/>`;
    const number = shape.options.get(OPT.picture)?.value;
    if (number) {
      const clear = look.get(OPT.clearColor);
      const rel = this.deck.pictureFor(this.part, number, clear === undefined ? undefined : look.color(clear));
      const crop = (option: number) => Math.round(((look.get(option) ?? 0) / 65536) * 100000);
      this.moves(shape, []);
      // One that can't be read is still said to be there, so it's counted among what's left out.
      return `<p:pic><p:nvPicPr>${id}<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rel ?? "none"}"/><a:srcRect l="${crop(OPT.cropLeft)}" t="${crop(OPT.cropTop)}" r="${crop(OPT.cropRight)}" b="${crop(OPT.cropBottom)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${shape.options.has(OPT.lineFlags) ? lineXml(look, false) : ""}${shadowXml(look)}</p:spPr></p:pic>`;
    }

    const wordArt = shape.type >= 136 && shape.type <= 175 ? this.wordArt(look, place.w, place.h) : null;
    const words = wordArt ? null : this.text(shape);
    const written = wordArt ?? (words?.paragraphs.some((paragraph) => paragraph.runs.some((run) => run.text.trim())) ? words.paragraphs : null);
    const holder = holderOf(shape);
    // A placeholder with nothing in it isn't in the show.
    if (holder && !footer && !written) return "";
    this.moves(shape, written ?? []);
    const body = written ? `<p:txBody>${wordArt ? '<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/>' : bodyXml(look)}<a:lstStyle/>${paragraphsXml(written, this.context)}</p:txBody>` : "";
    const drawn = wordArt ? `<p:spPr>${xfrmXml(place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>${shadowXml(look)}</p:spPr>` : shapeXml(shape, look, place, this.picture);
    return `<p:sp><p:nvSpPr>${id}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>${drawn}${body}</p:sp>`;
  }

  /** A master's placeholder: where it is and how its words look, for its layouts. */
  holder(shape: PptShape, type: string): string {
    const look = this.deck.look(shape, this.master, this.scheme);
    const place = placeOf(shape, look, (box) => box);
    const words = this.text(shape);
    const kind = words?.type ?? { title: TEXT.title, body: TEXT.body, ctrTitle: TEXT.centredTitle, subTitle: TEXT.centredBody }[type] ?? TEXT.other;
    const index = type === "title" || type === "ctrTitle" ? "" : ' idx="1"';
    return `<p:sp><p:nvSpPr><p:cNvPr id="${shape.id}" name="${this.name(look)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${index}/></p:nvPr></p:nvSpPr>${shapeXml(shape, look, place, this.picture)}<p:txBody>${bodyXml(look)}<a:lstStyle>${this.levels(kind)}</a:lstStyle><a:p>${runXml({}, this.context, "a:endParaRPr")}</a:p></p:txBody></p:sp>`;
  }

  /** A kind of text's levels, as a list of styles. */
  levels(type: number): string {
    return styleOf(this.master.styles, type)
      .map((level, index) => paragraphXml(level.paragraph, this.context, `a:lvl${index + 1}pPr`, index, runXml(level.run, this.context, "a:defRPr")))
      .join("");
  }

  private name(look: PptLook): string {
    return escapeXml(look.text(OPT.name));
  }

  private moves(shape: PptShape, words: PptParagraph[]) {
    let letter = 0;
    this.starts.set(
      shape.id,
      words.map((paragraph) => {
        const start = letter;
        letter += paragraph.runs.reduce((sum, run) => sum + run.text.length, 0) + 1;
        return start;
      }),
    );
    const entrance = this.deck.entrance(shape, words.map((paragraph) => paragraph.level));
    if (entrance) this.entrances.push(entrance);
  }

  /** WordArt: words stretched over their box, given the size that fills it. */
  private wordArt(look: PptLook, w: number, h: number): PptParagraph[] | null {
    const lines = look.text(OPT.wordArtText).split(/\r\n|\r|\n/);
    if (!lines.some((line) => line.trim())) return null;
    const longest = Math.max(1, ...lines.map((line) => line.length));
    const points = Math.max(1, Math.min(h / 8 / lines.length / 1.2, w / 8 / longest / 0.5));
    const font = look.text(OPT.wordArtFont);
    let index = font ? this.context.fonts.indexOf(font) : -1;
    if (font && index < 0) index = this.context.fonts.push(font) - 1;
    const color = parseInt((look.color(look.get(OPT.fillColor) ?? 0).match(/../g) ?? []).reverse().join(""), 16) + 0xfe000000;
    const run = { size: points, color, bold: look.is(OPT.wordArtFlags, 0x20, false), italic: look.is(OPT.wordArtFlags, 0x10, false), ...(index >= 0 ? { font: index } : {}) };
    return lines.map((text) => ({ level: 0, look: { align: 1 }, runs: [{ text, look: run }], end: run }));
  }
}

/** Black on white, as a new presentation has. */
const USUAL_SCHEME: PptScheme = ["ffffff", "000000", "808080", "000000", "bbe0e3", "333399", "009999", "99cc00"];

const brightness = (color: string) => parseInt(color.slice(0, 2), 16) * 0.3 + parseInt(color.slice(2, 4), 16) * 0.59 + parseInt(color.slice(4, 6), 16) * 0.11;
const untilNull = (data: Buffer) => data.toString("utf16le").split("\0")[0]!;
const tree = (shapes: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;
const everyShape = (shapes: PptShape[]): PptShape[] => shapes.flatMap((shape) => [shape, ...everyShape(shape.children ?? [])]);

/** Which placeholder a shape is, 0 for none. */
function holderOf(shape: PptShape): number {
  const atom = shape.extra.find((one) => one.type === RT.placeholderAtom);
  return atom && atom.data.length >= 5 ? atom.data[4]! : 0;
}

/** The date, footer or number a slide's own shape is: a slide saved since 2007 says it apart. */
function footerHolder(shape: PptShape): number {
  const newer = shape.extra.find((one) => one.type === 1056);
  return newer?.data[0] ?? holderOf(shape);
}

/** A master's own shape whose words change with the slide (its number, say). */
const isMarked = (shape: PptShape) => holderOf(shape) === 0 && !!shape.text?.some((one) => [RT.slideNumberMark, RT.footerMark, RT.dateMark, RT.genericDateMark].includes(one.type as never));

/** A master's placeholder as a .pptx's; null for the others (the date, the notes'). */
function holderType(shape: PptShape): string | null {
  switch (holderOf(shape)) {
    case HOLDER.masterTitle:
      return "title";
    case HOLDER.masterBody:
      return "body";
    case HOLDER.masterCentredTitle:
      return "ctrTitle";
    case HOLDER.masterSubtitle:
      return "subTitle";
    default:
      return null;
  }
}
