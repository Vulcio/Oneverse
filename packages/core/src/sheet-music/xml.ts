/** An element of an XML file: MusicXML never mixes text with elements, so an element has either. */
export interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  children: XmlElement[];
  text: string;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The five entities every XML file has and characters by number. Any other is a file's own: left as written, never expanded (a few lines of them can unfold into gigabytes). */
function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name) return NAMED[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

const encode = (text: string) => text.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]!);

/** Deeper than any score: what isn't one stops here. */
const MAX_DEPTH = 100;

/**
 * An XML file's root element, or null when it isn't one. Small and without
 * the browser's DOMParser: the server, Pulse and the native apps read scores
 * with it too. A document type is skipped, and what it points to never read.
 */
export function parseXml(text: string): XmlElement | null {
  const top: XmlElement = { name: "", attributes: {}, children: [], text: "" };
  const open = [top];
  let at = 0;
  while (at < text.length) {
    const tag = text.indexOf("<", at);
    const here = open.at(-1)!;
    if (tag > at || tag < 0) {
      const words = text.slice(at, tag < 0 ? undefined : tag);
      if (words.trim() !== "" || here.children.length === 0) here.text += decode(words);
      if (tag < 0) break;
    }
    const skipped = (start: string, end: string) => {
      if (!text.startsWith(start, tag)) return null;
      const close = text.indexOf(end, tag + start.length);
      return close < 0 ? text.length : close;
    };
    let close = skipped("<!--", "-->") ?? skipped("<?", "?>");
    if (close !== null) {
      at = text.indexOf(">", close) + 1 || text.length;
      continue;
    }
    close = skipped("<![CDATA[", "]]>");
    if (close !== null) {
      here.text += text.slice(tag + 9, close);
      at = close + 3;
      continue;
    }
    if (text.startsWith("<!", tag)) {
      // <!DOCTYPE …>, with its own declarations between [ ] or not.
      const end = text.indexOf(">", tag);
      const own = text.indexOf("[", tag);
      at = (own >= 0 && own < end ? text.indexOf(">", text.indexOf("]", own)) : end) + 1 || text.length;
      continue;
    }
    // A ">" may be inside an attribute's quotes.
    let end = tag + 1;
    for (let quote = ""; end < text.length; end++) {
      const character = text[end]!;
      if (quote) quote = character === quote ? "" : quote;
      else if (character === '"' || character === "'") quote = character;
      else if (character === ">") break;
    }
    if (end >= text.length) return null;
    const inside = text.slice(tag + 1, end);
    at = end + 1;
    if (inside.startsWith("/")) {
      if (open.length === 1 || here.name !== inside.slice(1).trim()) return null;
      open.pop();
      continue;
    }
    const name = /^[^\s/]+/.exec(inside)?.[0];
    if (!name || open.length > MAX_DEPTH) return null;
    const element: XmlElement = { name, attributes: {}, children: [], text: "" };
    for (const [, key, double, single] of inside.slice(name.length).matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) element.attributes[key!] = decode(double ?? single ?? "");
    if (here.children.length === 0) here.text = here.text.trim();
    here.children.push(element);
    if (!inside.endsWith("/")) open.push(element);
  }
  return open.length === 1 && top.children.length === 1 ? top.children[0]! : null;
}

/** The element as an XML file's text. */
export function writeXml(element: XmlElement): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>\n'];
  const write = ({ name, attributes, children, text }: XmlElement) => {
    out.push("<", name);
    for (const key in attributes) out.push(" ", key, '="', encode(attributes[key]!), '"');
    if (children.length === 0 && text === "") {
      out.push("/>");
      return;
    }
    out.push(">");
    if (text) out.push(encode(text));
    for (const child of children) write(child);
    out.push("</", name, ">");
  };
  write(element);
  return out.join("");
}

export const make = (name: string, content: string | number | XmlElement[] = "", attributes: Record<string, string> = {}): XmlElement =>
  Array.isArray(content) ? { name, attributes, children: content, text: "" } : { name, attributes, children: [], text: String(content) };

export const childOf = (element: XmlElement | undefined, name: string) => element?.children.find((child) => child.name === name);
export const childrenOf = (element: XmlElement | undefined, name: string) => element?.children.filter((child) => child.name === name) ?? [];
export const textOf = (element: XmlElement | undefined, name: string) => childOf(element, name)?.text.trim();
export const numberOf = (element: XmlElement | undefined, name: string) => {
  const text = textOf(element, name);
  const value = text ? Number(text) : NaN;
  return Number.isFinite(value) ? value : null;
};
/** Every element of that name inside, however deep. */
export function within(element: XmlElement, name: string): XmlElement[] {
  return element.children.flatMap((child) => (child.name === name ? [child, ...within(child, name)] : within(child, name)));
}
