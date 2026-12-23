import { deckTextDoc, deckTextParagraphs, type DeckElement, type DeckParagraph } from "@oneverse/core";
import { Mark, Node, type Editor } from "@tiptap/core";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { deckParagraphStyle, deckRunStyle, deckTextBoxStyle, useDeckTextLift, type DeckLook } from "@oneverse/screen/components/deck-slide";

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
  return <EditorContent editor={editor} className="deck-text-editor cursor-text select-text" style={{ width: "100%", height: "100%", ...deckTextBoxStyle(element, look, lift) }} />;
}

/** CSS properties as an element's `style` attribute (ProseMirror renders plain HTML). */
function cssText(style: CSSProperties): string {
  const unitless = new Set(["lineHeight", "fontWeight", "opacity", "flexShrink"]);
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${typeof value === "number" && !unitless.has(key) ? `${value}px` : value}`)
    .join(";");
}

const PARAGRAPH_ATTRS = ["align", "list", "level", "lineHeight", "spaceBefore", "spaceAfter"] as const;
const STYLE_ATTRS = ["color", "size", "font", "letterSpacing", "outline"] as const;
const plain = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, { default: null, rendered: false }])) as Record<K, { default: null; rendered: false }>;
const defined = (attrs: Record<string, unknown>) => Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== null && value !== undefined));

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
      addAttributes: () => plain(PARAGRAPH_ATTRS),
      parseHTML: () => [{ tag: "p" }, { tag: "li" }, { tag: "h1" }, { tag: "h2" }, { tag: "h3" }, { tag: "div" }],
      renderHTML: ({ node }) => {
        const runs = node.children.map((child) => ({ text: child.text ?? "\n", ...defined(child.marks.find((mark) => mark.type.name === "textStyle")?.attrs ?? {}) }));
        const paragraph = { runs, ...defined(node.attrs) } as DeckParagraph;
        return ["p", { style: cssText(deckParagraphStyle(paragraph, false, !!paragraph.list, size)), ...(paragraph.list ? { "data-list": paragraph.list } : {}) }, 0];
      },
      addKeyboardShortcuts() {
        const atListStart = () => {
          const { selection } = this.editor.state;
          return selection.empty && selection.$from.parentOffset === 0 && !!selection.$from.parent.attrs.list;
        };
        const level = (by: number) => {
          const { $from } = this.editor.state.selection;
          if (!$from.parent.attrs.list) return false;
          return this.editor.commands.updateAttributes("paragraph", { level: Math.max(0, Math.min(8, ($from.parent.attrs.level ?? 0) + by)) || null });
        };
        return {
          // Backspace at an item's start makes it a plain paragraph first, as in PowerPoint.
          Backspace: () => (atListStart() ? this.editor.commands.updateAttributes("paragraph", { list: null, level: null }) : false),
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
      addAttributes: () => plain(STYLE_ATTRS),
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

/** A run style set on the words chosen; null takes it off (the box's own look shows). */
export function setTextStyle(editor: Editor, change: Partial<Record<(typeof STYLE_ATTRS)[number], string | number | null>>) {
  const current = editor.getAttributes("textStyle");
  const next = defined({ ...current, ...change });
  const chain = editor.chain();
  if (Object.keys(next).length) chain.setMark("textStyle", { ...Object.fromEntries(STYLE_ATTRS.map((key) => [key, null])), ...next });
  else chain.unsetMark("textStyle");
  chain.run();
}
