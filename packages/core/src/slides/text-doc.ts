import type { DeckParagraph, DeckTextRun } from "./index.js";

/**
 * A text box's paragraphs as a rich-text editor's document (ProseMirror JSON,
 * what TipTap edits) and back, losing nothing (issue #648): a paragraph node
 * per paragraph, its look in its attributes (flat: a list item is a paragraph
 * with `list` and `level`, as in the deck); a text node per run, its look in
 * marks (bold, italic, underline, link, textStyle for colour, size, font and
 * letter spacing); a line break inside a paragraph a hardBreak, with marks
 * when it doesn't look like the words before it (an empty line's own size).
 */
export interface DeckTextNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DeckTextNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/** What a paragraph and a run's style say, each an attribute in the editor. */
export const DECK_PARAGRAPH_ATTRS = ["align", "list", "level", "lineHeight", "lineExact", "spaceBefore", "spaceAfter", "marker", "numbering", "start", "indent", "firstLine", "tabs", "tabEvery"] as const;
export const DECK_STYLE_ATTRS = ["color", "size", "font", "letterSpacing", "outline", "script"] as const;

export function deckTextDoc(paragraphs: DeckParagraph[]): DeckTextNode {
  const list = paragraphs.length ? paragraphs : [{ runs: [] }];
  return {
    type: "doc",
    content: list.map((paragraph) => {
      const attrs = Object.fromEntries(DECK_PARAGRAPH_ATTRS.map((key) => [key, paragraph[key] ?? null]));
      const content = paragraph.runs.flatMap((run, index) => runNodes(run, paragraph.runs[index - 1]));
      return { type: "paragraph", attrs, ...(content.length ? { content } : {}) };
    }),
  };
}

function runNodes(run: DeckTextRun, before: DeckTextRun | undefined): DeckTextNode[] {
  const marks = [
    ...(run.bold ? [{ type: "bold" }] : []),
    ...(run.italic ? [{ type: "italic" }] : []),
    ...(run.underline ? [{ type: "underline" }] : []),
    ...(run.link ? [{ type: "link", attrs: { href: run.link } }] : []),
    ...(DECK_STYLE_ATTRS.some((key) => run[key] !== undefined) ? [{ type: "textStyle", attrs: Object.fromEntries(DECK_STYLE_ATTRS.map((key) => [key, run[key] ?? null])) }] : []),
  ];
  const plain = [{ type: "textStyle", attrs: Object.fromEntries(DECK_STYLE_ATTRS.map((key) => [key, null])) }];
  const own = run.text.startsWith("\n") && !(before ? sameLook(before, run) : !marks.length);
  return run.text.split("\n").flatMap((part, index) => [...(index > 0 ? [{ type: "hardBreak", ...(own && index === 1 ? { marks: marks.length ? marks : plain } : {}) }] : []), ...(part ? [{ type: "text", text: part, ...(marks.length ? { marks } : {}) }] : [])]);
}

/** The editor's document as paragraphs: runs with the same look joined. */
export function deckTextParagraphs(doc: DeckTextNode): DeckParagraph[] {
  return (doc.content ?? [])
    .filter((node) => node.type === "paragraph")
    .map((node) => {
      const paragraph: DeckParagraph = { runs: [] };
      for (const key of DECK_PARAGRAPH_ATTRS) {
        const value = node.attrs?.[key];
        if (value !== null && value !== undefined) (paragraph as Record<string, unknown>)[key] = value;
      }
      for (const child of node.content ?? []) {
        const run: DeckTextRun = child.type === "hardBreak" ? child.marks?.length ? { ...runOf(child), text: "\n" } : { ...lookOf(paragraph.runs.at(-1)), text: "\n" } : child.type === "text" ? runOf(child) : { text: "" };
        if (!run.text) continue;
        const last = paragraph.runs.at(-1);
        if (last && sameLook(last, run)) last.text += run.text;
        else paragraph.runs.push(run);
      }
      return paragraph;
    });
}

function runOf(node: DeckTextNode): DeckTextRun {
  const run: DeckTextRun = { text: node.text ?? "" };
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") run.bold = true;
    else if (mark.type === "italic") run.italic = true;
    else if (mark.type === "underline") run.underline = true;
    else if (mark.type === "link" && typeof mark.attrs?.href === "string" && mark.attrs.href) run.link = mark.attrs.href;
    else if (mark.type === "textStyle") {
      for (const key of DECK_STYLE_ATTRS) {
        const value = mark.attrs?.[key];
        if (value !== null && value !== undefined) (run as Record<string, unknown>)[key] = value;
      }
    }
  }
  return run;
}

const lookOf = (run: DeckTextRun | undefined): Omit<DeckTextRun, "text"> => {
  if (!run) return {};
  const look: Partial<DeckTextRun> = { ...run };
  delete look.text;
  return look;
};

function sameLook(a: DeckTextRun, b: DeckTextRun): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((key) => key !== "text"));
  return [...keys].every((key) => a[key as keyof DeckTextRun] === b[key as keyof DeckTextRun]);
}
