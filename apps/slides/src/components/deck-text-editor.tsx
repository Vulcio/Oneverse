import { DECK_PARAGRAPH_ATTRS, DECK_STYLE_ATTRS, deckShadowCss, deckListItems, deckListMarkers, deckTextDoc, deckTextParagraphs, type DeckElement, type DeckParagraph } from "@oneverse/core";
import { Mark, Node, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { deckMarkerPicture, deckMarkerStyle, deckParagraphStyle, deckRunStyle, deckTabWidth, deckTextBoxStyle, useDeckTextLift, type DeckLook } from "@oneverse/screen/components/deck-slide";

type TextBox = Extract<DeckElement, { kind: "text" }>;

/**
 * Typing on the slide (issue #648): a text box's words in a TipTap editor
 * that looks as screens draw them - each paragraph and run styled by the
 * same functions as `DeckSlideView` - turned into paragraphs again
 * (`deckTextParagraphs`) on every change.
 */
export function DeckTextEditor({ element, look, onChange, onDone, onReady }: { element: TextBox; look: DeckLook; onChange: (paragraphs: DeckParagraph[]) => void; onDone: () => void; onReady: (editor: Editor | null) => void }) {
  const handlers = useRef({ onChange, onDone });
  handlers.current = { onChange, onDone };
  // Made once: the editor lives as long as this box is typed in, and the words come from it from then on.
  const [options] = useState(() => ({
    extensions: [...deckTextExtensions(look, element.size, () => handlers.current.onDone()), ...(element.placeholder ? [Placeholder.configure({ placeholder: element.placeholder })] : [])],
    content: deckTextDoc(element.paragraphs),
    immediatelyRender: false,
    autofocus: "end" as const,
    editorProps: { attributes: { "data-testid": "text-editor", spellcheck: "true" } },
    onUpdate: ({ editor: current }: { editor: Editor }) => handlers.current.onChange(deckTextParagraphs(current.getJSON())),
  }));
  const editor = useEditor(options, []);
  const lift = useDeckTextLift(element, look);
  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);
  return <EditorContent editor={editor} className="deck-text-editor cursor-text select-text" style={{ width: "100%", height: "100%", ...deckTextBoxStyle(element, look, lift), filter: deckShadowCss(element.shadow, look.brandColors) }} />;
}

/** CSS properties as an element's `style` attribute (ProseMirror renders plain HTML). */
function cssText(style: CSSProperties): string {
  const unitless = new Set(["lineHeight", "fontWeight", "opacity", "flexShrink"]);
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${typeof value === "number" && !unitless.has(key) ? `${value}px` : value}`)
    .join(";");
}

const plain = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, { default: null, rendered: false }])) as Record<K, { default: null; rendered: false }>;
const defined = (attrs: Record<string, unknown>) => Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== null && value !== undefined));

const paragraphOf = (node: ProseMirrorNode): DeckParagraph => deckTextParagraphs({ type: "doc", content: [node.toJSON()] })[0]!;

/** Each list item's bullet or number, as screens draw it, in its `data-marker` (app.css shows it before the words). */
function listMarkers(look: DeckLook, size: number) {
  const drawn = (doc: ProseMirrorNode) => {
    const paragraphs = doc.children.map(paragraphOf);
    // Shown on an empty item too while typing: it says a list goes on there.
    const markers = deckListMarkers(paragraphs.map((paragraph) => (paragraph.list && !paragraph.runs.some((run) => run.text.trim()) ? { ...paragraph, runs: [{ text: "x" }] } : paragraph)));
    const found: Decoration[] = [];
    doc.forEach((node, from, index) => {
      const marker = markers[index];
      if (!marker) return;
      const style = Object.entries(deckMarkerStyle(paragraphs[index]!, size, look)).flatMap(([key, value]) => (value === undefined ? [] : [`--marker-${key}:${key === "fontSize" ? `${value}px` : value}`]));
      const picture = deckMarkerPicture(paragraphs[index]!, look);
      if (picture) style.push(`--marker-picture:url(${JSON.stringify(picture)})`);
      found.push(Decoration.node(from, from + node.nodeSize, { "data-marker": marker, ...(picture ? { "data-marker-picture": "" } : {}), style: style.join(";") }));
    });
    return DecorationSet.create(doc, found);
  };
  return new Plugin<DecorationSet>({
    state: { init: (_, state) => drawn(state.doc), apply: (change, before) => (change.docChanged ? drawn(change.doc) : before) },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
}

/** Words that say no more than their box, in a paragraph with others of another size: the size screens draw them with (`deckRunStyle`). */
function wordsInParagraph(look: DeckLook, size: number) {
  const drawn = (doc: ProseMirrorNode) => {
    const found: Decoration[] = [];
    doc.forEach((node, from) => {
      const paragraph = paragraphOf(node);
      let before: { size?: number; script?: "super" | "sub" } = {};
      node.descendants((child, at) => {
        // A line break is as big as the words before it, unless it says so itself.
        const same = child.type.name === "hardBreak" && !child.marks.length;
        const run = same ? before : defined(child.marks.find((mark) => mark.type.name === "textStyle")?.attrs ?? {}) as typeof before;
        const { fontSize } = deckRunStyle({ size: run.size, script: run.script }, look, paragraph, size);
        const style = run.size && !same ? "" : cssText({ fontSize: typeof fontSize === "number" ? fontSize : undefined });
        before = run;
        if (style) found.push(Decoration.inline(from + 1 + at, from + 1 + at + child.nodeSize, { style }));
      });
    });
    return DecorationSet.create(doc, found);
  };
  return new Plugin<DecorationSet>({
    state: { init: (_, state) => drawn(state.doc), apply: (change, before) => (change.docChanged ? drawn(change.doc) : before) },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
}

const TAB_WIDTHS = new PluginKey<DecorationSet>("tabWidths");

/** Tabs that stop where their paragraph says, as screens place them: measured once the words are laid out, then drawn that wide. */
function placedTabs() {
  const measure = (view: EditorView): Decoration[] =>
    view.state.doc.children.flatMap((node, index) => {
      const paragraph = paragraphOf(node);
      const line = view.dom.children[index];
      if (!(paragraph.tabs?.length || paragraph.tabEvery) || !(line instanceof HTMLElement)) return [];
      const from = view.posAtDOM(line, 0);
      const spans = [...line.querySelectorAll<HTMLElement>("[data-tab]")];
      const places: number[] = [];
      node.descendants((child, at) => {
        if (child.isText) for (let i = 0; i < child.text!.length; i++) if (child.text![i] === "\t") places.push(from + at + i);
      });
      // Not drawn as tabs yet: their widths come next time.
      if (spans.length !== places.length) return places.map((at) => tab(at, 0));
      let moved = 0;
      return places.map((at, one) => {
        const span = spans[one]!;
        const next = spans[one + 1];
        const start = span.offsetLeft - line.offsetLeft;
        const after = start + span.offsetWidth;
        // Up to the next tab, or the paragraph's end.
        let words = next ? next.offsetLeft - line.offsetLeft - after : 0;
        if (!next) {
          const range = document.createRange();
          range.setStartAfter(span);
          range.setEndAfter(line.lastChild!);
          words = range.getBoundingClientRect().width / (line.getBoundingClientRect().width / line.offsetWidth || 1);
        }
        const width = Math.round(deckTabWidth(paragraph, start + moved, Math.max(0, words)));
        moved += width - span.offsetWidth;
        return tab(at, width);
      });
    });
  const tab = (at: number, width: number) => Decoration.inline(at, at + 1, { "data-tab": "", style: `display:inline-block;overflow:hidden;vertical-align:bottom;width:${width}px` }, { width });
  const said = (tabs: Decoration[]) => tabs.map((one) => `${one.from}:${(one.spec as { width: number }).width}`).join();
  return new Plugin<DecorationSet>({
    key: TAB_WIDTHS,
    state: {
      init: () => DecorationSet.empty,
      apply: (change, before) => (change.getMeta(TAB_WIDTHS) as DecorationSet | undefined) ?? before.map(change.mapping, change.doc),
    },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
    view: (first) => {
      let turns = 0;
      const place = (view: EditorView) => {
        if (view.isDestroyed || view.composing) return;
        const tabs = measure(view);
        const now = said(tabs);
        // Settled, or going round (a tab whose line breaks where it's wide enough to).
        if (now === said(TAB_WIDTHS.getState(view.state)!.find()) || turns > 4) return void (turns = 0);
        turns++;
        view.dispatch(view.state.tr.setMeta(TAB_WIDTHS, DecorationSet.create(view.state.doc, tabs)).setMeta("addToHistory", false));
      };
      const frame = requestAnimationFrame(() => place(first));
      return { update: place, destroy: () => cancelAnimationFrame(frame) };
    },
  });
}

/** What a paragraph out of its list no longer says. */
export const NO_LIST = { list: null, level: null, marker: null, numbering: null, start: null, indent: null, firstLine: null };

/** The editor's schema: exactly what a deck's text can hold (see `deckTextDoc`). */
function deckTextExtensions(look: DeckLook, size: number, done: () => void) {
  const runMark = (name: string, run: Record<string, boolean>, tags: string[], key?: string) =>
    Mark.create({
      name,
      parseHTML: () => tags.map((tag) => ({ tag })),
      renderHTML: () => ["span", { style: cssText(deckRunStyle(run, look)) }, 0],
      addKeyboardShortcuts() {
        return key ? { [key]: () => this.editor.commands.toggleMark(name) } : {};
      },
    });
  return [
    Node.create({ name: "doc", topNode: true, content: "paragraph+" }),
    Node.create({
      name: "paragraph",
      group: "block",
      content: "inline*",
      addAttributes: () => plain(DECK_PARAGRAPH_ATTRS),
      parseHTML: () => [{ tag: "p" }, { tag: "li" }, { tag: "h1" }, { tag: "h2" }, { tag: "h3" }, { tag: "div" }],
      renderHTML: ({ node }) => {
        const paragraph = paragraphOf(node);
        return ["p", { style: cssText(deckParagraphStyle(paragraph, false, !!paragraph.list, size)), ...(paragraph.list ? { "data-list": paragraph.list } : {}), ...(paragraph.lineExact ? { "data-line-exact": "" } : {}) }, 0];
      },
      addProseMirrorPlugins: () => [listMarkers(look, size), wordsInParagraph(look, size), placedTabs()],
      addKeyboardShortcuts() {
        const atListStart = () => {
          const { selection } = this.editor.state;
          return selection.empty && selection.$from.parentOffset === 0 && !!selection.$from.parent.attrs.list;
        };
        const level = (by: number) => {
          const { attrs } = this.editor.state.selection.$from.parent;
          if (!attrs.list) return false;
          const to = Math.max(0, Math.min(8, (attrs.level ?? 0) + by));
          // One that says where its words start moves by the room a level takes.
          const indent = attrs.indent === null ? {} : { indent: Math.max(0, attrs.indent + (to - (attrs.level ?? 0)) * 1.2 * size) };
          return this.editor.commands.updateAttributes("paragraph", { level: to || null, ...indent });
        };
        return {
          // Backspace at an item's start makes it a plain paragraph first, as in PowerPoint.
          Backspace: () => (atListStart() ? this.editor.commands.updateAttributes("paragraph", NO_LIST) : false),
          // All the words, inside the paragraphs: typed over, the first paragraph keeps its look (alignment, list).
          "Mod-a": () => this.editor.commands.setTextSelection({ from: 1, to: this.editor.state.doc.content.size - 1 }),
          Tab: () => level(1),
          "Shift-Tab": () => level(-1),
          Escape: () => {
            done();
            return true;
          },
        };
      },
    }),
    Node.create({ name: "text", group: "inline" }),
    Node.create({
      name: "hardBreak",
      group: "inline",
      inline: true,
      selectable: false,
      parseHTML: () => [{ tag: "br" }],
      renderHTML: () => ["br"],
      addKeyboardShortcuts() {
        return { "Shift-Enter": () => this.editor.commands.insertContent({ type: "hardBreak" }) };
      },
    }),
    runMark("bold", { bold: true }, ["strong", "b"], "Mod-b"),
    runMark("italic", { italic: true }, ["em", "i"], "Mod-i"),
    runMark("underline", { underline: true }, ["u"], "Mod-u"),
    Mark.create({
      name: "link",
      inclusive: false,
      addAttributes: () => ({ href: { default: null, parseHTML: (element) => element.getAttribute("href") } }),
      parseHTML: () => [{ tag: "a[href]" }],
      // Underlined, as screens draw it, but not a link to follow while typing.
      renderHTML: ({ HTMLAttributes }) => ["span", { style: cssText(deckRunStyle({ link: String(HTMLAttributes.href ?? "") }, look)), "data-href": HTMLAttributes.href }, 0],
    }),
    Mark.create({
      name: "textStyle",
      addAttributes: () => plain(DECK_STYLE_ATTRS),
      renderHTML: ({ mark }) => ["span", { style: cssText(deckRunStyle(defined(mark.attrs), look)) }, 0],
    }),
    UndoRedo,
  ];
}

/** The look of the words chosen (or where the caret is): what a run's style says, merged over its marks. */
export function textLookAt(editor: Editor) {
  const style = editor.getAttributes("textStyle") as { color?: string | null; size?: number | null; font?: string | null };
  const paragraph = editor.getAttributes("paragraph") as Pick<DeckParagraph, "align" | "list">;
  return { bold: editor.isActive("bold"), italic: editor.isActive("italic"), underline: editor.isActive("underline"), color: style.color ?? null, size: style.size ?? null, font: style.font ?? null, align: paragraph.align ?? null, list: paragraph.list ?? null };
}

/** The list item the caret is in, and what's said of it; null out of a list. */
export function listItemAt(editor: Editor): DeckParagraph | null {
  const { $from } = editor.state.selection;
  const item = $from.depth ? paragraphOf($from.node(1)) : null;
  return item?.list ? item : null;
}

/** Something said of the whole list the caret is in (its bullet, its numbering, the number it starts at). */
export function setListLook(editor: Editor, change: (item: DeckParagraph) => Partial<Record<(typeof DECK_PARAGRAPH_ATTRS)[number], unknown>>) {
  const { state, view } = editor;
  const paragraphs = state.doc.children.map(paragraphOf);
  const items = new Set(deckListItems(paragraphs, state.selection.$from.index(0)));
  const transaction = state.tr;
  state.doc.forEach((node, from, index) => {
    if (items.has(index)) transaction.setNodeMarkup(from, undefined, { ...node.attrs, ...change(paragraphs[index]!) });
  });
  view.dispatch(transaction);
}

/** A run style set on the words chosen; null takes it off (the box's own look shows). */
export function setTextStyle(editor: Editor, change: Partial<Record<(typeof DECK_STYLE_ATTRS)[number], string | number | null>>) {
  const current = editor.getAttributes("textStyle");
  const next = defined({ ...current, ...change });
  const chain = editor.chain();
  if (Object.keys(next).length) chain.setMark("textStyle", { ...Object.fromEntries(DECK_STYLE_ATTRS.map((key) => [key, null])), ...next });
  else chain.unsetMark("textStyle");
  chain.run();
}
