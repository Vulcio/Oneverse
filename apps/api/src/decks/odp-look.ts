import type { OdpProps, OdpStyles } from "./odp-styles.js";
import { colorOf, degreesOf, elementsOf, lengthOf, shareOf, type OdpNode } from "./odp-xml.js";

const colorXml = (color: string, alpha = 1) => (alpha >= 1 ? `<a:srgbClr val="${color}"/>` : `<a:srgbClr val="${color}"><a:alpha val="${Math.round(Math.max(0, alpha) * 100000)}"/></a:srgbClr>`);
const solidXml = (color: string, alpha?: number) => `<a:solidFill>${colorXml(color, alpha)}</a:solidFill>`;

/** LibreOffice's own colour for a shape that names none. */
const USUAL_FILL = "729fcf";

/** Between two colours, by how much of the second. */
export const mixed = (a: string, b: string, share: number) => [0, 2, 4].map((at) => Math.round(parseInt(a.slice(at, at + 2), 16) * (1 - share) + parseInt(b.slice(at, at + 2), 16) * share).toString(16).padStart(2, "0")).join("");

/** A fill as one colour, for what suits it; null for none, or a picture's. */
export function plainFill(props: OdpProps, styles: OdpStyles): string | null {
  switch (props["draw:fill"]) {
    case "solid":
      return (shareOf(props["draw:opacity"]) ?? 1) < 0.3 ? null : (colorOf(props["draw:fill-color"]) ?? USUAL_FILL);
    case "gradient": {
      const stops = stopsOf(styles.thing("draw:gradient", props["draw:fill-gradient-name"]));
      return stops.length ? mixed(stops[0]!.color, stops.at(-1)!.color, 0.5) : null;
    }
    default:
      return null;
  }
}

interface Stop {
  at: number;
  color: string;
}

function stopsOf(gradient: OdpNode | undefined): Stop[] {
  if (!gradient) return [];
  const { attrs } = gradient;
  // More colours than two, as LibreOffice writes them since 7.6.
  const listed = elementsOf(gradient)
    .filter((one) => one.name === "loext:gradient-stop")
    .flatMap((one) => (colorOf(one.attrs["loext:color-value"]) ? [{ at: Math.max(0, Math.min(1, Number(one.attrs["svg:offset"]) || 0)), color: colorOf(one.attrs["loext:color-value"])! }] : []));
  const strong = (color: string, share: string | undefined) => mixed("000000", color, Math.max(0, Math.min(1, shareOf(share) ?? 1)));
  const stops = listed.length > 1 ? listed : [{ at: 0, color: colorOf(attrs["draw:start-color"]) ?? "000000" }, { at: 1, color: colorOf(attrs["draw:end-color"]) ?? "ffffff" }];
  return stops.map(({ at, color }, index) => ({ at, color: index === 0 ? strong(color, attrs["draw:start-intensity"]) : index === stops.length - 1 ? strong(color, attrs["draw:end-intensity"]) : color }));
}

/** How see-through a fill is along its gradient: the same all over, or a gradient of its own (`draw:opacity`). */
function seenAlong(props: OdpProps, styles: OdpStyles): { at: number; alpha: number }[] {
  const gradient = styles.thing("draw:opacity", props["draw:opacity-name"]);
  if (!gradient) return [];
  const listed = elementsOf(gradient)
    .filter((one) => one.name === "loext:opacity-stop")
    .map((one) => ({ at: Math.max(0, Math.min(1, Number(one.attrs["svg:offset"]) || 0)), alpha: Number(one.attrs["svg:stop-opacity"]) || 0 }));
  return listed.length > 1 ? listed : [{ at: 0, alpha: shareOf(gradient.attrs["draw:start"]) ?? 1 }, { at: 1, alpha: shareOf(gradient.attrs["draw:end"]) ?? 1 }];
}

/** The value at a place between two of these. */
function along<T extends { at: number }>(stops: T[], at: number, between: (a: T, b: T, share: number) => T): T {
  const next = stops.findIndex((one) => one.at >= at);
  if (next <= 0) return stops[next < 0 ? stops.length - 1 : 0]!;
  const [a, b] = [stops[next - 1]!, stops[next]!];
  return between(a, b, (at - a.at) / (b.at - a.at || 1));
}

/** A gradient, its stops placed as its kind and border have them. */
function gradientXml(shape: OdpNode, stops: { at: number; color: string; alpha: number }[]): string {
  const { attrs } = shape;
  const style = attrs["draw:style"] ?? "linear";
  const border = Math.max(0, Math.min(0.99, shareOf(attrs["draw:border"]) ?? 0));
  const inside = stops.map((one) => ({ ...one, at: border + one.at * (1 - border) }));
  const list = (from: typeof stops) =>
    [...from]
      .sort((a, b) => a.at - b.at)
      .map(({ at, color, alpha }) => `<a:gs pos="${Math.round(at * 100000)}">${colorXml(color, alpha)}</a:gs>`)
      .join("");
  if (style === "linear" || style === "axial") {
    // Axial: from its edges to its middle and back.
    const placed = style === "linear" ? inside : [...inside.map((one) => ({ ...one, at: one.at / 2 })), ...inside.map((one) => ({ ...one, at: 1 - one.at / 2 })).reverse()];
    const angle = (((90 - degreesOf(attrs["draw:angle"])) % 360) + 360) % 360;
    return `<a:gradFill rotWithShape="1"><a:gsLst>${list(placed)}</a:gsLst><a:lin ang="${Math.round(angle * 60000)}" scaled="0"/></a:gradFill>`;
  }
  // Round and square ones start at their edge, a .pptx's at their middle.
  const [x, y] = [shareOf(attrs["draw:cx"]) ?? 0.5, shareOf(attrs["draw:cy"]) ?? 0.5].map((one) => Math.round(one * 100000)) as [number, number];
  return `<a:gradFill rotWithShape="1"><a:gsLst>${list(inside.map((one) => ({ ...one, at: 1 - one.at })))}</a:gsLst><a:path path="${/^(square|rectangular)$/.test(style) ? "rect" : "circle"}"><a:fillToRect l="${x}" t="${y}" r="${100000 - x}" b="${100000 - y}"/></a:path></a:gradFill>`;
}

/** A round gradient whose middle isn't its shape's, drawn (as SVG) to fill a box of `w` by `h`: a slide's own gradients are round their middle. Null for any other. */
export function unevenGradient(props: OdpProps, styles: OdpStyles, w: number, h: number, slide: number): string | null {
  const clear = styles.thing("draw:opacity", props["draw:opacity-name"]);
  const gradient = props["draw:fill"] === "gradient" ? styles.thing("draw:gradient", props["draw:fill-gradient-name"]) : undefined;
  if (!["solid", "gradient"].includes(props["draw:fill"] ?? "solid") || w <= 0 || h <= 0) return null;
  const uneven = (one: OdpNode | undefined) => {
    if (!one || !/^(radial|ellipsoid)$/.test(one.attrs["draw:style"] ?? "")) return false;
    return ["draw:cx", "draw:cy"].some((name) => Math.abs((shareOf(one.attrs[name]) ?? 0.5) - 0.5) > 0.03);
  };
  if (!uneven(clear) && !uneven(gradient)) return null;
  // One pixel for each a slide has on a screen.
  const [wide, high] = [w, h].map((one) => Math.max(2, Math.min(4000, Math.round((one / slide) * 1280)))) as [number, number];
  const drawn = (one: OdpNode, id: string, stops: { at: number; look: string }[]) => {
    const { attrs } = one;
    const border = Math.max(0, Math.min(0.99, shareOf(attrs["draw:border"]) ?? 0));
    const list = stops.map(({ at, look }) => `<stop offset="${1 - (border + at * (1 - border))}" ${look}/>`).reverse().join("");
    const style = attrs["draw:style"] ?? "linear";
    if (!/^(radial|ellipsoid)$/.test(style)) {
      const angle = ((90 - degreesOf(attrs["draw:angle"])) * Math.PI) / 180;
      const reach = (Math.abs(wide * Math.cos(angle)) + Math.abs(high * Math.sin(angle))) / 2;
      const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
      return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${wide / 2 + x}" y1="${high / 2 + y}" x2="${wide / 2 - x}" y2="${high / 2 - y}">${list}</linearGradient>`;
    }
    const [x, y] = [(shareOf(attrs["draw:cx"]) ?? 0.5) * wide, (shareOf(attrs["draw:cy"]) ?? 0.5) * high];
    // A circle reaches the box's corners from its middle; an ellipse too, in its shape.
    const [rx, ry] = style === "radial" ? [Math.hypot(wide, high) / 2, Math.hypot(wide, high) / 2] : [wide * Math.SQRT1_2, high * Math.SQRT1_2];
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${x} ${y}) rotate(${-degreesOf(attrs["draw:angle"])}) scale(${rx} ${ry})">${list}</radialGradient>`;
  };
  const color = colorOf(props["draw:fill-color"]) ?? USUAL_FILL;
  const paint = gradient ? drawn(gradient, "f", stopsOf(gradient).map((one) => ({ at: one.at, look: `stop-color="#${one.color}"` }))) : "";
  const mask = clear ? `${drawn(clear, "o", seenAlong(props, styles).map((one) => ({ at: one.at, look: `stop-color="#fff" stop-opacity="${one.alpha}"` })))}<mask id="m"><rect width="${wide}" height="${high}" fill="url(#o)"/></mask>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}"><defs>${paint}${mask}</defs><rect width="${wide}" height="${high}" fill="${gradient ? "url(#f)" : `#${color}`}"${clear ? ' mask="url(#m)"' : ` opacity="${shareOf(props["draw:opacity"]) ?? 1}"`}/></svg>`;
}

/** A shape's fill, or a background's. `picture` gives the relationship of the picture it names, made to fill it. */
export function fillXml(props: OdpProps, styles: OdpStyles, picture: (name: string) => string | null, usual: "none" | "solid" = "solid"): string {
  const opacity = shareOf(props["draw:opacity"]) ?? 1;
  const color = colorOf(props["draw:fill-color"]) ?? USUAL_FILL;
  const seen = seenAlong(props, styles);
  const clear = styles.thing("draw:opacity", props["draw:opacity-name"]);
  switch (props["draw:fill"] ?? usual) {
    case "solid":
      if (clear && seen.length) return gradientXml(clear, seen.map(({ at, alpha }) => ({ at, color, alpha })));
      return solidXml(color, opacity);
    case "gradient": {
      const gradient = styles.thing("draw:gradient", props["draw:fill-gradient-name"]);
      const stops = stopsOf(gradient);
      if (!gradient) return solidXml(color, opacity);
      if (!seen.length) return gradientXml(gradient, stops.map((one) => ({ ...one, alpha: opacity })));
      // Both at once: a stop wherever either has one.
      const places = [...new Set([...stops, ...seen].map((one) => one.at))].sort((a, b) => a - b);
      return gradientXml(gradient, places.map((at) => ({ at, color: along(stops, at, (a, b, share) => ({ at, color: mixed(a.color, b.color, share) })).color, alpha: along(seen, at, (a, b, share) => ({ at, alpha: a.alpha + (b.alpha - a.alpha) * share })).alpha })));
    }
    case "bitmap": {
      const href = styles.thing("draw:fill-image", props["draw:fill-image-name"])?.attrs["xlink:href"];
      const rel = href ? picture(href) : null;
      return rel ? `<a:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` : "<a:noFill/>";
    }
    case "hatch": {
      // Its lines, as they look from afar: a little of their colour on what's behind.
      const line = colorOf(styles.thing("draw:hatch", props["draw:fill-hatch-name"])?.attrs["draw:color"]) ?? "000000";
      return props["draw:fill-hatch-solid"] === "true" ? solidXml(mixed(color, line, 0.2), opacity) : solidXml(line, 0.2 * opacity);
    }
    default:
      return "<a:noFill/>";
  }
}

/** A line's end by the name it has: LibreOffice's own, and those it gives a PowerPoint's. */
function endKind(name: string, marker: OdpNode | undefined): string {
  const said = `${name} ${marker?.attrs["draw:display-name"] ?? ""}`.toLowerCase();
  if (/oval|circle|round/.test(said)) return "oval";
  if (/diamond|square/.test(said)) return "diamond";
  if (/stealth|concave/.test(said)) return "stealth";
  if (/open|line arrow|line_20_arrow|short/.test(said)) return "arrow";
  return "triangle";
}

/** How thick a line is, in EMU: one of no width is drawn as thin as can be. */
export const lineWidth = (props: OdpProps) => Math.max(6350, Math.min(20116800, lengthOf(props["svg:stroke-width"]) ?? 0));

/** A shape's line. `ends`: whether it has ends for arrows to be at. */
export function lineXml(props: OdpProps, styles: OdpStyles, ends: boolean, usual: "none" | "solid" = "solid"): string {
  const kind = props["draw:stroke"] ?? usual;
  if (kind === "none") return "<a:ln><a:noFill/></a:ln>";
  const width = lineWidth(props);
  let dash = "solid";
  if (kind === "dash") {
    const pattern = styles.thing("draw:stroke-dash", props["draw:stroke-dash"])?.attrs ?? {};
    const long = (name: string) => shareOf(pattern[name]) ?? (lengthOf(pattern[name]) ?? width) / width;
    const longest = Math.max(pattern["draw:dots1"] ? long("draw:dots1-length") : 0, pattern["draw:dots2"] ? long("draw:dots2-length") : 0);
    dash = longest > 1.6 ? "dash" : "sysDot";
  }
  const end = (tag: string, which: "start" | "end") => {
    const name = props[`draw:marker-${which}`];
    if (!ends || !name) return "";
    const marker = styles.thing("draw:marker", name);
    const size = (lengthOf(props[`draw:marker-${which}-width`]) ?? 3 * width) / Math.max(width, 9525);
    const how = size < 2.5 ? "sm" : size < 4.2 ? "med" : "lg";
    return `<a:${tag} type="${endKind(name, marker)}" w="${how}" len="${how}"/>`;
  };
  return `<a:ln w="${width}">${solidXml(colorOf(props["svg:stroke-color"]) ?? "3465a4", shareOf(props["svg:stroke-opacity"]) ?? 1)}<a:prstDash val="${dash}"/>${end("headEnd", "start")}${end("tailEnd", "end")}</a:ln>`;
}

/** A shape's shadow, or none. */
export function shadowXml(props: OdpProps): string {
  if (props["draw:shadow"] !== "visible") return "";
  const [across, down] = [lengthOf(props["draw:shadow-offset-x"]) ?? 108000, lengthOf(props["draw:shadow-offset-y"]) ?? 108000];
  const way = Math.round(((Math.atan2(down, across) * 180) / Math.PI + 360) * 60000) % 21600000;
  const blur = Math.max(0, lengthOf(props["loext:shadow-blur"]) ?? 0);
  return `<a:effectLst><a:outerShdw blurRad="${blur}" dist="${Math.round(Math.hypot(across, down))}" dir="${way}" algn="ctr" rotWithShape="0">${colorXml(colorOf(props["draw:shadow-color"]) ?? "808080", shareOf(props["draw:shadow-opacity"]) ?? 1)}</a:outerShdw></a:effectLst>`;
}
