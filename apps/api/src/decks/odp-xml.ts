/** One element of an OpenDocument part: its name with the prefix the standard gives it, its attributes, and what's in it in order. */
export interface OdpNode {
  name: string;
  attrs: Record<string, string>;
  children: (OdpNode | string)[];
}

/** The namespaces read, by the prefix LibreOffice and OpenOffice give them: a file may call them otherwise. */
const NAMESPACES: [RegExp, string][] = [
  [/^urn:oasis:names:tc:opendocument:xmlns:((?!drawing|animation|datastyle)[a-z0-9]+):1\.0$/, ""],
  [/^urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1\.0$/, "fo"],
  [/^urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1\.0$/, "svg"],
  [/^urn:oasis:names:tc:opendocument:xmlns:smil-compatible:1\.0$/, "smil"],
  [/^urn:oasis:names:tc:opendocument:xmlns:drawing:1\.0$/, "draw"],
  [/^urn:oasis:names:tc:opendocument:xmlns:animation:1\.0$/, "anim"],
  [/^urn:org:documentfoundation:names:experimental:office:xmlns:loext:1\.0$/, "loext"],
  [/^http:\/\/openoffice\.org\/2010\/draw$/, "drawooo"],
  [/^http:\/\/www\.w3\.org\/1999\/xlink$/, "xlink"],
];
/** Deeper than any drawing's groups: what's further in is passed over. */
const MOST_DEPTH = 200;

/** An OpenDocument part read into its elements, words and all: the one that holds the rest. Never fails: what isn't XML is passed over. */
export function readOdf(xml: string): OdpNode {
  const root: OdpNode = { name: "#root", attrs: {}, children: [] };
  const stack = [root];
  /** How many elements too deep to be kept are open. */
  let beyond = 0;
  let renamed: Map<string, string> | null = null;
  const named = (name: string) => {
    const colon = name.indexOf(":");
    const prefix = colon > 0 ? renamed?.get(name.slice(0, colon)) : undefined;
    return prefix ? `${prefix}:${name.slice(colon + 1)}` : name;
  };
  for (let at = 0; at < xml.length; ) {
    const open = xml.indexOf("<", at);
    const words = xml.slice(at, open < 0 ? xml.length : open);
    if (words && !beyond) stack.at(-1)!.children.push(unescapeXml(words));
    if (open < 0) break;
    if (xml.startsWith("<!--", open)) {
      at = after(xml, "-->", open + 4);
      continue;
    }
    if (xml.startsWith("<![CDATA[", open)) {
      at = after(xml, "]]>", open + 9);
      if (!beyond) stack.at(-1)!.children.push(xml.slice(open + 9, at - 3));
      continue;
    }
    if (xml[open + 1] === "!" || xml[open + 1] === "?") {
      at = after(xml, ">", open);
      continue;
    }
    // An attribute may hold a ">": the tag ends at the first one outside quotes.
    let end = open + 1;
    for (let quote = ""; end < xml.length; end++) {
      const char = xml[end]!;
      if (quote) quote = char === quote ? "" : quote;
      else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
    }
    const tag = xml.slice(open + 1, end);
    at = end + 1;
    if (tag[0] === "/") {
      if (beyond) beyond -= 1;
      else {
        const name = named(tag.slice(1).trim());
        let from = stack.length - 1;
        while (from > 0 && stack[from]!.name !== name) from -= 1;
        if (from > 0) stack.length = from;
      }
      continue;
    }
    const empty = tag.endsWith("/");
    if (beyond || stack.length > MOST_DEPTH) {
      if (!empty) beyond += 1;
      continue;
    }
    const name = /^[^\s/]+/.exec(tag)?.[0];
    if (!name) continue;
    const written: [string, string][] = [...tag.slice(name.length).matchAll(/([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, double, single]) => [key!, unescapeXml(double ?? single ?? "")]);
    renamed ??= prefixes(written);
    const node: OdpNode = { name: named(name), attrs: Object.fromEntries(written.map(([key, value]) => [named(key), value])), children: [] };
    stack.at(-1)!.children.push(node);
    if (!empty) stack.push(node);
  }
  return elementsOf(root)[0] ?? root;
}

const after = (xml: string, mark: string, from: number) => {
  const found = xml.indexOf(mark, from);
  return found < 0 ? xml.length : found + mark.length;
};

/** The prefixes a part gives the standard's namespaces, where they aren't the usual ones. */
function prefixes(attributes: [string, string][]): Map<string, string> {
  const found = new Map<string, string>();
  for (const [key, uri] of attributes) {
    if (!key.startsWith("xmlns:")) continue;
    for (const [pattern, name] of NAMESPACES) {
      const match = pattern.exec(uri);
      const usual = name || match?.[1];
      if (match && usual && usual !== key.slice(6)) found.set(key.slice(6), usual);
    }
  }
  return found;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescapeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** The elements right in one. */
export const elementsOf = (node: OdpNode | undefined): OdpNode[] => node?.children.filter((one): one is OdpNode => typeof one !== "string") ?? [];
export const childOf = (node: OdpNode | undefined, name: string): OdpNode | undefined => elementsOf(node).find((one) => one.name === name);

/** Every element of a name under one, in order. */
export function allOf(node: OdpNode | undefined, name: string, into: OdpNode[] = []): OdpNode[] {
  for (const one of elementsOf(node)) {
    if (one.name === name) into.push(one);
    allOf(one, name, into);
  }
  return into;
}

/** All the words in one. */
export const wordsIn = (node: OdpNode | undefined): string => node?.children.map((one) => (typeof one === "string" ? one : wordsIn(one))).join("") ?? "";

// Values -------------------------------------------------------------------

const UNITS: Record<string, number> = { cm: 360000, mm: 36000, in: 914400, inch: 914400, pt: 12700, pc: 152400, px: 9525 };

/** A length ("1.2cm") in EMU, a .pptx's unit; undefined for anything else. */
export function lengthOf(value: string | undefined): number | undefined {
  const [, number, unit] = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(value ?? "") ?? [];
  const each = UNITS[unit?.toLowerCase() ?? ""];
  if (number === undefined || (each === undefined && Number(number) !== 0)) return undefined;
  // Far past any slide: kept to what a .pptx may say.
  return Math.max(-2e9, Math.min(2e9, Math.round(Number(number) * (each ?? 0))));
}

/** A percentage ("45%") as a share; undefined for anything else. */
export function shareOf(value: string | undefined): number | undefined {
  const [, number] = /^\s*(-?[\d.]+)%\s*$/.exec(value ?? "") ?? [];
  return number === undefined || !Number.isFinite(Number(number)) ? undefined : Number(number) / 100;
}

/** A colour ("#1f3a5f") as RRGGBB; undefined for anything else. */
export const colorOf = (value: string | undefined): string | undefined => /^\s*#([0-9a-f]{6})\s*$/i.exec(value ?? "")?.[1]?.toLowerCase();

/** An angle in degrees: with its unit, or in tenths of one as OpenOffice wrote them. */
export function degreesOf(value: string | undefined): number {
  const [, number, unit] = /^\s*(-?[\d.]+)\s*(deg|rad|grad)?\s*$/.exec(value ?? "") ?? [];
  const said = Number(number ?? 0) || 0;
  return unit === "deg" ? said : unit === "rad" ? (said * 180) / Math.PI : unit === "grad" ? said * 0.9 : said / 10;
}

/** A time ("0.5s", "250ms", "PT4S") in milliseconds; undefined for one that isn't a length of time ("indefinite", "next"). */
export function millisecondsOf(value: string | undefined): number | undefined {
  const plain = /^\s*([\d.]+)\s*(ms|s|min|h)?\s*$/.exec(value ?? "");
  if (plain) return Math.round(Number(plain[1]) * { ms: 1, s: 1000, min: 60_000, h: 3_600_000 }[(plain[2] ?? "s") as "s"]) || 0;
  const long = /^P(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(value ?? "");
  if (!long || value === "P") return undefined;
  const [days, hours, minutes, seconds] = long.slice(1).map((part) => Number(part ?? 0) || 0) as [number, number, number, number];
  return Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000);
}
