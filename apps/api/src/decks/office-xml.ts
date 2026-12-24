/**
 * The one reader of the XML in office files: PowerPoint's packages (OOXML) and OpenDocument's. Small on purpose: elements,
 * attributes and words, each under the prefix its standard gives it, whatever the file calls it.
 */

/** One element of a part: its name with the prefix the standard gives it, its attributes, and what's in it in order. */
export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

/** The namespaces read, by the prefix they usually have: a file may call them otherwise. */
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
  // OOXML's, as Office writes them and in their "strict" spelling.
  [/^https?:\/\/(?:schemas\.openxmlformats\.org\/drawingml\/2006|purl\.oclc\.org\/ooxml\/drawingml)\/main$/, "a"],
  [/^https?:\/\/(?:schemas\.openxmlformats\.org\/drawingml\/2006|purl\.oclc\.org\/ooxml\/drawingml)\/chart$/, "c"],
  [/^https?:\/\/(?:schemas\.openxmlformats\.org\/drawingml\/2006|purl\.oclc\.org\/ooxml\/drawingml)\/diagram$/, "dgm"],
  [/^https?:\/\/(?:schemas\.openxmlformats\.org\/officeDocument\/2006|purl\.oclc\.org\/ooxml\/officeDocument)\/relationships$/, "r"],
  [/^https?:\/\/(?:schemas\.openxmlformats\.org\/presentationml\/2006|purl\.oclc\.org\/ooxml\/presentationml)\/main$/, "p"],
  [/^http:\/\/schemas\.openxmlformats\.org\/markup-compatibility\/2006$/, "mc"],
  // A diagram's drawing is made of the same shapes as a slide, under a name of its own.
  [/^http:\/\/schemas\.microsoft\.com\/office\/drawing\/2008\/diagram$/, "p"],
];
/** Deeper than any drawing's groups: what's further in is passed over. */
const MOST_DEPTH = 200;

/** A part read into its elements, words and all: the one that holds the rest. Never fails: what isn't XML is passed over. */
export function readXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [] };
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
    const node: XmlNode = { name: named(name), attrs: Object.fromEntries(written.map(([key, value]) => [named(key), value])), children: [] };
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
export const elementsOf = (node: XmlNode | undefined): XmlNode[] => node?.children.filter((one): one is XmlNode => typeof one !== "string") ?? [];
export const childOf = (node: XmlNode | undefined, name: string): XmlNode | undefined => elementsOf(node).find((one) => one.name === name);

/** Every element of a name under one, in order. */
export function allOf(node: XmlNode | undefined, name: string, into: XmlNode[] = []): XmlNode[] {
  for (const one of elementsOf(node)) {
    if (one.name === name) into.push(one);
    allOf(one, name, into);
  }
  return into;
}

/** All the words in one. */
export const wordsIn = (node: XmlNode | undefined): string => node?.children.map((one) => (typeof one === "string" ? one : wordsIn(one))).join("") ?? "";
