/**
 * The shadows of a PowerPoint's shapes and pictures (issue #846). pptxtojson reads only a shape's own, and none that
 * comes from its layout or its theme's effects, nor a picture's: worked out here before it reads the file, and put in
 * the element's name (`SHADOW_MARK`), where read-pptx finds it.
 */

/** A theme's part in them: its effects (an `a:effectRef` names one by number, from 1) and its colours by name. */
export interface PptxEffects {
  styles: string[];
  colors: Record<string, string>;
}

/** What a theme gives, its colours also by the names its master calls them (`p:clrMap`: `tx1` is `dk1`…). */
export function effectsOf(theme: string, master: string): PptxEffects {
  const colors: Record<string, string> = {};
  const scheme = /<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/.exec(theme)?.[1] ?? "";
  for (const [, name, inside] of scheme.matchAll(/<a:(dk1|lt1|dk2|lt2|accent[1-6]|hlink|folHlink)>([\s\S]*?)<\/a:\1>/g)) {
    const value = /<a:srgbClr\b[^>]*\bval="([0-9a-fA-F]{6})"/.exec(inside!)?.[1] ?? /<a:sysClr\b[^>]*\blastClr="([0-9a-fA-F]{6})"/.exec(inside!)?.[1];
    if (value) colors[name!] = value.toLowerCase();
  }
  const map = /<p:clrMap\b([^>]*)>/.exec(master)?.[1] ?? 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"';
  for (const [, name, from] of map.matchAll(/\b(\w+)="(\w+)"/g)) if (colors[from!] && !(name! in colors)) colors[name!] = colors[from!]!;
  const styles = /<a:effectStyleLst>([\s\S]*?)<\/a:effectStyleLst>/.exec(theme)?.[1] ?? "";
  return { styles: styles.match(/<a:effectStyle>[\s\S]*?<\/a:effectStyle>/g) ?? [], colors };
}

const EFFECTS = /<a:effectLst\b[^>]*?(?:\/>|>[\s\S]*?<\/a:effectLst>)/;

/** A shape's own effects (`a:effectLst`), even none; null when it leaves them to what it takes after. */
export function effectList(spPr: string): string | null {
  return EFFECTS.exec(spPr.replace(/<a:(ln|blipFill)\b[\s\S]*?<\/a:\1>/g, ""))?.[0] ?? null;
}

/** An element's name with its shadow in it: its colour, how strong, and in EMUs how soft and how far across and down; whether it turns with it. */
export const SHADOW_MARK = /\s*oneverse:shadow (#[0-9a-f]{6}) ([\d.]+) (\d+) (-?\d+) (-?\d+) ([01])$/;

/**
 * The shadow of a shape or picture (`block`, its XML), as the mark for its name; null for none. Its own effects say,
 * else those it takes after (`above`, nearest first), else its theme's.
 */
export function shadowMark(block: string, spPr: string, above: (string | null | undefined)[], effects: PptxEffects): string | null {
  const ref = /<a:effectRef\b[^>]*\bidx="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/a:effectRef>)/.exec(block);
  const list = effectList(spPr) ?? above.find((one) => one !== null && one !== undefined) ?? (ref ? effects.styles[Number(ref[1]) - 1] : null);
  const shadow = list ? /<a:(outerShdw|prstShdw)\b([^>]*)>([\s\S]*?)<\/a:\1>/.exec(list) : null;
  if (!shadow) return null;
  const number = (name: string) => Number(new RegExp(`\\b${name}="(-?\\d+)"`).exec(shadow[2]!)?.[1] ?? 0);
  const own = ref?.[2] ? colorOf(ref[2], effects.colors) : null;
  const color = colorOf(shadow[3]!, { ...effects.colors, ...(own ? { phClr: own.color } : {}) });
  if (!color || color.alpha <= 0) return null;
  const angle = (number("dir") / 60000) * (Math.PI / 180);
  const far = number("dist");
  const blur = Math.max(0, number("blurRad"));
  // Right behind it, and sharp: never seen.
  if (!far && !blur) return null;
  return `oneverse:shadow #${color.color} ${Math.round(color.alpha * 1000) / 1000} ${blur} ${Math.round(Math.cos(angle) * far)} ${Math.round(Math.sin(angle) * far)} ${/\brotWithShape="(?:0|false)"/.test(shadow[2]!) ? 0 : 1}`;
}

/** An element's XML with the mark in its name. */
export function withShadowMark(block: string, mark: string | null): string {
  if (!mark) return block;
  return block.replace(/<p:cNvPr\b[^>]*>/, (tag) => (/\bname="/.test(tag) ? tag.replace(/\bname="([^"]*)"/, (_, name: string) => `name="${`${name} ${mark}`.trim()}"`) : tag.replace("<p:cNvPr", `<p:cNvPr name="${mark}"`)));
}

const NAMED: Record<string, string> = { black: "000000", white: "ffffff", gray: "808080", grey: "808080", dkGray: "a9a9a9", ltGray: "d3d3d3", silver: "c0c0c0", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", navy: "000080" };

/** A colour as PowerPoint writes one (`a:srgbClr`, `a:schemeClr`…), with what it does to it. */
export function colorOf(xml: string, colors: Record<string, string>): { color: string; alpha: number } | null {
  const [, kind, attributes, inside = ""] = /<a:(srgbClr|schemeClr|sysClr|prstClr|scrgbClr)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:\1>)/.exec(xml) ?? [];
  if (!kind) return null;
  const value = /\bval="(\w+)"/.exec(attributes!)?.[1] ?? "";
  const share = (name: string) => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(attributes!)?.[1] ?? 0) / 100000;
  const base =
    kind === "srgbClr"
      ? /^[0-9a-f]{6}$/i.exec(value)?.[0]
      : kind === "schemeClr"
        ? colors[value]
        : kind === "sysClr"
          ? /\blastClr="([0-9a-fA-F]{6})"/.exec(attributes!)?.[1]
          : kind === "prstClr"
            ? (NAMED[value] ?? "808080")
            : [share("r"), share("g"), share("b")].map((part) => byte((part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055) * 255)).join("");
  if (!base) return null;
  let parts = [0, 2, 4].map((at) => parseInt(base.slice(at, at + 2), 16) / 255);
  let alpha = 1;
  for (const [, name, amount] of inside.matchAll(/<a:(\w+)\b[^>]*\bval="(-?\d+)"/g)) {
    const by = Number(amount) / 100000;
    if (name === "alpha") alpha = by;
    else if (name === "shade") parts = parts.map((part) => part * by);
    else if (name === "tint") parts = parts.map((part) => 1 - (1 - part) * by);
    else if (name === "lumMod" || name === "lumOff") {
      // Lighter or darker, its hue kept: every part moved with its lightness.
      const [high, low] = [Math.max(...parts), Math.min(...parts)];
      const light = (high + low) / 2;
      const next = Math.max(0, Math.min(1, name === "lumMod" ? light * by : light + by));
      const room = (one: number) => 1 - Math.abs(2 * one - 1);
      const stretch = room(light) > 0 ? room(next) / room(light) : 0;
      parts = parts.map((part) => next + (part - light) * stretch);
    }
  }
  return { color: parts.map((part) => byte(part * 255)).join(""), alpha: Math.max(0, Math.min(1, alpha)) };
}

const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
