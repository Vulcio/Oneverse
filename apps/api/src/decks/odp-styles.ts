import { childOf, elementsOf, lengthOf, shareOf, type OdpNode } from "./odp-xml.js";

/** What a style says of one kind of thing (a paragraph, words, a shape), by the standard's names. */
export type OdpProps = Record<string, string>;
export type OdpPropKind = "graphic" | "paragraph" | "text" | "page" | "cell" | "column" | "row" | "layout" | "chart";

/** A style: what it says itself, and what it takes the rest from. */
export interface OdpStyle {
  name: string;
  display: string;
  family: string;
  parent: string | undefined;
  props: Partial<Record<OdpPropKind, OdpProps>>;
  /** The lists its words are in: by name, or its own. */
  listName?: string;
  lists?: OdpNode;
  /** Made for one shape or run ("automatic"), rather than one of the named ones. */
  own: boolean;
}

/** Which file a style is asked from: a slide's own are in the content, a master's in the styles; the named ones are for both. */
export type OdpScope = "content" | "styles";

const KINDS: Record<string, OdpPropKind> = {
  "style:graphic-properties": "graphic",
  "loext:graphic-properties": "graphic",
  "style:paragraph-properties": "paragraph",
  "style:text-properties": "text",
  "style:drawing-page-properties": "page",
  "style:table-cell-properties": "cell",
  "style:table-column-properties": "column",
  "style:table-row-properties": "row",
  "style:page-layout-properties": "layout",
  "style:chart-properties": "chart",
};
const MOST_PARENTS = 30;

/** The styles of a presentation (its content.xml and styles.xml), and the gradients, pictures and lists they name. */
export class OdpStyles {
  private readonly named = new Map<string, OdpStyle>();
  private readonly automatic: Record<OdpScope, Map<string, OdpStyle>> = { content: new Map(), styles: new Map() };
  private readonly defaults = new Map<string, OdpStyle>();
  private readonly lists: Record<OdpScope | "named", Map<string, OdpNode>> = { content: new Map(), styles: new Map(), named: new Map() };
  private readonly things = new Map<string, OdpNode>();
  private readonly fonts = new Map<string, string>();

  constructor(content: OdpNode | undefined, styles: OdpNode | undefined) {
    this.read(childOf(styles, "office:styles"), this.named, this.lists.named, false);
    this.read(childOf(styles, "office:automatic-styles"), this.automatic.styles, this.lists.styles, true);
    this.read(childOf(content, "office:automatic-styles"), this.automatic.content, this.lists.content, true);
    for (const face of [styles, content].flatMap((part) => elementsOf(childOf(part, "office:font-face-decls")))) {
      const family = fontOf(face.attrs["svg:font-family"]);
      if (face.attrs["style:name"] && family) this.fonts.set(face.attrs["style:name"], family);
    }
  }

  private read(from: OdpNode | undefined, styles: Map<string, OdpStyle>, lists: Map<string, OdpNode>, own: boolean) {
    for (const node of elementsOf(from)) {
      const name = node.attrs["style:name"] ?? node.attrs["draw:name"] ?? "";
      if (node.name === "text:list-style") lists.set(name, node);
      else if (node.name.startsWith("draw:")) this.things.set(`${node.name} ${name}`, node);
      else {
        const family = node.name === "style:page-layout" ? "page-layout" : (node.attrs["style:family"] ?? "");
        const style: OdpStyle = { name, display: node.attrs["style:display-name"] ?? name, family, parent: node.attrs["style:parent-style-name"], props: {}, own };
        if (node.attrs["style:list-style-name"]) style.listName = node.attrs["style:list-style-name"];
        for (const one of elementsOf(node)) {
          const kind = KINDS[one.name];
          if (!kind) continue;
          const props = { ...style.props[kind], ...one.attrs };
          const tabs = childOf(one, "style:tab-stops");
          if (tabs) props.tabs = elementsOf(tabs).map((tab) => `${lengthOf(tab.attrs["style:position"]) ?? 0}|${tab.attrs["style:type"] ?? "left"}`).join(";");
          style.props[kind] = props;
          style.lists ??= childOf(one, "text:list-style");
        }
        if (node.name === "style:default-style") this.defaults.set(family, style);
        else styles.set(`${family} ${name}`, style);
      }
    }
  }

  /** A style and those it takes after, the furthest first. */
  chain(family: string, name: string | undefined, scope: OdpScope): OdpStyle[] {
    const found: OdpStyle[] = [];
    // A placeholder's style and a shape's are kept apart, but may take after one another.
    const others = family === "presentation" ? ["presentation", "graphic"] : family === "graphic" ? ["graphic", "presentation"] : [family];
    for (let at = name; at && found.length < MOST_PARENTS; ) {
      const style: OdpStyle | undefined = others.map((one) => (found.length ? undefined : this.automatic[scope].get(`${one} ${at}`)) ?? this.named.get(`${one} ${at}`)).find((one) => one);
      if (!style || found.includes(style)) break;
      found.unshift(style);
      at = style.parent;
    }
    return found;
  }

  usual(family: string): OdpStyle[] {
    const style = this.defaults.get(family);
    return style ? [style] : [];
  }

  /** A gradient, picture, dash… by its kind (`draw:gradient`) and name. */
  thing(kind: string, name: string | undefined): OdpNode | undefined {
    return name ? this.things.get(`${kind} ${name}`) : undefined;
  }

  list(name: string | undefined, scope: OdpScope): OdpNode | undefined {
    return name ? (this.lists[scope].get(name) ?? this.lists.named.get(name)) : undefined;
  }

  /** The font words are in: said by its family, or by the name the file gives it. */
  font(props: OdpProps): string | undefined {
    const name = props["style:font-name"];
    return (name && (this.fonts.get(name) ?? fontOf(name))) || fontOf(props["fo:font-family"]);
  }
}

const fontOf = (family: string | undefined) => {
  const [, quoted] = /^\s*(?:'([^']*)'|"([^"]*)")/.exec(family ?? "") ?? [];
  return (quoted ?? family?.split(/[,;]/)[0] ?? "").replace(/["']/g, "").trim() || undefined;
};

/** What several say together, the nearest last: a size in percent is a share of the one before it. */
export function together(styles: OdpStyle[], kind: OdpPropKind): OdpProps {
  return styles.reduce<OdpProps>((all, style) => over(all, style.props[kind]), {});
}

/** One's looks over another's. */
export function over(under: OdpProps, own: OdpProps | undefined): OdpProps {
  if (!own) return under;
  const next = { ...under, ...own };
  const share = shareOf(own["fo:font-size"]);
  const before = lengthOf(under["fo:font-size"]);
  if (share !== undefined && before) next["fo:font-size"] = `${(before * share) / 12700}pt`;
  // The colour that suits what's behind the words, or one of their own: whichever was said last.
  if (own["style:use-window-font-color"] === "true" && !own["fo:color"]) delete next["fo:color"];
  else if (own["fo:color"] && own["style:use-window-font-color"] !== "true") delete next["style:use-window-font-color"];
  if (own["fo:font-family"] && !own["style:font-name"]) delete next["style:font-name"];
  return next;
}
