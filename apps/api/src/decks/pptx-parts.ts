import type JSZip from "jszip";
import { childOf, elementsOf, readXml, type XmlNode } from "./office-xml.js";

/** A part of a PowerPoint's package, read: its XML, and what it points to. */
export interface PptxPart {
  name: string;
  root: XmlNode;
  rels: Map<string, PptxRel>;
}
export interface PptxRel {
  /** What it is: "slideLayout", "image"… (the last word of its type). */
  kind: string;
  /** The part's name in the package, or an address when it's `outside`. */
  target: string;
  outside: boolean;
}

/** A PowerPoint's package, each part read once, when it's first asked for. */
export class PptxParts {
  private readonly read = new Map<string, Promise<PptxPart | null>>();
  constructor(private readonly zip: JSZip) {}

  part(name: string | null | undefined): Promise<PptxPart | null> {
    if (!name) return Promise.resolve(null);
    let found = this.read.get(name);
    if (!found) this.read.set(name, (found = this.open(name)));
    return found;
  }

  /** The part another points to, by what it is, or by its number there. */
  related(from: PptxPart | null, kind: string, id?: string): Promise<PptxPart | null> {
    return this.part(from && relOf(from, kind, id)?.target);
  }

  private async open(name: string): Promise<PptxPart | null> {
    const xml = await this.text(name);
    if (xml === null) return null;
    const rels = new Map<string, PptxRel>();
    const list = await this.text(name.replace(/([^/]+)$/, "_rels/$1.rels"));
    for (const { attrs } of list ? elementsOf(readXml(list)) : []) {
      const outside = attrs.TargetMode === "External";
      if (attrs.Id && attrs.Target !== undefined) rels.set(attrs.Id, { kind: attrs.Type?.split("/").pop() ?? "", target: outside ? attrs.Target : within(name, attrs.Target), outside });
    }
    const root = readXml(xml);
    settle(root);
    return { name, root, rels };
  }

  /** A part's XML: in UTF-8, or UTF-16 when it starts so. */
  private async text(name: string): Promise<string | null> {
    const bytes = await this.zip.file(name)?.async("uint8array");
    if (!bytes) return null;
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
    return new TextDecoder(wide).decode(bytes);
  }
}

/** What a part points to, by what it is, or by its number there. */
export function relOf(part: PptxPart, kind: string, id?: string): PptxRel | undefined {
  if (id !== undefined) return part.rels.get(id);
  return [...part.rels.values()].find((one) => one.kind === kind && !one.outside);
}

/** A relationship's target as a name in the package: from the part's own folder, or from the top. */
function within(from: string, target: string): string {
  const path = target.replace(/\\/g, "/").replace(/[?#].*$/, "");
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const one of path.split("/")) {
    if (one === "..") parts.pop();
    else if (one && one !== ".") parts.push(one);
  }
  const name = parts.join("/");
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * What a part says in two ways (`mc:AlternateContent`: new Office's, then one for any other) settled on one. The
 * second is a picture or plain shapes for what a deck has nothing like: ink, 3D models, equations, zooms. A new kind of
 * chart is kept as it is: its second is only words saying it can't be shown. A transition or animations said in two
 * ways stay in both: pptx-motion takes what ours come closest to.
 */
function settle(node: XmlNode) {
  for (let index = 0; index < node.children.length; index++) {
    const child = node.children[index]!;
    if (typeof child === "string") continue;
    if (child.name === "mc:AlternateContent") {
      const first = childOf(child, "mc:Choice");
      if (elementsOf(first).some((one) => one.name === "p:transition" || one.name === "p:timing")) continue;
      const other = childOf(child, "mc:Fallback");
      const chosen = /^cx\d*$/.test(first?.attrs.Requires ?? "") || !elementsOf(other).length ? first : other;
      node.children.splice(index, 1, ...(chosen?.children ?? []));
      index -= 1;
      continue;
    }
    settle(child);
  }
}
