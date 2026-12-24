import { generateId, ID_PREFIXES } from "../ids/index.js";
import { DECK_DEFAULT_SIZE, emptyDeckDocument, newDeckSlide, type DeckDocument, type DeckColor, type DeckElement, type DeckParagraph, type DeckSlide } from "./index.js";

/**
 * Page templates (issue #680): the slides people make most, ready to fill.
 * Each is drawn with the deck's own shapes and text boxes - so it stays
 * editable - in its brand's colours and fonts when it has a brand, and laid
 * out for the deck's size: designed at 16:9, spread over 4:3 or a wide LED
 * wall, its columns stacked when the slide is taller than wide. Every part
 * has a `slot`, and the slide its template (`layout`), so a deck that
 * changes size lays its slides out again (`deckFitSlides`) without losing
 * what was typed in them. Empty boxes say what goes in them (`placeholder`)
 * and pictures' and videos' places (`holds`) wait for one; neither is drawn
 * on screens.
 */

export const DECK_TEMPLATE_GROUPS = ["basics", "pictures", "facts", "gatherings", "closing", "steps", "shapes", "strips"] as const;
export type DeckTemplateGroup = (typeof DECK_TEMPLATE_GROUPS)[number];

/** The colours and fonts a template is drawn with. */
export interface DeckTemplateLook {
  colors: Record<"dark" | "mid" | "soft" | "pale" | "paler" | "accent" | "light" | "card" | "onDark" | "onLight" | "muted", DeckColor>;
  fonts: { heading: string; body: string };
}

/** Navy, gold and paper, Montserrat headings and Inter text: a deck without a brand. */
export const DECK_TEMPLATE_DEFAULT_LOOK: DeckTemplateLook = {
  colors: {
    dark: "#1d2b4f",
    mid: "#34477a",
    soft: "#5b6fa3",
    pale: "#c9cfdc",
    paler: "#8e9cc0",
    accent: "#e8a33d",
    light: "#f7f4ee",
    card: "#ffffff",
    onDark: "#f7f4ee",
    onLight: "#1d2b4f",
    muted: "#5b6170",
  },
  fonts: { heading: "Montserrat", body: "Inter" },
};

/**
 * The look for a deck's brand (issue #648): its colours by id where it has
 * the usual ones (primary, secondary, accent, background, text - drawn with
 * their dark side, as screens draw a brand), its heading and text fonts; the
 * default look for anything it doesn't have.
 */
export function deckTemplateLook(brand?: { colors: { id: string }[]; fonts?: Partial<Record<string, unknown>> } | null): DeckTemplateLook {
  if (!brand) return DECK_TEMPLATE_DEFAULT_LOOK;
  const has = (id: string) => brand.colors.some((color) => color.id === id);
  const pick = (ids: string[], fallback: DeckColor): DeckColor => {
    const found = ids.find(has);
    return found ? (`brand:${found}` as DeckColor) : fallback;
  };
  const base = DECK_TEMPLATE_DEFAULT_LOOK.colors;
  const dark = pick(["background"], base.dark);
  return {
    colors: {
      ...base,
      dark,
      mid: pick(["primary"], base.mid),
      soft: pick(["secondary", "primary"], base.soft),
      accent: pick(["accent", "primary"], base.accent),
      onDark: pick(["text"], base.onDark),
      onLight: dark,
    },
    fonts: { heading: brand.fonts?.heading ? "brand:heading" : DECK_TEMPLATE_DEFAULT_LOOK.fonts.heading, body: brand.fonts?.body ? "brand:body" : DECK_TEMPLATE_DEFAULT_LOOK.fonts.body },
  };
}

/** What a template is made with: the slide's size, its look, and the words for what goes where (the app's language: `slidesApp.templates.words.<key>`). */
export interface DeckTemplateInput {
  size?: { width: number; height: number };
  look?: DeckTemplateLook;
  words?: (key: string, values?: Record<string, string | number>) => string;
}

type Area = { x: number; y: number; w: number; h: number };
type Text = Extract<DeckElement, { kind: "text" }>;
type Shape = Extract<DeckElement, { kind: "shape" }>;
type Color = keyof DeckTemplateLook["colors"];

interface TextOptions {
  /** The words for what goes in it (a key), shown faded while it's empty. */
  ph?: string;
  /** Words it starts with instead: a number, an arrow, a label. */
  value?: string;
  /** In the design's units (a 640 by 360 slide). */
  size: number;
  heading?: boolean;
  bold?: boolean;
  color?: Color;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  spacing?: number;
  lineHeight?: number;
  opacity?: number;
  rotate?: number;
  list?: boolean;
}

/** Draws a template: places in the design's units (a 640 by 360 slide) put on the deck's, and its parts. */
class Maker {
  readonly elements: DeckElement[] = [];
  readonly tall: boolean;
  /** The design's unit in the deck's: sizes that keep their shape (text, circles). */
  readonly u: number;
  private readonly sx: number;
  private readonly sy: number;
  constructor(
    readonly size: { width: number; height: number },
    readonly look: DeckTemplateLook,
    readonly words: (key: string, values?: Record<string, string | number>) => string,
  ) {
    this.sx = size.width / 640;
    this.sy = size.height / 360;
    this.tall = size.height > size.width;
    // A tall slide has room down it: its words a little larger than its width alone allows.
    this.u = this.tall ? Math.min(this.sx * 1.35, this.sy) : Math.min(this.sx, this.sy);
  }
  /** A place in the design's units, stretched over the deck's slide. */
  at(x: number, y: number, w: number, h: number): Area {
    return { x: x * this.sx, y: y * this.sy, w: w * this.sx, h: h * this.sy };
  }
  /** A box that keeps its shape (a circle, a hexagon), centred where the design has it. */
  kept(cx: number, cy: number, w: number, h = w): Area {
    return { x: cx * this.sx - (w * this.u) / 2, y: cy * this.sy - (h * this.u) / 2, w: w * this.u, h: h * this.u };
  }
  color(name: Color): DeckColor {
    return this.look.colors[name];
  }
  private place(slot: string, area: Area) {
    return { id: generateId(ID_PREFIXES.slideElement), slot, x: Math.round(area.x), y: Math.round(area.y), w: Math.round(area.w), h: Math.round(area.h) };
  }
  text(slot: string, area: Area, options: TextOptions): Text {
    const align = options.align ?? "left";
    const paragraph = (text: string): DeckParagraph => ({ runs: text ? [{ text }] : [], align, ...(options.list ? { list: "bullet" as const } : {}) });
    const element: Text = {
      ...this.place(slot, area),
      kind: "text",
      paragraphs: options.value !== undefined ? options.value.split("\n").map(paragraph) : [paragraph("")],
      font: options.heading ? this.look.fonts.heading : this.look.fonts.body,
      size: Math.max(1, Math.round(options.size * this.u)),
      color: this.color(options.color ?? "onLight"),
      valign: options.valign ?? "top",
      ...(options.bold ?? options.heading ? { bold: true } : {}),
      ...(options.spacing ? { letterSpacing: Math.round(options.spacing * this.u * 10) / 10 } : {}),
      ...(options.lineHeight ? { lineHeight: options.lineHeight } : {}),
      ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
      ...(options.rotate ? { rotate: options.rotate } : {}),
      ...(options.ph ? { placeholder: this.words(options.ph) } : {}),
    };
    this.elements.push(element);
    return element;
  }
  shape(slot: string, area: Area, fill: Color | null, options: { shape?: "rect" | "ellipse"; radius?: number; opacity?: number; rotate?: number; stroke?: Color; strokeWidth?: number } = {}): Shape {
    const element: Shape = {
      ...this.place(slot, area),
      kind: "shape",
      shape: options.shape ?? "rect",
      ...(fill ? { fill: this.color(fill) } : {}),
      ...(options.stroke ? { stroke: this.color(options.stroke), strokeWidth: Math.round((options.strokeWidth ?? 4) * this.u) } : {}),
      ...(options.radius ? { radius: Math.round(options.radius * this.u) } : {}),
      ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
      ...(options.rotate ? { rotate: options.rotate } : {}),
    };
    this.elements.push(element);
    return element;
  }
  /** A shape by its corners, each a share of its box (0 to 100). */
  polygon(slot: string, area: Area, fill: Color, points: [number, number][], opacity?: number): Shape {
    const path = `M${points.map(([x, y]) => `${x} ${y}`).join(" L")} Z`;
    const element: Shape = { ...this.place(slot, area), kind: "shape", shape: "path", path, pathBox: [100, 100], fill: this.color(fill), ...(opacity !== undefined ? { opacity } : {}) };
    this.elements.push(element);
    return element;
  }
  /** A line drawn along a path (an arc), no fill. */
  stroke(slot: string, area: Area, path: string, color: Color, width: number): Shape {
    const element: Shape = { ...this.place(slot, area), kind: "shape", shape: "path", path, pathBox: [100, 100], stroke: this.color(color), strokeWidth: Math.round(width * this.u) };
    this.elements.push(element);
    return element;
  }
  /** A place for a picture or a video: its outline (round, an arch) is the one it's cut to. */
  holder(slot: string, area: Area, options: { holds?: "picture" | "video"; round?: boolean; arch?: boolean; radius?: number } = {}): Shape {
    const place = this.place(slot, area);
    const arch = options.arch ? { shape: "path" as const, path: archPath(place.w, place.h), pathBox: [place.w, place.h] as [number, number] } : null;
    const element: Shape = {
      ...place,
      kind: "shape",
      shape: arch ? "path" : options.round ? "ellipse" : "rect",
      ...(arch ? { path: arch.path, pathBox: arch.pathBox } : {}),
      fill: this.color("pale"),
      holds: options.holds ?? "picture",
      ...(options.radius ? { radius: Math.round(options.radius * this.u) } : {}),
    };
    this.elements.push(element);
    return element;
  }
}

/** An arch: a rectangle with a round top as wide as it is. */
function archPath(w: number, h: number): string {
  const r = Math.min(w / 2, h);
  return `M0 ${h} L0 ${r} A${r} ${r} 0 0 1 ${w} ${r} L${w} ${h} Z`;
}

interface TemplateDefinition {
  id: string;
  group: DeckTemplateGroup;
  /** Its slide's background colour. */
  background: Color;
  /** How many slides it adds (Step by step: one a step). */
  slides?: number;
  draw: (m: Maker, index: number) => void;
}

const CHEVRON_FIRST: [number, number][] = [[0, 0], [86, 0], [100, 50], [86, 100], [0, 100]];
const CHEVRON: [number, number][] = [[0, 0], [86, 0], [100, 50], [86, 100], [0, 100], [14, 50]];
const CHEVRON_LAST: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100], [14, 50]];
const DOWN_FIRST: [number, number][] = [[0, 0], [100, 0], [100, 80], [50, 100], [0, 80]];
const DOWN: [number, number][] = [[0, 0], [50, 20], [100, 0], [100, 80], [50, 100], [0, 80]];
const DOWN_LAST: [number, number][] = [[0, 0], [50, 20], [100, 0], [100, 100], [0, 100]];
const HEXAGON: [number, number][] = [[50, 0], [100, 25], [100, 75], [50, 100], [0, 75], [0, 25]];
const FOUR: Color[] = ["dark", "mid", "soft", "accent"];
const onFill = (fill: Color): Color => (fill === "accent" || fill === "pale" || fill === "paler" || fill === "light" || fill === "card" ? "onLight" : "onDark");

/** A picture or a QR code beside words: on the right, or under them when the slide is tall. */
function besideWords(m: Maker, holder: (area: Area) => void, words: (area: Area) => void) {
  if (m.tall) {
    holder(m.kept(320, 250, 150));
    words(m.at(56, 50, 528, 140));
  } else {
    holder(m.kept(509, 180, 150));
    words(m.at(56, 90, 360, 180));
  }
}

const TEMPLATES: TemplateDefinition[] = [
  // Basics
  {
    id: "title",
    group: "basics",
    background: "dark",
    draw: (m) => {
      m.text("kicker", m.at(56, 92, 460, 24), { ph: "subtitle", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", m.at(56, 120, 528, 130), { ph: "deckTitle", size: 58, heading: true, color: "onDark", valign: "middle" });
      m.shape("bar", m.at(56, 262, 64, 5), "accent");
      m.holder("logo", m.at(528, 300, 72, 28));
    },
  },
  {
    id: "section",
    group: "basics",
    background: "accent",
    draw: (m) => {
      m.text("number", m.at(56, 140, 300, 100), { value: "02", size: 96, heading: true, opacity: 0.25, valign: "bottom" });
      m.text("title", m.at(56, 244, 528, 70), { ph: "sectionName", size: 48, heading: true });
    },
  },
  {
    id: "title-text",
    group: "basics",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(56, 44, 528, 52), { ph: "title", size: 40, heading: true });
      m.text("body", m.at(56, 116, 528, 210), { ph: "points", size: 22, list: true, lineHeight: 1.5 });
    },
  },
  {
    id: "two-columns",
    group: "basics",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(56, 44, 528, 50), { ph: "title", size: 38, heading: true });
      const columns = m.tall
        ? [m.at(56, 112, 528, 110), m.at(56, 232, 528, 110)]
        : [m.at(56, 116, 248, 210), m.at(336, 116, 248, 210)];
      ["left", "right"].forEach((side, index) => {
        const area = columns[index]!;
        const head = Math.min(area.h * 0.22, 34 * m.u);
        m.text(`${side}-heading`, { ...area, h: head }, { ph: `${side}Heading`, size: 19, bold: true });
        m.text(`${side}-text`, { ...area, y: area.y + head, h: area.h - head }, { ph: `${side}Text`, size: 19, lineHeight: 1.4 });
      });
    },
  },
  // Pictures
  {
    id: "picture-words",
    group: "pictures",
    background: "light",
    draw: (m) => {
      if (m.tall) {
        m.holder("picture", m.at(0, 0, 640, 180));
        m.text("title", m.at(56, 200, 528, 50), { ph: "title", size: 36, heading: true });
        m.text("body", m.at(56, 256, 528, 84), { ph: "aboutPicture", size: 19, lineHeight: 1.45 });
      } else {
        m.holder("picture", m.at(0, 0, 320, 360));
        m.text("title", m.at(360, 104, 240, 70), { ph: "title", size: 36, heading: true, valign: "bottom" });
        m.text("body", m.at(360, 182, 240, 110), { ph: "aboutPicture", size: 19, lineHeight: 1.45 });
      }
    },
  },
  {
    id: "full-picture",
    group: "pictures",
    background: "dark",
    draw: (m) => {
      m.holder("picture", m.at(0, 0, 640, 360));
      m.shape("band", m.at(0, 284, 640, 76), "dark", { opacity: 0.7 });
      m.text("caption", m.at(40, 296, 560, 52), { ph: "caption", size: 22, bold: true, color: "onDark", valign: "middle" });
    },
  },
  {
    id: "full-video",
    group: "pictures",
    background: "dark",
    draw: (m) => {
      m.holder("video", m.at(0, 0, 640, 360), { holds: "video" });
    },
  },
  {
    id: "picture-grid",
    group: "pictures",
    background: "light",
    draw: (m) => {
      const cells = m.tall
        ? [m.at(32, 24, 576, 150), m.at(32, 186, 282, 72), m.at(326, 186, 282, 72), m.at(32, 266, 282, 72), m.at(326, 266, 282, 72)]
        : [m.at(32, 32, 184, 296), m.at(228, 32, 184, 142), m.at(424, 32, 184, 142), m.at(228, 186, 184, 142), m.at(424, 186, 184, 142)];
      cells.forEach((cell, index) => m.holder(`picture-${index + 1}`, cell));
    },
  },
  {
    id: "quote",
    group: "pictures",
    background: "dark",
    draw: (m) => {
      m.text("mark", m.at(72, 50, 120, 80), { value: "“", size: 90, heading: true, color: "accent" });
      m.text("quote", m.at(72, 120, 496, 140), { ph: "quote", size: 32, bold: true, color: "onDark", lineHeight: 1.3 });
      m.text("who", m.at(72, 270, 496, 30), { ph: "quoteWho", size: 18, color: "accent" });
    },
  },
  // Facts and plans
  {
    id: "big-number",
    group: "facts",
    background: "light",
    draw: (m) => {
      m.text("number", m.at(56, 64, 528, 150), { ph: "number", size: 132, heading: true, color: "accent", valign: "bottom" });
      m.text("what", m.at(56, 218, 528, 40), { ph: "numberWhat", size: 26, bold: true });
      m.text("from", m.at(56, 260, 528, 30), { ph: "numberFrom", size: 17, color: "muted" });
    },
  },
  {
    id: "three-points",
    group: "facts",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(48, 40, 544, 48), { ph: "title", size: 34, heading: true });
      for (let index = 0; index < 3; index++) {
        const card = m.tall ? m.at(48, 104 + index * 84, 544, 74) : m.at(48 + index * 188, 116, 168, 200);
        m.shape(`card-${index + 1}`, card, "card", { radius: 10 });
        const pad = 18 * m.u;
        const inner = { x: card.x + pad, y: card.y + pad, w: card.w - pad * 2, h: card.h - pad * 2 };
        if (m.tall) {
          m.text(`number-${index + 1}`, { ...inner, w: 40 * m.u }, { value: String(index + 1), size: 28, heading: true, color: "accent", valign: "middle" });
          const rest = { ...inner, x: inner.x + 52 * m.u, w: inner.w - 52 * m.u };
          m.text(`point-${index + 1}`, { ...rest, h: rest.h * 0.45 }, { ph: "point", size: 18, bold: true });
          m.text(`line-${index + 1}`, { ...rest, y: rest.y + rest.h * 0.45, h: rest.h * 0.55 }, { ph: "pointLine", size: 14 });
        } else {
          m.text(`number-${index + 1}`, { ...inner, h: 36 * m.u }, { value: String(index + 1), size: 28, heading: true, color: "accent" });
          m.text(`point-${index + 1}`, { ...inner, y: inner.y + 42 * m.u, h: 28 * m.u }, { ph: "point", size: 18, bold: true });
          m.text(`line-${index + 1}`, { ...inner, y: inner.y + 74 * m.u, h: inner.h - 74 * m.u }, { ph: "pointLine", size: 14 });
        }
      }
    },
  },
  {
    id: "steps",
    group: "facts",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(48, 40, 544, 48), { ph: "title", size: 34, heading: true });
      if (m.tall) {
        m.shape("line", m.at(62, 112, 3, 220), "dark", { opacity: 0.25 });
        for (let index = 0; index < 4; index++) {
          const y = 120 + index * 64;
          m.shape(`dot-${index + 1}`, m.kept(63.5, y, 28), "accent", { shape: "ellipse" });
          m.text(`step-${index + 1}`, m.at(92, y - 14, 500, 22), { ph: "step", size: 17, bold: true });
          m.text(`when-${index + 1}`, m.at(92, y + 8, 500, 20), { ph: "when", size: 14, color: "muted" });
        }
        return;
      }
      m.shape("line", m.at(60, 141, 520, 3), "dark", { opacity: 0.25 });
      for (let index = 0; index < 4; index++) {
        const x = 48 + index * 139;
        m.shape(`dot-${index + 1}`, m.kept(x + 14, 142, 28), "accent", { shape: "ellipse" });
        m.text(`step-${index + 1}`, m.at(x, 170, 127, 26), { ph: "step", size: 17, bold: true });
        m.text(`when-${index + 1}`, m.at(x, 198, 127, 40), { ph: "when", size: 14, color: "muted" });
      }
    },
  },
  {
    id: "agenda",
    group: "facts",
    background: "dark",
    draw: (m) => {
      m.text("title", m.at(56, 40, 528, 48), { ph: "agendaTitle", size: 34, heading: true, color: "onDark" });
      for (let index = 0; index < 5; index++) {
        const y = 104 + index * 46;
        m.text(`time-${index + 1}`, m.at(56, y, 84, 36), { ph: "time", size: 20, color: "accent", valign: "middle" });
        m.text(`item-${index + 1}`, m.at(150, y, 434, 36), { ph: "item", size: 20, color: "onDark", valign: "middle" });
      }
    },
  },
  // Gatherings
  {
    id: "welcome",
    group: "gatherings",
    background: "dark",
    draw: (m) =>
      besideWords(
        m,
        (area) => m.holder("qr", area),
        (area) => {
          m.text("title", { ...area, h: area.h * 0.45 }, { ph: "welcome", size: 52, heading: true, color: "onDark", valign: "bottom" });
          m.text("body", { ...area, y: area.y + area.h * 0.5, h: area.h * 0.5 }, { ph: "welcomeLine", size: 20, color: "onDark", lineHeight: 1.4 });
        },
      ),
  },
  {
    id: "announcement",
    group: "gatherings",
    background: "light",
    draw: (m) => {
      const words = m.tall ? m.at(40, 190, 560, 150) : m.at(40, 90, 290, 190);
      m.holder("picture", m.tall ? m.at(0, 0, 640, 170) : m.at(352, 0, 288, 360));
      m.text("kicker", { ...words, h: 24 * m.u }, { ph: "dateTime", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", { ...words, y: words.y + 30 * m.u, h: words.h * 0.45 }, { ph: "eventName", size: 36, heading: true });
      m.text("body", { ...words, y: words.y + 30 * m.u + words.h * 0.47, h: words.h * 0.4 }, { ph: "eventWhere", size: 17, lineHeight: 1.4 });
    },
  },
  {
    id: "speaker",
    group: "gatherings",
    background: "light",
    draw: (m) => {
      m.holder("photo", m.tall ? m.kept(320, 100, 170) : m.kept(494, 180, 180), { round: true });
      const words = m.tall ? m.at(56, 200, 528, 140) : m.at(56, 96, 360, 180);
      m.text("kicker", { ...words, h: 24 * m.u }, { ph: "series", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", { ...words, y: words.y + 30 * m.u, h: words.h * 0.5 }, { ph: "messageTitle", size: 44, heading: true });
      m.text("speaker", { ...words, y: words.y + 34 * m.u + words.h * 0.5, h: 30 * m.u }, { ph: "speakerName", size: 20 });
    },
  },
  {
    id: "scripture",
    group: "gatherings",
    background: "dark",
    draw: (m) => {
      m.text("verses", m.at(64, 70, 512, 180), { ph: "verses", size: 26, color: "onDark", lineHeight: 1.45, valign: "bottom" });
      m.text("reference", m.at(64, 260, 512, 30), { ph: "reference", size: 18, color: "accent" });
    },
  },
  // Giving and closing
  {
    id: "giving",
    group: "closing",
    background: "light",
    draw: (m) =>
      besideWords(
        m,
        (area) => m.holder("qr", area),
        (area) => {
          m.text("title", { ...area, h: area.h * 0.38 }, { ph: "giving", size: 44, heading: true, valign: "bottom" });
          m.text("body", { ...area, y: area.y + area.h * 0.44, h: area.h * 0.56 }, { ph: "givingHow", size: 18, lineHeight: 1.5 });
        },
      ),
  },
  {
    id: "countdown",
    group: "closing",
    background: "dark",
    draw: (m) => {
      m.text("lead", m.at(80, 84, 480, 32), { ph: "startingIn", size: 20, color: "onDark", align: "center", opacity: 0.8 });
      m.text("clock", m.at(80, 118, 480, 130), { ph: "clock", size: 120, heading: true, color: "onDark", align: "center", valign: "middle" });
      m.text("event", m.at(80, 252, 480, 26), { ph: "eventName", size: 14, bold: true, color: "accent", align: "center", spacing: 1.7 });
    },
  },
  {
    id: "contact",
    group: "closing",
    background: "light",
    draw: (m) =>
      besideWords(
        m,
        (area) => m.holder("qr", area),
        (area) => {
          const line = area.h / 4;
          m.text("title", { ...area, h: line }, { ph: "stayInTouch", size: 40, heading: true, valign: "middle" });
          ["website", "email", "social"].forEach((key, index) => m.text(key, { ...area, y: area.y + line * (index + 1), h: line }, { ph: key, size: 20, valign: "middle" }));
        },
      ),
  },
  {
    id: "thank-you",
    group: "closing",
    background: "accent",
    draw: (m) => {
      m.text("title", m.at(60, 100, 520, 90), { ph: "thankYou", size: 64, heading: true, align: "center", valign: "bottom" });
      m.text("body", m.at(60, 196, 520, 34), { ph: "thankYouLine", size: 20, align: "center" });
      m.holder("logo", m.at(275, 250, 90, 34));
    },
  },
  // Multi-step
  {
    id: "process",
    group: "steps",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(40, 40, 560, 48), { ph: "title", size: 34, heading: true });
      for (let index = 0; index < 4; index++) {
        const fill = FOUR[index]!;
        const last = index === 3;
        if (m.tall) {
          const area = m.at(40, 104 + index * 62, 560, 58);
          m.polygon(`arrow-${index + 1}`, area, fill, index === 0 ? DOWN_FIRST : last ? DOWN_LAST : DOWN);
          m.text(`step-${index + 1}`, { x: area.x + 24 * m.u, y: area.y + area.h * 0.2, w: area.w - 48 * m.u, h: area.h * 0.6 }, { ph: last ? "result" : "step", size: 17, bold: true, color: onFill(fill), align: "center", valign: "middle" });
        } else {
          const area = m.at(40 + index * 141, 132, 135, 110);
          m.polygon(`arrow-${index + 1}`, area, fill, index === 0 ? CHEVRON_FIRST : last ? CHEVRON_LAST : CHEVRON);
          const left = (index === 0 ? 16 : 30) * m.u;
          m.text(`number-${index + 1}`, { x: area.x + left, y: area.y + 14 * m.u, w: 50 * m.u, h: 34 * m.u }, { value: String(index + 1), size: 26, heading: true, color: onFill(fill) });
          m.text(`step-${index + 1}`, { x: area.x + left, y: area.y + 50 * m.u, w: area.w - left - 22 * m.u, h: area.h - 56 * m.u }, { ph: last ? "result" : "step", size: 16, bold: true, color: onFill(fill) });
        }
      }
    },
  },
  {
    id: "staircase",
    group: "steps",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(40, 36, 560, 48), { ph: "title", size: 34, heading: true });
      const fills: Color[] = ["pale", "paler", "mid", "accent"];
      [70, 130, 190, 250].forEach((height, index) => {
        const block = m.at(40 + index * 140, 320 - height, 130, height);
        m.shape(`block-${index + 1}`, block, fills[index]!);
        const pad = 12 * m.u;
        m.text(`number-${index + 1}`, { x: block.x + pad, y: block.y + pad, w: block.w - pad * 2, h: 30 * m.u }, { value: String(index + 1), size: 22, heading: true, color: onFill(fills[index]!) });
        m.text(`step-${index + 1}`, { x: block.x + pad, y: block.y + pad + 30 * m.u, w: block.w - pad * 2, h: Math.max(20 * m.u, block.h - pad * 2 - 30 * m.u) }, { ph: "step", size: 15, bold: true, color: onFill(fills[index]!) });
      });
    },
  },
  {
    id: "cycle",
    group: "steps",
    background: "light",
    draw: (m) => {
      const [cx, cy] = m.tall ? [320, 230] : [450, 170];
      if (m.tall) {
        m.text("title", m.at(40, 32, 560, 40), { ph: "title", size: 32, heading: true });
        m.text("body", m.at(40, 76, 560, 44), { ph: "cycleLine", size: 17, lineHeight: 1.45 });
      } else {
        m.text("title", m.at(40, 36, 200, 80), { ph: "title", size: 32, heading: true });
        m.text("body", m.at(40, 120, 200, 110), { ph: "cycleLine", size: 17, lineHeight: 1.45 });
      }
      m.shape("ring", m.kept(cx, cy, 240), null, { shape: "ellipse", stroke: "pale", strokeWidth: 10 });
      const centre = m.kept(cx, cy, 0);
      FOUR.forEach((fill, index) => {
        // Round the ring, which keeps its shape: a step sits on it wherever the slide's stretch would put it.
        const angle = (index * Math.PI) / 2;
        const area = { x: centre.x + Math.sin(angle) * 120 * m.u - 45 * m.u, y: centre.y - Math.cos(angle) * 120 * m.u - 30 * m.u, w: 90 * m.u, h: 60 * m.u };
        m.shape(`pill-${index + 1}`, area, fill, { radius: 30 });
        m.text(`step-${index + 1}`, area, { ph: "step", size: 15, bold: true, color: onFill(fill), align: "center", valign: "middle" });
      });
    },
  },
  {
    id: "roadmap",
    group: "steps",
    background: "dark",
    draw: (m) => {
      m.text("title", m.at(40, 32, 560, 44), { ph: "title", size: 32, heading: true, color: "onDark" });
      m.shape("road", m.at(40, 196, 560, 6), "accent", { radius: 3 });
      [73, 233, 393, 559].forEach((x, index) => {
        const last = index === 3;
        m.shape(`dot-${index + 1}`, m.kept(x, 199, last ? 38 : 26), last ? "accent" : "light", { shape: "ellipse" });
        const above = index % 2 === 0;
        const top = above ? 112 : 228;
        m.text(`when-${index + 1}`, m.at(Math.min(x - 30, 480), top, 120, 22), { ph: "when", size: 15, bold: true, color: "onDark" });
        m.text(`what-${index + 1}`, m.at(Math.min(x - 30, 480), top + 22, 120, 44), { ph: last ? "goal" : "milestone", size: 15, color: "onDark" });
      });
    },
  },
  {
    id: "funnel",
    group: "steps",
    background: "light",
    draw: (m) => {
      const region = m.tall ? m.at(40, 100, 560, 240) : m.at(270, 36, 330, 288);
      m.text("title", m.tall ? m.at(40, 36, 560, 48) : m.at(40, 120, 210, 120), { ph: "title", size: 34, heading: true, valign: "middle" });
      const share = [1, 0.84, 0.66, 0.48];
      const height = region.h / 4;
      share.forEach((part, index) => {
        const w = region.w * part;
        const area = { x: region.x + (region.w - w) / 2, y: region.y + index * height, w, h: height * 0.88 };
        const fill = FOUR[index]!;
        const inset = 8 + index * 2;
        m.polygon(`stage-${index + 1}`, area, fill, [[0, 0], [100, 0], [100 - inset, 100], [inset, 100]]);
        m.text(`step-${index + 1}`, area, { ph: "stage", size: 16, bold: true, color: onFill(fill), align: "center", valign: "middle" });
      });
    },
  },
  {
    id: "numbered-steps",
    group: "steps",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(48, 36, 544, 48), { ph: "howTo", size: 32, heading: true });
      for (let index = 0; index < 3; index++) {
        const y = 100 + index * 76;
        m.text(`number-${index + 1}`, m.at(48, y, 50, 60), { value: String(index + 1), size: 44, heading: true, color: "accent", valign: "middle" });
        m.text(`step-${index + 1}`, m.at(110, y, 482, 60), { ph: "whatToDo", size: 19, valign: "middle" });
      }
    },
  },
  {
    id: "before-after",
    group: "steps",
    background: "light",
    draw: (m) => {
      const cards = m.tall ? [m.at(40, 36, 560, 128), m.at(40, 196, 560, 128)] : [m.at(40, 70, 252, 220), m.at(348, 70, 252, 220)];
      const arrow = m.tall ? m.at(290, 164, 60, 32) : m.at(292, 150, 56, 60);
      (["before", "after"] as const).forEach((side, index) => {
        const card = cards[index]!;
        const fill: Color = index === 0 ? "card" : "dark";
        m.shape(`card-${index + 1}`, card, fill, { radius: 12 });
        const pad = 26 * m.u;
        m.text(`label-${index + 1}`, { x: card.x + pad, y: card.y + pad, w: card.w - pad * 2, h: 22 * m.u }, { value: m.words(side), size: 14, bold: true, spacing: 1.7, color: index === 0 ? "muted" : "accent" });
        m.text(`text-${index + 1}`, { x: card.x + pad, y: card.y + pad + 30 * m.u, w: card.w - pad * 2, h: card.h - pad * 2 - 30 * m.u }, { ph: `${side}Text`, size: 20, lineHeight: 1.4, color: onFill(fill) });
      });
      m.text("arrow", arrow, { value: m.tall ? "↓" : "→", size: 44, bold: true, color: "accent", align: "center", valign: "middle" });
    },
  },
  {
    id: "step-by-step",
    group: "steps",
    background: "dark",
    slides: 4,
    draw: (m, index) => {
      for (let bar = 0; bar < 4; bar++) {
        m.shape(`bar-${bar + 1}`, m.at(56 + bar * 50, 46, 40, 8), bar <= index ? "accent" : "light", { radius: 4, ...(bar <= index ? {} : { opacity: 0.3 }) });
      }
      m.text("where", m.at(262, 38, 300, 24), { value: m.words("stepOf", { step: index + 1, steps: 4 }), size: 15, color: "onDark", opacity: 0.8, valign: "middle" });
      m.text("number", m.at(56, 140, 300, 110), { value: String(index + 1), size: 110, heading: true, color: "accent", valign: "bottom" });
      m.text("title", m.at(56, 252, 528, 52), { ph: "stepName", size: 42, heading: true, color: "onDark" });
      m.text("body", m.at(56, 306, 528, 34), { ph: "stepLine", size: 19, color: "onDark", opacity: 0.85 });
    },
  },
  // Geometric
  {
    id: "diagonal-title",
    group: "shapes",
    background: "dark",
    draw: (m) => {
      m.polygon("cut", m.at(340, 0, 300, 360), "accent", [[40, 0], [100, 0], [100, 100], [0, 100]]);
      m.polygon("shade", m.at(460, 0, 180, 360), "light", [[60, 0], [100, 0], [100, 100], [0, 100]], 0.15);
      m.text("kicker", m.at(56, 104, 330, 24), { ph: "subtitle", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", m.at(56, 132, 330, 130), { ph: "deckTitle", size: 52, heading: true, color: "onDark" });
    },
  },
  {
    id: "circle-arc",
    group: "shapes",
    background: "light",
    draw: (m) => {
      const [cx, cy] = m.tall ? [320, 110] : [480, 180];
      m.stroke("arc", m.kept(cx, cy, 300), "M3.4 56 A47 47 0 1 1 96.6 56", "accent", 14);
      m.holder("photo", m.kept(cx, cy, 260), { round: true });
      const words = m.tall ? m.at(48, 220, 544, 110) : m.at(48, 110, 260, 140);
      m.text("title", { ...words, h: words.h * 0.45 }, { ph: "personName", size: 36, heading: true, valign: "bottom" });
      m.text("body", { ...words, y: words.y + words.h * 0.5, h: words.h * 0.5 }, { ph: "personRole", size: 18 });
    },
  },
  {
    id: "corner-triangles",
    group: "shapes",
    background: "dark",
    draw: (m) => {
      m.polygon("corner-1", m.at(0, 0, 220, 220), "accent", [[0, 0], [100, 0], [0, 100]]);
      m.polygon("corner-2", m.at(340, 60, 300, 300), "mid", [[100, 0], [100, 100], [0, 100]]);
      m.polygon("corner-3", m.at(490, 210, 150, 150), "accent", [[100, 0], [100, 100], [0, 100]]);
      m.text("title", m.at(80, 140, 440, 80), { ph: "sectionName", size: 50, heading: true, color: "onDark", valign: "middle" });
    },
  },
  {
    id: "hexagons",
    group: "shapes",
    background: "light",
    draw: (m) => {
      m.text("title", m.at(40, 32, 560, 48), { ph: "title", size: 34, heading: true });
      const fills: Color[] = ["dark", "accent", "mid"];
      const spots: [number, number][] = m.tall ? [[320, 135], [320, 225], [320, 315]] : [[130, 202], [320, 202], [510, 202]];
      const scale = m.tall ? 0.85 : 1;
      spots.forEach(([x, y], index) => {
        const area = m.kept(x, y, 160 * scale, 184 * scale);
        m.polygon(`hexagon-${index + 1}`, area, fills[index]!, HEXAGON);
        const pad = 20 * m.u * scale;
        m.text(`value-${index + 1}`, { x: area.x + pad, y: area.y, w: area.w - pad * 2, h: area.h }, { ph: "value", size: 20, bold: true, color: onFill(fills[index]!), align: "center", valign: "middle" });
      });
    },
  },
  {
    id: "overlap",
    group: "shapes",
    background: "light",
    draw: (m) => {
      const [cx, cy, d] = m.tall ? [320, 230, 200] : [455, 170, 220];
      if (m.tall) {
        m.text("title", m.at(40, 32, 560, 40), { ph: "whereTheyMeet", size: 32, heading: true });
        m.text("body", m.at(40, 76, 560, 44), { ph: "overlapLine", size: 17, lineHeight: 1.45 });
      } else {
        m.text("title", m.at(40, 36, 210, 90), { ph: "whereTheyMeet", size: 32, heading: true });
        m.text("body", m.at(40, 140, 210, 100), { ph: "overlapLine", size: 17, lineHeight: 1.45 });
      }
      const centre = m.kept(cx, cy, 0);
      const shift = d * 0.25 * m.u;
      const circle = (dx: number): Area => ({ x: centre.x + dx - (d * m.u) / 2, y: centre.y - (d * m.u) / 2, w: d * m.u, h: d * m.u });
      m.shape("circle-1", circle(-shift), "dark", { shape: "ellipse", opacity: 0.85 });
      m.shape("circle-2", circle(shift), "accent", { shape: "ellipse", opacity: 0.85 });
      const label = (dx: number, w: number): Area => ({ x: centre.x + dx - (w * m.u) / 2, y: centre.y - 18 * m.u, w: w * m.u, h: 36 * m.u });
      m.text("one", label(-d * 0.5, d * 0.42), { ph: "one", size: 18, bold: true, color: "onDark", align: "center", valign: "middle" });
      m.text("both", label(0, d * 0.42), { ph: "both", size: 18, bold: true, color: "onDark", align: "center", valign: "middle" });
      m.text("two", label(d * 0.5, d * 0.42), { ph: "two", size: 18, bold: true, align: "center", valign: "middle" });
    },
  },
  {
    id: "number-circle",
    group: "shapes",
    background: "light",
    draw: (m) => {
      const circle = m.tall ? m.kept(320, 110, 260) : m.kept(170, 180, 260);
      m.shape("circle", circle, "accent", { shape: "ellipse" });
      m.text("number", circle, { ph: "percent", size: 84, heading: true, align: "center", valign: "middle" });
      const words = m.tall ? m.at(48, 220, 544, 110) : m.at(330, 110, 262, 140);
      m.text("title", { ...words, h: words.h * 0.4 }, { ph: "numberWhat", size: 32, heading: true, valign: "bottom" });
      m.text("body", { ...words, y: words.y + words.h * 0.46, h: words.h * 0.54 }, { ph: "numberWhy", size: 18, lineHeight: 1.45 });
    },
  },
  {
    id: "bands",
    group: "shapes",
    background: "light",
    draw: (m) => {
      m.shape("band-1", m.at(-60, 250, 760, 40), "accent", { rotate: -8 });
      m.shape("band-2", m.at(-60, 296, 760, 18), "dark", { rotate: -8 });
      m.text("kicker", m.at(56, 64, 500, 24), { ph: "datePlace", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", m.at(56, 92, 500, 120), { ph: "eventName", size: 52, heading: true });
    },
  },
  {
    id: "arch",
    group: "shapes",
    background: "light",
    draw: (m) => {
      m.holder("picture", m.tall ? m.at(140, 24, 360, 190) : m.at(332, 40, 260, 320), { arch: true });
      const words = m.tall ? m.at(48, 228, 544, 110) : m.at(48, 100, 260, 170);
      m.text("title", { ...words, h: words.h * 0.42 }, { ph: "title", size: 38, heading: true, valign: "bottom" });
      m.text("body", { ...words, y: words.y + words.h * 0.48, h: words.h * 0.52 }, { ph: "besidePicture", size: 18, lineHeight: 1.45 });
    },
  },
  // Full vertical strips
  {
    id: "picture-strips",
    group: "strips",
    background: "light",
    draw: (m) => {
      for (let index = 0; index < 3; index++) m.holder(`picture-${index + 1}`, m.tall ? m.at(0, index * 122, 640, 116) : m.at(index * 215.3, 0, 209.3, 360));
      m.shape("band", m.tall ? m.at(0, 148, 640, 64) : m.at(0, 140, 640, 76), "dark", { opacity: 0.88 });
      m.text("title", m.tall ? m.at(40, 152, 560, 56) : m.at(40, 146, 560, 64), { ph: "titleOverThree", size: 40, heading: true, color: "onDark", valign: "middle" });
    },
  },
  {
    id: "side-strip",
    group: "strips",
    background: "light",
    draw: (m) => {
      if (m.tall) {
        m.shape("strip", m.at(0, 0, 640, 56), "dark");
        m.text("kicker", m.at(40, 16, 560, 24), { ph: "sectionName", size: 16, bold: true, color: "accent", spacing: 1.9, valign: "middle" });
        m.text("title", m.at(48, 100, 544, 56), { ph: "title", size: 40, heading: true });
        m.text("body", m.at(48, 164, 544, 150), { ph: "slideWords", size: 19, lineHeight: 1.5 });
        return;
      }
      m.shape("strip", m.at(0, 0, 110, 360), "dark");
      const strip = m.at(0, 0, 110, 360);
      const long = strip.h - 80 * m.u;
      // Written up the strip: a box as long as the strip, turned a quarter.
      m.text("kicker", { x: strip.x + strip.w / 2 - long / 2, y: strip.y + strip.h / 2 - 14 * m.u, w: long, h: 28 * m.u }, { ph: "sectionName", size: 16, bold: true, color: "accent", spacing: 1.9, valign: "middle", rotate: -90 });
      m.text("title", m.at(162, 100, 430, 64), { ph: "title", size: 40, heading: true, valign: "bottom" });
      m.text("body", m.at(162, 172, 430, 120), { ph: "slideWords", size: 19, lineHeight: 1.5 });
    },
  },
  {
    id: "colour-columns",
    group: "strips",
    background: "light",
    draw: (m) => {
      FOUR.forEach((fill, index) => {
        const strip = m.tall ? m.at(0, index * 90, 640, 90) : m.at(index * 160, 0, 160, 360);
        m.shape(`strip-${index + 1}`, strip, fill);
        const numberColor: Color = index === 2 ? "dark" : index === 3 ? "onLight" : "accent";
        if (m.tall) {
          m.text(`number-${index + 1}`, m.at(40, index * 90 + 18, 60, 54), { value: String(index + 1), size: 40, heading: true, color: numberColor, valign: "middle" });
          m.text(`point-${index + 1}`, m.at(120, index * 90 + 16, 480, 28), { ph: "point", size: 18, bold: true, color: onFill(fill) });
          m.text(`line-${index + 1}`, m.at(120, index * 90 + 46, 480, 30), { ph: "pointLine", size: 14, color: onFill(fill) });
        } else {
          const x = index * 160 + 20;
          m.text(`number-${index + 1}`, m.at(x, 186, 120, 54), { value: String(index + 1), size: 40, heading: true, color: numberColor, valign: "bottom" });
          m.text(`point-${index + 1}`, m.at(x, 246, 120, 28), { ph: "point", size: 18, bold: true, color: onFill(fill) });
          m.text(`line-${index + 1}`, m.at(x, 276, 120, 50), { ph: "pointLine", size: 14, color: onFill(fill) });
        }
      });
    },
  },
  {
    id: "picture-strip",
    group: "strips",
    background: "light",
    draw: (m) => {
      m.holder("picture", m.tall ? m.at(0, 0, 640, 150) : m.at(410, 0, 230, 360));
      m.shape("rule", m.tall ? m.at(0, 150, 640, 8) : m.at(396, 0, 14, 360), "accent");
      const words = m.tall ? m.at(48, 180, 544, 150) : m.at(48, 90, 320, 190);
      m.text("kicker", { ...words, h: 24 * m.u }, { ph: "kicker", size: 14, bold: true, color: "accent", spacing: 1.7 });
      m.text("title", { ...words, y: words.y + 30 * m.u, h: words.h * 0.38 }, { ph: "title", size: 40, heading: true });
      m.text("body", { ...words, y: words.y + 36 * m.u + words.h * 0.38, h: words.h * 0.45 }, { ph: "aFewWords", size: 18, lineHeight: 1.5 });
    },
  },
  {
    id: "agenda-strips",
    group: "strips",
    background: "light",
    draw: (m) => {
      for (let index = 0; index < 5; index++) {
        const now = index === 2;
        const fill: Color = now ? "accent" : "dark";
        const strip = m.tall ? m.at(0, index * 72.6, 640, 69.6) : m.at(index * 128.6, 0, 125.6, 360);
        m.shape(`strip-${index + 1}`, strip, fill);
        const pad = 14 * m.u;
        if (m.tall) {
          m.text(`time-${index + 1}`, { x: strip.x + 40 * m.u, y: strip.y, w: 100 * m.u, h: strip.h }, { ph: "time", size: 20, bold: true, color: now ? "onLight" : "accent", valign: "middle" });
          m.text(`item-${index + 1}`, { x: strip.x + 150 * m.u, y: strip.y, w: strip.w - 190 * m.u, h: strip.h }, { ph: now ? "now" : "item", size: 16, color: onFill(fill), valign: "middle" });
        } else {
          m.text(`time-${index + 1}`, { x: strip.x + pad, y: strip.y + 30 * m.u, w: strip.w - pad * 2, h: 28 * m.u }, { ph: "time", size: 20, bold: true, color: now ? "onLight" : "accent" });
          m.text(`item-${index + 1}`, { x: strip.x + pad, y: strip.y + 64 * m.u, w: strip.w - pad * 2, h: strip.h - 94 * m.u }, { ph: now ? "now" : "item", size: 16, color: onFill(fill) });
        }
      }
    },
  },
  {
    id: "team-strips",
    group: "strips",
    background: "light",
    draw: (m) => {
      for (let index = 0; index < 4; index++) {
        const strip = m.tall ? m.at((index % 2) * 323, Math.floor(index / 2) * 183, 317, 177) : m.at(index * 161.5, 0, 155.5, 360);
        m.holder(`photo-${index + 1}`, strip);
        const band = { ...strip, y: strip.y + strip.h - 70 * m.u, h: 70 * m.u };
        m.shape(`band-${index + 1}`, band, "dark");
        const pad = 14 * m.u;
        m.text(`name-${index + 1}`, { x: band.x + pad, y: band.y + 8 * m.u, w: band.w - pad * 2, h: 26 * m.u }, { ph: "personName", size: 15, bold: true, color: "onDark" });
        m.text(`role-${index + 1}`, { x: band.x + pad, y: band.y + 34 * m.u, w: band.w - pad * 2, h: 26 * m.u }, { ph: "personRole", size: 15, color: "onDark" });
      }
    },
  },
  {
    id: "colour-bars",
    group: "strips",
    background: "light",
    draw: (m) => {
      FOUR.forEach((fill, index) => m.shape(`bar-${index + 1}`, m.tall ? m.at(0, index * 14, 640, 14) : m.at(index * 28, 0, 28, 360), fill));
      const left = m.tall ? 48 : 170;
      m.text("number", m.at(left, 96, 400, 92), { value: "03", size: 80, heading: true, opacity: 0.2, valign: "bottom" });
      m.text("title", m.at(left, 190, 640 - left - 48, 70), { ph: "sectionName", size: 46, heading: true });
    },
  },
  {
    id: "scripture-strip",
    group: "strips",
    background: "dark",
    draw: (m) => {
      if (m.tall) {
        m.shape("strip", m.at(0, 0, 640, 64), "accent");
        m.text("reference", m.at(40, 12, 560, 40), { ph: "reference", size: 30, heading: true, valign: "middle" });
        m.text("verses", m.at(48, 96, 544, 240), { ph: "verses", size: 25, color: "onDark", lineHeight: 1.5, valign: "middle" });
        return;
      }
      const strip = m.at(0, 0, 150, 360);
      m.shape("strip", strip, "accent");
      const long = strip.h - 80 * m.u;
      m.text("reference", { x: strip.x + strip.w / 2 - long / 2, y: strip.y + strip.h / 2 - 22 * m.u, w: long, h: 44 * m.u }, { ph: "reference", size: 30, heading: true, valign: "middle", rotate: -90 });
      m.text("verses", m.at(190, 60, 400, 240), { ph: "verses", size: 25, color: "onDark", lineHeight: 1.5, valign: "middle" });
    },
  },
];

/** A page template, for the picker: its id (its name and use are `slidesApp.templates.<id>`), its group, how many slides it adds. */
export interface DeckTemplate {
  id: string;
  group: DeckTemplateGroup;
  slides: number;
}

export const DECK_TEMPLATES: DeckTemplate[] = TEMPLATES.map((one) => ({ id: one.id, group: one.group, slides: one.slides ?? 1 }));

/** Without the app's words, a placeholder is its key. */
const fallbackWords = (key: string, values?: Record<string, string | number>) => (values ? `${key} ${Object.values(values).join(" ")}` : key);

/** A template's slides, made for a deck: its size, its look, its language's words. An unknown template gives none. */
export function deckTemplateSlides(id: string, input: DeckTemplateInput = {}): DeckSlide[] {
  const template = TEMPLATES.find((one) => one.id === id);
  if (!template) return [];
  const size = input.size ?? DECK_DEFAULT_SIZE;
  const look = input.look ?? DECK_TEMPLATE_DEFAULT_LOOK;
  const words = input.words ?? fallbackWords;
  return Array.from({ length: template.slides ?? 1 }, (_, index) => {
    const maker = new Maker(size, look, words);
    template.draw(maker, index);
    return newDeckSlide({ layout: template.id, background: { color: look.colors[template.background], fit: "cover" }, elements: maker.elements });
  });
}

type Picture = Extract<DeckElement, { kind: "picture" }>;
type Video = Extract<DeckElement, { kind: "video" }>;
type YouTube = Extract<DeckElement, { kind: "youtube" }>;

/**
 * A picture or a video put in a template's place for one (issue #680): where
 * it was, cut to its outline (round, an arch), keeping its id and slot so the
 * slide can still be laid out again. A video's place also takes a YouTube
 * video (issue #688).
 */
export function deckFillHolder(holder: Shape, file: { id: string; kind: "picture" | "video" } | { youtube: string; start?: number }): Picture | Video | YouTube {
  const { id, x, y, w, h, rotate, opacity, flip, group, slot } = holder;
  const placed = { id, x, y, w, h, ...(rotate ? { rotate } : {}), ...(opacity !== undefined ? { opacity } : {}), ...(flip ? { flip } : {}), ...(group ? { group } : {}), ...(slot ? { slot } : {}) };
  if ("youtube" in file) return { ...placed, kind: "youtube", video: file.youtube, ...(file.start ? { start: file.start } : {}), loop: false, muted: false };
  if (file.kind === "video") return { ...placed, kind: "video", file: file.id, fit: "cover", loop: false, muted: false };
  return {
    ...placed,
    kind: "picture",
    file: file.id,
    fit: "cover",
    ...(holder.shape === "ellipse" ? { round: true } : {}),
    ...(holder.radius ? { radius: holder.radius } : {}),
    ...(holder.shape === "path" && holder.path && holder.pathBox ? { path: holder.path, pathBox: holder.pathBox } : {}),
  };
}

/** How a deck's slides follow a new size: laid out again (a template's slide follows its template, others are scaled and centred) or each scaled to fit as it is. */
export type DeckFitMode = "layout" | "scale";

/**
 * A deck's slides for a new size (issue #680). Scaled, every slide keeps its
 * look, made smaller or larger to fit and centred, with bands of its
 * background. Laid out again, a slide made from a template is drawn again for
 * the new size and what it holds moved into its new places, slot by slot -
 * words, pictures, colours kept; a part that was deleted stays deleted, and
 * anything added stays, scaled and centred.
 */
export function deckFitSlides(slides: DeckSlide[], from: { width: number; height: number }, to: { width: number; height: number }, mode: DeckFitMode): DeckSlide[] {
  return slides.map((slide) => {
    const template = mode === "layout" && slide.layout ? TEMPLATES.find((one) => one.id === slide.layout) : undefined;
    if (!template || !slide.elements.some((element) => element.slot)) return { ...slide, elements: slide.elements.map((element) => scaledElement(element, from, to)) };
    // Drawn at both sizes: the new places, and how much each part's text grows.
    const draw = (size: { width: number; height: number }) => {
      const maker = new Maker(size, DECK_TEMPLATE_DEFAULT_LOOK, fallbackWords);
      template.draw(maker, 0);
      return new Map(maker.elements.map((element) => [element.slot!, element]));
    };
    const before = draw(from);
    const after = draw(to);
    const elements: DeckElement[] = [];
    const used = new Set<string>();
    for (const [slot, fresh] of after) {
      const old = slide.elements.find((element) => element.slot === slot);
      if (!old) continue;
      used.add(old.id);
      elements.push(movedElement(old, fresh, before.get(slot)));
    }
    for (const element of slide.elements) if (!used.has(element.id)) elements.push(scaledElement(element, from, to));
    // In the order they were stacked.
    const order = new Map(slide.elements.map((element, index) => [element.id, index]));
    elements.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return { ...slide, elements };
  });
}

/** A template's part moved to its new place: its geometry the new drawing's, its text grown as the template's grew. */
function movedElement(old: DeckElement, fresh: DeckElement, before: DeckElement | undefined): DeckElement {
  const place = { x: fresh.x, y: fresh.y, w: fresh.w, h: fresh.h };
  const ratio = before && before.kind === "text" && fresh.kind === "text" && before.size > 0 ? fresh.size / before.size : null;
  if (old.kind === "text") {
    const grow = ratio ?? 1;
    return { ...old, ...place, size: round(old.size * grow), ...(old.letterSpacing ? { letterSpacing: round(old.letterSpacing * grow) } : {}), paragraphs: old.paragraphs.map((paragraph) => scaledParagraph(paragraph, grow)) };
  }
  if (old.kind === "shape" && fresh.kind === "shape") {
    return { ...old, ...place, ...(fresh.path ? { path: fresh.path, pathBox: fresh.pathBox } : {}), ...(old.radius !== undefined && fresh.radius !== undefined ? { radius: fresh.radius } : {}), ...(old.strokeWidth !== undefined && fresh.strokeWidth !== undefined ? { strokeWidth: fresh.strokeWidth } : {}) };
  }
  if (old.kind === "picture" && fresh.kind === "shape") {
    return { ...old, ...place, ...(old.path && fresh.path ? { path: fresh.path, pathBox: fresh.pathBox } : {}), ...(old.radius !== undefined && fresh.radius !== undefined ? { radius: fresh.radius } : {}) };
  }
  return { ...old, ...place };
}

/** An element made smaller or larger with the whole slide, centred in the new one. */
function scaledElement(element: DeckElement, from: { width: number; height: number }, to: { width: number; height: number }): DeckElement {
  const scale = Math.min(to.width / from.width, to.height / from.height);
  const dx = (to.width - from.width * scale) / 2;
  const dy = (to.height - from.height * scale) / 2;
  const { shadow } = element;
  const place = {
    x: round(element.x * scale + dx),
    y: round(element.y * scale + dy),
    w: round(element.w * scale),
    h: round(element.h * scale),
    ...(shadow ? { shadow: { ...shadow, x: round(shadow.x * scale), y: round(shadow.y * scale), blur: Math.min(500, round(shadow.blur * scale)) } } : {}),
  };
  switch (element.kind) {
    case "text":
      return { ...element, ...place, size: round(element.size * scale), ...(element.letterSpacing ? { letterSpacing: round(element.letterSpacing * scale) } : {}), paragraphs: element.paragraphs.map((paragraph) => scaledParagraph(paragraph, scale)) };
    case "passage":
      return { ...element, ...place, size: round(element.size * scale) };
    case "shape":
      return { ...element, ...place, ...(element.strokeWidth !== undefined ? { strokeWidth: round(element.strokeWidth * scale) } : {}), ...(element.radius !== undefined ? { radius: round(element.radius * scale) } : {}) };
    case "widget":
      return { ...element, ...place, ...(element.size !== undefined ? { size: round(element.size * scale) } : {}), ...(element.radius !== undefined ? { radius: round(element.radius * scale) } : {}) };
    case "picture":
      return { ...element, ...place, ...(element.radius !== undefined ? { radius: round(element.radius * scale) } : {}) };
    default:
      return { ...element, ...place };
  }
}

function scaledParagraph(paragraph: DeckParagraph, scale: number): DeckParagraph {
  if (scale === 1) return paragraph;
  return {
    ...paragraph,
    ...(paragraph.indent !== undefined ? { indent: round(paragraph.indent * scale) } : {}),
    ...(paragraph.firstLine !== undefined ? { firstLine: round(paragraph.firstLine * scale) } : {}),
    ...(paragraph.tabs ? { tabs: paragraph.tabs.map((tab) => ({ ...tab, at: round(tab.at * scale) })) } : {}),
    ...(paragraph.tabEvery !== undefined ? { tabEvery: Math.max(1, round(paragraph.tabEvery * scale)) } : {}),
    ...(paragraph.lineExact !== undefined ? { lineExact: Math.max(1, round(paragraph.lineExact * scale)) } : {}),
    ...(paragraph.spaceBefore !== undefined ? { spaceBefore: round(paragraph.spaceBefore * scale) } : {}),
    ...(paragraph.spaceAfter !== undefined ? { spaceAfter: round(paragraph.spaceAfter * scale) } : {}),
    runs: paragraph.runs.map((run) => ({ ...run, ...(run.size !== undefined ? { size: Math.max(1, round(run.size * scale)) } : {}), ...(run.letterSpacing !== undefined ? { letterSpacing: round(run.letterSpacing * scale) } : {}) })),
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The slide sizes offered (issue #680): wide by default, standard, and a few others a custom size starts from. */
export const DECK_SIZES = {
  wide: { width: 1920, height: 1080 },
  standard: { width: 1440, height: 1080 },
} as const;
export const DECK_SIZE_RATIOS: { label: string; width: number; height: number }[] = [
  { label: "16:10", width: 1920, height: 1200 },
  { label: "21:9", width: 2560, height: 1080 },
  { label: "32:9", width: 3840, height: 1080 },
  { label: "9:16", width: 1080, height: 1920 },
  { label: "1:1", width: 1080, height: 1080 },
];

/**
 * A quiz on its own in a set (issue #709), as a deck of one Quiz slide in
 * `look`: its ids made from the item's, so every screen and the console cut
 * it into the same slides.
 */
export function setItemQuizDocument(quizId: string, itemId: string, look?: DeckTemplateLook): DeckDocument {
  const key = itemId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30) || "quiz";
  const slide = deckQuizSlide(quizId, { size: DECK_DEFAULT_SIZE, look });
  return {
    ...emptyDeckDocument(),
    slides: [{ ...slide, id: `${ID_PREFIXES.slide}${key}`, elements: slide.elements.map((element) => ({ ...element, id: `${ID_PREFIXES.slideElement}${key}_${element.kind}` })) }],
  };
}

/**
 * A Quiz slide (issue #649): the quiz it shows, laid out with its parts -
 * the question across the top, its time and how to join beside it, the
 * choices below - in the deck's look. Each part is an element like any
 * other, moved, resized and coloured in the editor; what they show comes
 * from the quiz, a question a step.
 */
export function deckQuizSlide(quizId: string, input: Pick<DeckTemplateInput, "size" | "look"> = {}): DeckSlide {
  const { width: W, height: H } = input.size ?? DECK_DEFAULT_SIZE;
  const look = input.look ?? DECK_TEMPLATE_DEFAULT_LOOK;
  const tall = H > W;
  const u = Math.min(W / 1920, H / 1080);
  const at = (x: number, y: number, w: number, h: number) => ({ id: generateId(ID_PREFIXES.slideElement), x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
  const side = 150 * u;
  const join = tall ? { w: W * 0.3, h: W * 0.36 } : { w: 210 * u, h: 250 * u };
  const top = tall ? H * 0.04 : H * 0.05;
  // Wide: the question across the top beside its time and the join code, its media below it, the choices at the foot
  // (they take the media's place when a question has none). Tall: the same, stacked.
  const question = tall ? at(W * 0.05, top, W * 0.9, H * 0.16) : at(W * 0.05, top, W * 0.9 - join.w - side - 80 * u, join.h);
  const countdown = tall ? at(W * 0.05, top + H * 0.17, side, side) : at(W * 0.95 - join.w - side - 40 * u, top + (join.h - side) / 2, side, side);
  const joinBox = tall ? at(W * 0.95 - join.w, top + H * 0.17, join.w, join.h) : at(W * 0.95 - join.w, top, join.w, join.h);
  const mediaTop = tall ? H * 0.38 : top + join.h + 30 * u;
  const choicesTop = tall ? H * 0.62 : H * 0.62;
  const elements = [
    { ...question, kind: "question", font: look.fonts.heading, size: Math.round(64 * u), color: look.colors.onDark, align: "left", valign: "middle", bold: true },
    { ...countdown, kind: "countdown", font: look.fonts.heading, size: Math.round(60 * u), color: look.colors.onDark, fill: look.colors.mid },
    { ...joinBox, kind: "join", color: look.colors.onDark, fill: look.colors.mid },
    { ...at(W * 0.2, mediaTop, W * 0.6, choicesTop - mediaTop - 30 * u), kind: "media", radius: Math.round(16 * u) },
    { ...at(W * 0.05, choicesTop, W * 0.9, H * 0.96 - choicesTop), kind: "choices", font: look.fonts.body, size: Math.round(44 * u), color: "#ffffff", radius: Math.round(16 * u), gap: Math.round(24 * u) },
  ] as unknown as DeckElement[];
  return newDeckSlide({ background: { color: look.colors.dark, fit: "cover" }, elements, quiz: { quizId } });
}
