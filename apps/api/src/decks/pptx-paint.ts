import type { DeckGradient, DeckLineEnd, DeckShadow } from "@oneverse/core";
import { allOf, childOf, elementsOf, type XmlNode } from "./office-xml.js";
import type { PptxPart } from "./pptx-parts.js";

/** Points: what every length here is in, unless it says otherwise. */
export const EMU_PER_POINT = 12700;

export interface PptxColor {
  /** `#rrggbb`. */
  color: string;
  /** How much of it shows, 0 to 1. */
  alpha: number;
}

/** A theme's looks, which shapes name by number: a style's node, and the part its pictures are found from. */
export interface PptxStyles {
  part: PptxPart | null;
  fills: XmlNode[];
  lines: XmlNode[];
  effects: XmlNode[];
  backgrounds: XmlNode[];
}

/** What colours and paints are worked out with: where they're written, the scheme's colours as that part calls them, and the theme's styles. */
export interface PaintContext {
  part: PptxPart | null;
  colors: Readonly<Record<string, string>>;
  styles: PptxStyles;
  /** The colour a style is given by the shape that takes it (`phClr`). */
  given?: PptxColor;
  /** The fill of the group it's in (`a:grpFill`). */
  group?: PptxFill;
}

// Colours ------------------------------------------------------------------

/** CSS's colours by name, which PowerPoint's are too ("dk", "lt" and "med" for dark, light and medium). */
const NAMED =
  "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32".split(
    " ",
  );
function named(name: string): string | undefined {
  const usual = name.replace(/^dk/, "dark").replace(/^lt/, "light").replace(/^med(?!ium)/, "medium").replace(/grey/i, "gray").toLowerCase();
  const at = NAMED.indexOf(usual);
  return at >= 0 && at % 2 === 0 ? NAMED[at + 1] : undefined;
}

type Three = [number, number, number];
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const byte = (value: number) => Math.round(clamp(value) * 255).toString(16).padStart(2, "0");
/** An sRGB part as light, and back: PowerPoint's tints and shades are worked out in light. */
const toLight = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const fromLight = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

function toHsl([r, g, b]: Three): Three {
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
  const light = (high + low) / 2;
  const spread = high - low;
  if (!spread) return [0, 0, light];
  const hue = high === r ? ((g - b) / spread + 6) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return [hue / 6, spread / (1 - Math.abs(2 * light - 1)), light];
}
function fromHsl([hue, saturation, light]: Three): Three {
  const spread = (1 - Math.abs(2 * light - 1)) * saturation;
  const part = (at: number) => {
    const turn = (at + hue * 12) % 12;
    return light - (spread / 2) * Math.max(-1, Math.min(turn - 3, 9 - turn, 1));
  };
  return [part(0), part(8), part(4)];
}

const COLOR = /^a:(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/;

/** The colour written in a node (a fill, a style's reference…), or that a colour's own node is, with what's done to it. */
export function pptxColor(holder: XmlNode | undefined, context: PaintContext): PptxColor | undefined {
  const node = holder && COLOR.test(holder.name) ? holder : elementsOf(holder).find((one) => COLOR.test(one.name));
  if (!node) return undefined;
  const { attrs } = node;
  const share = (name: string) => shareOf(attrs[name]) ?? 0;
  const kind = node.name.slice(2);
  const given = kind === "schemeClr" && attrs.val === "phClr" ? context.given : undefined;
  let rgb: Three | undefined;
  if (kind === "scrgbClr") rgb = [share("r"), share("g"), share("b")].map((part) => clamp(fromLight(part))) as Three;
  else if (kind === "hslClr") rgb = fromHsl([(Number(attrs.hue) || 0) / 21600000, clamp(share("sat")), clamp(share("lum"))]);
  else {
    const hex = kind === "schemeClr" ? (given?.color.slice(1) ?? context.colors[attrs.val ?? ""]) : kind === "prstClr" ? named(attrs.val ?? "") : kind === "sysClr" ? (attrs.lastClr ?? (/text|frame/i.test(attrs.val ?? "") ? "000000" : "ffffff")) : attrs.val;
    if (hex && /^[0-9a-f]{6}$/i.test(hex)) rgb = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as Three;
  }
  if (!rgb) return undefined;
  let alpha = given?.alpha ?? 1;
  for (const change of elementsOf(node)) {
    const by = shareOf(change.attrs.val) ?? 0;
    const each = (to: (part: number) => number) => (rgb = rgb!.map((part) => clamp(to(part))) as Three);
    const hsl = (to: (hsl: Three) => Three) => {
      const [hue, saturation, light] = to(toHsl(rgb!));
      rgb = fromHsl([((hue % 1) + 1) % 1, clamp(saturation), clamp(light)]);
    };
    switch (change.name.slice(2)) {
      case "alpha": alpha = by; break;
      case "alphaMod": alpha *= by; break;
      case "alphaOff": alpha += by; break;
      case "tint": each((part) => fromLight(1 - (1 - toLight(part)) * by)); break;
      case "shade": each((part) => fromLight(toLight(part) * by)); break;
      // Round a tint or a shade, they make it one of the colour as it's written, not of its light.
      case "gamma": each(fromLight); break;
      case "invGamma": each(toLight); break;
      case "lumMod": hsl(([h, s, l]) => [h, s, l * by]); break;
      case "lumOff": hsl(([h, s, l]) => [h, s, l + by]); break;
      case "lum": hsl(([h, s]) => [h, s, by]); break;
      case "satMod": hsl(([h, s, l]) => [h, s * by, l]); break;
      case "satOff": hsl(([h, s, l]) => [h, s + by, l]); break;
      case "sat": hsl(([h, , l]) => [h, by, l]); break;
      case "hueMod": hsl(([h, s, l]) => [h * by, s, l]); break;
      case "hueOff": hsl(([h, s, l]) => [h + (Number(change.attrs.val) || 0) / 21600000, s, l]); break;
      case "hue": hsl(([, s, l]) => [(Number(change.attrs.val) || 0) / 21600000, s, l]); break;
      case "comp": hsl(([h, s, l]) => [h + 0.5, s, l]); break;
      case "inv": each((part) => fromLight(1 - toLight(part))); break;
      case "gray": {
        const gray = 0.2126 * toLight(rgb[0]) + 0.7152 * toLight(rgb[1]) + 0.0722 * toLight(rgb[2]);
        each(() => fromLight(gray));
        break;
      }
    }
  }
  return { color: `#${rgb.map(byte).join("")}`, alpha: Math.round(clamp(alpha) * 1000) / 1000 };
}

/** A share as OOXML writes one: 100000 for the whole, or "100%". */
export function shareOf(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const said = value.trim().endsWith("%") ? parseFloat(value) / 100 : Number(value) / 100000;
  return Number.isFinite(said) ? said : undefined;
}

// Fills --------------------------------------------------------------------

export type PptxFill =
  | { kind: "none" }
  | { kind: "solid"; color: PptxColor }
  | { kind: "gradient"; gradient: DeckGradient }
  /** A picture by its name in the package (null when it's only linked to, or gone), the part of it shown, and how much of it shows. */
  | { kind: "picture"; ref: string | null; crop?: PptxCrop; alpha: number };
/** How much of a picture is cut off each side, as a share of it; below 0 it leaves room. */
export interface PptxCrop {
  l: number;
  t: number;
  r: number;
  b: number;
}

const FILL = /^a:(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)$/;
export const fillNode = (holder: XmlNode | undefined) => elementsOf(holder).find((one) => FILL.test(one.name));

/** The fill written in a shape's properties, a line or a run; undefined when it says none. `size` is of what's filled, in any unit: a slanted gradient follows its shape. */
export function pptxFill(holder: XmlNode | undefined, context: PaintContext, size?: { width: number; height: number }): PptxFill | undefined {
  const node = holder && FILL.test(holder.name) ? holder : fillNode(holder);
  switch (node?.name) {
    case "a:noFill":
      return { kind: "none" };
    case "a:solidFill": {
      const color = pptxColor(node, context);
      return color && { kind: "solid", color };
    }
    case "a:pattFill": {
      // Drawn in one colour: the two as the pattern mixes them.
      const [front, back] = [pptxColor(childOf(node, "a:fgClr"), context), pptxColor(childOf(node, "a:bgClr"), context)];
      const color = front && back ? mixed(back, front, inkOf(node!.attrs.prst)) : (front ?? back);
      return color && { kind: "solid", color };
    }
    case "a:gradFill":
      return gradientFill(node, context, size);
    case "a:blipFill":
      return pictureFill(node, context);
    case "a:grpFill":
      return context.group ?? { kind: "none" };
    default:
      return undefined;
  }
}

/** How much of a pattern is its lines or dots: `pct25` a quarter; the rest about what they look like. */
function inkOf(pattern = ""): number {
  const percent = /^pct(\d+)$/.exec(pattern)?.[1];
  if (percent) return Number(percent) / 100;
  return /^(dk|wd|solid|narVert|narHorz)/.test(pattern) ? 0.5 : /^(lt|dot|dash|smGrid|lgGrid)/.test(pattern) ? 0.25 : 0.4;
}
function mixed(under: PptxColor, over: PptxColor, share: number): PptxColor {
  const part = (color: PptxColor, at: number) => parseInt(color.color.slice(at, at + 2), 16) / 255;
  return { color: `#${[1, 3, 5].map((at) => byte(part(under, at) * (1 - share) + part(over, at) * share)).join("")}`, alpha: under.alpha * (1 - share) + over.alpha * share };
}

function gradientFill(node: XmlNode, context: PaintContext, size?: { width: number; height: number }): PptxFill | undefined {
  const stops = elementsOf(childOf(node, "a:gsLst"))
    .flatMap((stop) => {
      const color = pptxColor(stop, context);
      return color ? [{ at: Math.round(clamp(shareOf(stop.attrs.pos) ?? 0) * 1000) / 1000, ...color }] : [];
    })
    .sort((a, b) => a.at - b.at);
  if (!stops.length) return undefined;
  if (stops.length === 1 || stops.every((one) => one.color === stops[0]!.color && one.alpha === stops[0]!.alpha)) return { kind: "solid", color: { color: stops[0]!.color, alpha: stops[0]!.alpha } };
  const kept = fewer(stops).map(({ at, color, alpha }) => ({ at, color, ...(alpha < 1 ? { alpha } : {}) }));
  if (childOf(node, "a:path")) return { kind: "gradient", gradient: { kind: "radial", angle: 180, stops: kept } };
  const line = childOf(node, "a:lin");
  let angle = (Number(line?.attrs.ang) || 0) / 60000;
  if (size && size.width > 0 && size.height > 0 && /^(1|true)$/.test(line?.attrs.scaled ?? "")) {
    // Slanted with its shape: what's at 45 degrees runs from corner to corner.
    const turn = (angle * Math.PI) / 180;
    angle = (Math.atan2(size.width * Math.sin(turn), size.height * Math.cos(turn)) * 180) / Math.PI;
  }
  return { kind: "gradient", gradient: { kind: "linear", angle: Math.round(((((angle + 90) % 360) + 360) % 360) * 10) / 10, stops: kept } };
}

/** At most ten stops, the ends among them. */
const fewer = <T>(stops: T[]): T[] => (stops.length <= 10 ? stops : Array.from({ length: 10 }, (_, index) => stops[Math.round((index * (stops.length - 1)) / 9)]!));

/** A picture's fill (`a:blipFill`, `p:blipFill`): which, what's cut off it, and how much of it shows. */
export function pictureFill(node: XmlNode, context: PaintContext): PptxFill & { kind: "picture" } {
  const blip = childOf(node, "a:blip");
  const rel = blip?.attrs["r:embed"] ? context.part?.rels.get(blip.attrs["r:embed"]) : undefined;
  const side = (rect: XmlNode | undefined, name: string) => shareOf(rect?.attrs[name]) ?? 0;
  const cut = childOf(node, "a:srcRect");
  // Room around it (or over its shape's edges) is a crop that leaves room, in shares of the picture as it's drawn.
  const room = childOf(childOf(node, "a:stretch"), "a:fillRect");
  const [across, down] = [1 - side(room, "l") - side(room, "r"), 1 - side(room, "t") - side(room, "b")];
  const of = (name: "l" | "t" | "r" | "b") => {
    const [own, other, whole] = name === "l" || name === "r" ? [side(cut, "l"), side(cut, "r"), across] : [side(cut, "t"), side(cut, "b"), down];
    return side(cut, name) - (whole > 0.01 ? (side(room, name) / whole) * (1 - own - other) : 0);
  };
  const crop = pptxCrop({ l: of("l"), t: of("t"), r: of("r"), b: of("b") });
  return { kind: "picture", ref: rel && !rel.outside ? rel.target : null, ...(crop ? { crop } : {}), alpha: shareOf(childOf(blip, "a:alphaModFix")?.attrs.amt) ?? 1 };
}

/** The part of a picture shown, as a deck holds it; none when it's whole. */
export function pptxCrop(cut: PptxCrop): PptxCrop | undefined {
  const side = (value: number) => Math.max(-1, Math.min(0.99, Math.round(value * 10000) / 10000)) || 0;
  const crop = { l: side(cut.l), t: side(cut.t), r: side(cut.r), b: side(cut.b) };
  // Cut away entirely, it shows nothing to place: left whole.
  if (crop.l + crop.r >= 0.99 || crop.t + crop.b >= 0.99) return undefined;
  return crop.l || crop.t || crop.r || crop.b ? crop : undefined;
}

// Lines --------------------------------------------------------------------

export interface PptxLine {
  color: PptxColor;
  /** In points. */
  width: number;
  dash?: "dash" | "dot";
  start?: DeckLineEnd;
  end?: DeckLineEnd;
}

/**
 * A line from what says something of it, nearest first: a shape's own `a:ln`, those it takes after, its theme's. One
 * nothing gives a paint isn't drawn, whatever its width: Keynote writes every text box so.
 */
export function pptxLine(lines: (XmlNode | undefined)[], context: PaintContext, given?: { node: XmlNode | undefined; context: PaintContext }): PptxLine | undefined {
  const all = [...lines, given?.node].filter((one): one is XmlNode => !!one);
  const painted = all.find((one) => fillNode(one));
  if (!painted) return undefined;
  const fill = pptxFill(painted, painted === given?.node ? given.context : context);
  const color = fill?.kind === "solid" ? fill.color : fill?.kind === "gradient" ? { color: solidOf(fill.gradient), alpha: 1 } : undefined;
  if (!color || color.alpha <= 0) return undefined;
  const say = <T>(read: (line: XmlNode) => T | undefined) => {
    for (const line of all) {
      const said = read(line);
      if (said !== undefined) return said;
    }
    return undefined;
  };
  const width = say((line) => (line.attrs.w === undefined ? undefined : Number(line.attrs.w) || 0)) ?? 9525;
  if (width < 0) return undefined;
  const dash = say((line) => (childOf(line, "a:custDash") ? "dash" : childOf(line, "a:prstDash")?.attrs.val)) ?? "solid";
  const [start, end] = (["a:headEnd", "a:tailEnd"] as const).map((name) => say((line) => (childOf(line, name) ? { end: lineEnd(childOf(line, name)!) } : undefined))?.end);
  return { color, width: width / EMU_PER_POINT, ...(dash === "solid" ? {} : { dash: /^(sysDot|dot)$/.test(dash) ? ("dot" as const) : ("dash" as const) }), ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

const END_SIZES: Record<string, DeckLineEnd["width"]> = { sm: "small", med: "medium", lg: "large" };

/** An arrowhead (or other mark) at a line's end; none for a plain one. */
function lineEnd({ attrs }: XmlNode): DeckLineEnd | undefined {
  if (!["arrow", "triangle", "stealth", "diamond", "oval"].includes(attrs.type ?? "")) return undefined;
  return { kind: attrs.type as DeckLineEnd["kind"], width: END_SIZES[attrs.w ?? ""] ?? "medium", length: END_SIZES[attrs.len ?? ""] ?? "medium" };
}

/** The colour standing for a gradient where one colour is needed (the editor's swatch): its first stop that shows. */
export const solidOf = (gradient: DeckGradient): string => (gradient.stops.find((stop) => (stop.alpha ?? 1) > 0) ?? gradient.stops[0]!).color;

// Styles -------------------------------------------------------------------

/** A style a shape names (`a:fillRef`, `a:lnRef`, `a:effectRef`), and what to work it out with: the theme's pictures, the shape's colour. */
export function styleOf(ref: XmlNode | undefined, kind: "fills" | "lines" | "effects", context: PaintContext): { node: XmlNode | undefined; context: PaintContext } {
  const { styles } = context;
  const number = Number(ref?.attrs.idx) || 0;
  // From 1001 on, one of the theme's backgrounds.
  const node = number > 1000 ? styles.backgrounds[number - 1001] : number > 0 ? styles[kind][number - 1] : undefined;
  return { node, context: { ...context, part: styles.part, given: pptxColor(ref, context) } };
}

// Shadows ------------------------------------------------------------------

/** What's behind a shape: its shadow, from its effects (`a:effectLst`), in points; it turns with the shape when `turns`. */
export interface PptxShadow {
  color: PptxColor;
  blur: number;
  x: number;
  y: number;
  turns: boolean;
}

/** The effects a shape's (or run's) properties say, even none. */
export const effectsOf = (properties: XmlNode | undefined) => childOf(properties, "a:effectLst") ?? childOf(properties, "a:effectDag");

export function pptxShadow(effects: XmlNode | undefined, context: PaintContext): PptxShadow | undefined {
  const shadow = effects && [...allOf(effects, "a:outerShdw"), ...allOf(effects, "a:prstShdw")][0];
  const color = pptxColor(shadow, context);
  if (!shadow || !color || color.alpha <= 0) return undefined;
  const { attrs } = shadow;
  const angle = ((Number(attrs.dir) || 0) / 60000) * (Math.PI / 180);
  const far = (Number(attrs.dist) || 0) / EMU_PER_POINT;
  const blur = Math.max(0, (Number(attrs.blurRad) || 0) / EMU_PER_POINT);
  // Right behind it, and sharp: never seen.
  if (!far && !blur) return undefined;
  return { color, blur, x: Math.cos(angle) * far, y: Math.sin(angle) * far, turns: !/^(0|false)$/.test(attrs.rotWithShape ?? "") };
}

/** A shadow as a deck holds it: how far it falls on the slide, whichever way its shape is turned (`turn`, in degrees). `scale`: canvas units a point. */
export function deckShadow(shadow: PptxShadow | undefined, turn: number, scale: number): DeckShadow | undefined {
  if (!shadow) return undefined;
  const angle = shadow.turns ? (turn * Math.PI) / 180 : 0;
  const units = (points: number, most: number) => Math.max(-most, Math.min(most, Math.round(points * scale * 10) / 10)) || 0;
  return {
    color: shadow.color.color,
    alpha: Math.round(shadow.color.alpha * 100) / 100,
    blur: units(shadow.blur, 500),
    x: units(shadow.x * Math.cos(angle) - shadow.y * Math.sin(angle), 1000),
    y: units(shadow.x * Math.sin(angle) + shadow.y * Math.cos(angle), 1000),
  };
}
