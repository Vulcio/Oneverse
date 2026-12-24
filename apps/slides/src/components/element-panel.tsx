import { DECK_SHADOWS, type DeckShadow, DECK_FONT_CHOICES, DECK_NUMBERINGS, deckNumber, deckReadVideoTime, deckVideoTime, deckYouTubeAddress, deckYouTubeLink, type DeckAlign, type DeckBrandView, type DeckElement, type DeckTheme, type DeckLineEnd, type DeckNumbering, type DeckParagraph } from "@oneverse/core";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, ArrowDownToLine, ArrowUpToLine, Bold, BringToFront, Copy, Crop, ExternalLink, Group as GroupIcon, Italic, List, ListOrdered, SendToBack, Trash2, Underline, Ungroup } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { FilterLook } from "#/components/filter-look";
import { WidgetOptions } from "#/components/widget-options";
import { listItemAt, NO_LIST, setListLook, setTextStyle, textLookAt } from "#/components/deck-text-editor";
import { groupText } from "@oneverse/ui/lib/texts";

type TextBox = Extract<DeckElement, { kind: "text" }>;
type Shape = Extract<DeckElement, { kind: "shape" }>;
type Picture = Extract<DeckElement, { kind: "picture" }>;
type Passage = Extract<DeckElement, { kind: "passage" }>;
type Video = Extract<DeckElement, { kind: "video" }>;
type YouTube = Extract<DeckElement, { kind: "youtube" }>;
type Widget = Extract<DeckElement, { kind: "widget" }>;
type Sound = Extract<DeckElement, { kind: "sound" }>;
type Html = Extract<DeckElement, { kind: "html" }>;
type QuizPart = Extract<DeckElement, { kind: "question" | "choices" | "join" | "countdown" | "media" }>;
/** A change to the chosen elements; `field` names what's being changed, so typing in it is undone as one. */
type Change = (edit: (element: DeckElement) => DeckElement, field?: string) => void;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The deck's brand kit, for the colour and font pickers. */
const BrandContext = createContext<DeckBrandView | null>(null);
/** The deck's own theme (issue #720: a PowerPoint's): its colours and fonts offered beside the brand's. */
const ThemeContext = createContext<DeckTheme | null>(null);
/** Every value (Advanced), or the brand's styles and a few choices (Simple, issue #690); and the slide's size, for the styles' sizes. */
const ModeContext = createContext<{ advanced: boolean; size: { width: number; height: number } }>({ advanced: true, size: { width: 1920, height: 1080 } });

/** The brand's text styles in Simple mode (issue #690): a font role, a size against the slide's height, bold or not. */
const TEXT_STYLES = [
  { id: "title", role: "heading", size: 0.09, bold: true },
  { id: "heading", role: "heading", size: 0.065, bold: true },
  { id: "body", role: "body", size: 0.045, bold: false },
  { id: "caption", role: "body", size: 0.03, bold: false },
] as const;
/** Simple mode's sizes, against the slide's height. */
const TEXT_SIZES = [
  ["S", 0.035],
  ["M", 0.05],
  ["L", 0.07],
  ["XL", 0.1],
] as const;

/**
 * What's chosen on the slide (issue #648): where it is and how big, its own
 * look (a text box's words, a shape's fill and line, a picture's fit), and
 * its place in the stack. With several chosen, what they share.
 */
export function ElementPanel({
  elements,
  brand,
  theme,
  editor,
  cropping,
  onChange,
  onArrange,
  onAlign,
  onDistribute,
  onGroup,
  onCrop,
  onDuplicate,
  onDelete,
  notice,
  fill,
  slides = [],
  advanced = true,
  slideSize = { width: 1920, height: 1080 },
  className,
}: {
  elements: DeckElement[];
  brand: DeckBrandView | null;
  /** The deck's own theme, offered beside the brand's colours and fonts. */
  theme?: DeckTheme | null;
  editor: Editor | null;
  /** The element being typed into or cropped. */
  cropping: string | null;
  onChange: Change;
  onArrange: (to: "front" | "back" | "forward" | "backward") => void;
  onAlign: (to: DeckAlign) => void;
  onDistribute: (axis: "x" | "y") => void;
  /** Make the chosen one group (true), or undo their groups. */
  onGroup: (together: boolean) => void;
  /** Start or end cropping a picture by hand. */
  onCrop: (id: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Something to say about what's chosen (a text that's hard to read, issue #686). */
  notice?: ReactNode;
  /** What puts a picture or a video in a template's place for one (issue #680). */
  fill?: ReactNode;
  /** The deck's other slides, one of which what's chosen can go to when pressed (issue #768). */
  slides?: { id: string; name: string; hidden: boolean }[];
  /** Every value, or Simple mode's few (issue #690). */
  advanced?: boolean;
  slideSize?: { width: number; height: number };
  className?: string;
}) {
  const { t } = useTranslation();
  const single = elements.length === 1 ? elements[0]! : null;
  const kinds = new Set(elements.map((element) => (element.kind === "shape" ? (element.shape === "line" ? "line" : "shape") : element.kind)));
  const only = kinds.size === 1 ? [...kinds][0] : null;
  // What moves as one: each element, or each group.
  const units = new Set(elements.map((element) => element.group ?? element.id)).size;
  const grouped = elements.some((element) => element.group);
  return (
    <BrandContext.Provider value={brand}>
    <ThemeContext.Provider value={theme ?? null}>
    <ModeContext.Provider value={{ advanced, size: slideSize }}>
    <aside className={cn("flex min-h-0 flex-col gap-5 overflow-y-auto p-4", className)} data-testid="element-panel" data-mode={advanced ? "advanced" : "simple"}>
      <h2 className="text-sm font-medium">{single?.kind === "widget" ? t(`screens.widgetKinds.${single.widget}.name`) : only === "html" && single?.kind === "html" && single.box ? t(single.part ? "slidesApp.htmlPiece.partName" : "slidesApp.htmlPiece.name") : single ? t(`slidesApp.kind.${single.kind === "shape" ? single.shape : single.kind}`) : t("slidesApp.chosen", { count: elements.length })}</h2>

      {notice}
      {fill}

      {single && advanced ? <Placement element={single} onChange={onChange} /> : null}

      {only === "text" ? <TextLook boxes={elements as TextBox[]} editor={editor} onChange={onChange} /> : null}
      {only === "shape" || only === "line" ? <ShapeLook shapes={elements as Shape[]} line={only === "line"} onChange={onChange} /> : null}
      {only === "video" || only === "youtube" ? <VideoLook videos={elements as (Video | YouTube)[]} onChange={onChange} /> : null}
      {only === "sound" ? <SoundLook sounds={elements as Sound[]} onChange={onChange} /> : null}
      {single?.kind === "html" ? <HtmlLook html={single} onChange={onChange} /> : null}
      {only === "widget" ? <WidgetLook widgets={elements as Widget[]} onChange={onChange} /> : null}
      {only === "passage" ? <PassageLook passages={elements as Passage[]} onChange={onChange} /> : null}
      {only === "question" || only === "choices" || only === "join" || only === "countdown" || only === "media" ? <QuizPartLook parts={elements as QuizPart[]} onChange={onChange} /> : null}
      {only === "picture" ? <PictureLook pictures={elements as Picture[]} cropping={single && cropping === single.id ? single.id : null} onCrop={single && !(single as Picture).path ? () => onCrop(single.id) : undefined} onChange={onChange} /> : null}
      {only === "picture" || only === "video" ? <ElementFilter elements={elements as (Picture | Video)[]} onChange={onChange} /> : null}

      {elements.every((element) => SHADOWED.includes(element.kind)) ? <ShadowLook elements={elements} onChange={onChange} /> : null}

      {slides.length && elements.every((element) => element.kind !== "html" && element.kind !== "sound") ? (
        <Group title={t("slidesApp.goTo.title")}>
          <NativeSelect
            compact
            value={elements.every((element) => element.goTo === elements[0]!.goTo) ? (slides.find((one) => one.id === elements[0]!.goTo)?.id ?? "") : ""}
            onChange={(event) => {
              const goTo = event.target.value;
              onChange((element) => clean({ ...element, goTo: goTo || undefined }));
            }}
            aria-label={t("slidesApp.goTo.title")}
            data-testid="element-go-to"
          >
            <option value="">{t("slidesApp.goTo.none")}</option>
            {slides.map((one) => (
              <option key={one.id} value={one.id}>
                {one.hidden ? t("slidesApp.goTo.hidden", { name: one.name }) : one.name}
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{t("slidesApp.goTo.hint")}</p>
        </Group>
      ) : null}

      <Group title={units > 1 ? t("slidesApp.lineUp") : t("slidesApp.alignOnSlide")}>
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["left", AlignStartVertical],
              ["center", AlignCenterVertical],
              ["right", AlignEndVertical],
              ["top", AlignStartHorizontal],
              ["middle", AlignCenterHorizontal],
              ["bottom", AlignEndHorizontal],
            ] as const
          ).map(([to, Icon]) => (
            <IconButton key={to} label={t(`slidesApp.alignTo.${to}`)} onClick={() => onAlign(to)} testId={`align-${to}`}>
              <Icon />
            </IconButton>
          ))}
          {units > 2 ? (
            <>
              <IconButton label={t("slidesApp.distributeX")} onClick={() => onDistribute("x")} testId="distribute-x">
                <AlignHorizontalSpaceAround />
              </IconButton>
              <IconButton label={t("slidesApp.distributeY")} onClick={() => onDistribute("y")} testId="distribute-y">
                <AlignVerticalSpaceAround />
              </IconButton>
            </>
          ) : null}
        </div>
      </Group>

      <Group title={t("slidesApp.arrange")}>
        <div className="flex flex-wrap gap-1">
          <IconButton label={t("slidesApp.toFront")} onClick={() => onArrange("front")} testId="arrange-front">
            <BringToFront />
          </IconButton>
          <IconButton label={t("slidesApp.forward")} onClick={() => onArrange("forward")} testId="arrange-forward">
            <ArrowUpToLine />
          </IconButton>
          <IconButton label={t("slidesApp.backward")} onClick={() => onArrange("backward")} testId="arrange-backward">
            <ArrowDownToLine />
          </IconButton>
          <IconButton label={t("slidesApp.toBack")} onClick={() => onArrange("back")} testId="arrange-back">
            <SendToBack />
          </IconButton>
          <span className="flex-1" />
          {units > 1 ? (
            <IconButton label={t("slidesApp.group")} onClick={() => onGroup(true)} testId="element-group">
              <GroupIcon />
            </IconButton>
          ) : null}
          {grouped ? (
            <IconButton label={t("slidesApp.ungroup")} onClick={() => onGroup(false)} testId="element-ungroup">
              <Ungroup />
            </IconButton>
          ) : null}
          <IconButton label={t("slidesApp.duplicate")} onClick={onDuplicate} testId="element-duplicate">
            <Copy />
          </IconButton>
          <IconButton label={t("slidesApp.delete")} onClick={onDelete} testId="element-delete">
            <Trash2 />
          </IconButton>
        </div>
      </Group>
    </aside>
    </ModeContext.Provider>
    </ThemeContext.Provider>
    </BrandContext.Provider>
  );
}

/** What can have a shadow: what's drawn on the slide by itself. */
const SHADOWED: DeckElement["kind"][] = ["text", "shape", "picture", "video", "passage", "widget"];

/** The chosen elements' shadow (issue #846): none, one ready made, or, in Advanced, its own. */
function ShadowLook({ elements, onChange }: { elements: DeckElement[]; onChange: Change }) {
  const { t } = useTranslation();
  const { advanced, size } = useContext(ModeContext);
  const { shadow } = elements[0]!;
  // Ready made for a 1080-high slide.
  const scale = size.height / 1080;
  const made = (name: keyof typeof DECK_SHADOWS): DeckShadow => ({ ...DECK_SHADOWS[name], blur: Math.round(DECK_SHADOWS[name].blur * scale), x: Math.round(DECK_SHADOWS[name].x * scale), y: Math.round(DECK_SHADOWS[name].y * scale) });
  const names = Object.keys(DECK_SHADOWS) as (keyof typeof DECK_SHADOWS)[];
  const same = (one: DeckShadow) => !!shadow && (["color", "alpha", "blur", "x", "y"] as const).every((key) => one[key] === shadow[key]);
  const chosen = shadow ? (names.find((name) => same(made(name))) ?? "own") : "none";
  const set = (next: DeckShadow | undefined, field?: string) => onChange((element) => clean({ ...element, shadow: next }), field);
  const number = (key: "blur" | "x" | "y", min: number, max: number) => <NumberField label={t(`slidesApp.shadow.${key}`)} value={shadow![key]} min={min} max={max} onChange={(value) => set({ ...shadow!, [key]: value }, `shadow-${key}`)} testId={`shadow-${key}`} />;
  return (
    <Group title={t("slidesApp.shadow.title")}>
      <NativeSelect compact value={chosen} onChange={(event) => set(event.target.value === "none" ? undefined : event.target.value === "own" ? shadow : made(event.target.value as keyof typeof DECK_SHADOWS))} aria-label={t("slidesApp.shadow.title")} data-testid="element-shadow">
        {["none", ...names, ...(chosen === "own" ? ["own"] : [])].map((name) => (
          <option key={name} value={name}>
            {groupText(t, "slidesApp.shadow", name)}
          </option>
        ))}
      </NativeSelect>
      {advanced && shadow ? (
        <div className="grid grid-cols-2 gap-2">
          <ColorField label={t("slidesApp.shadow.color")} value={shadow.color} onChange={(value) => set({ ...shadow, color: value ?? "#000000" }, "shadow-color")} testId="shadow-color" />
          <NumberField label={t("slidesApp.shadow.alpha")} value={Math.round(shadow.alpha * 100)} min={0} max={100} onChange={(value) => set({ ...shadow, alpha: value / 100 }, "shadow-alpha")} testId="shadow-alpha" />
          {number("blur", 0, 500)}
          {number("x", -1000, 1000)}
          {number("y", -1000, 1000)}
        </div>
      ) : null}
    </Group>
  );
}

/** Where it is, how big, how far turned, how see-through. */
function Placement({ element, onChange }: { element: DeckElement; onChange: Change }) {
  const { t } = useTranslation();
  const field = (key: "x" | "y" | "w" | "h", label: string) => <NumberField label={label} value={element[key]} min={key === "w" || key === "h" ? 0 : -20000} max={20000} onChange={(value) => onChange((current) => ({ ...current, [key]: value }), key)} testId={`element-${key}`} />;
  return (
    <div className="grid grid-cols-2 gap-2">
      {field("x", "X")}
      {field("y", "Y")}
      {field("w", t("slidesApp.width"))}
      {field("h", t("slidesApp.height"))}
      <NumberField label={t("slidesApp.turn")} value={element.rotate ?? 0} min={-360} max={360} onChange={(value) => onChange((current) => ({ ...current, rotate: value || undefined }), "rotate")} testId="element-rotate" />
      <NumberField label={t("slidesApp.opacity")} value={Math.round((element.opacity ?? 1) * 100)} min={0} max={100} onChange={(value) => onChange((current) => ({ ...current, opacity: value >= 100 ? undefined : value / 100 }), "opacity")} testId="element-opacity" />
    </div>
  );
}

/** The bullets offered; a PowerPoint's own is offered too where a list has it. */
/** The bullet's choice when it's a picture (one an import brought): not a sign. */
const PICTURE_BULLET = "picture";
const BULLETS = ["•", "◦", "▪", "–", "→", "➢", "✓", "★", "♪", "✞"];

/** A text box's words: typed into, the words chosen; otherwise the whole box. */
function TextLook({ boxes, editor, onChange }: { boxes: TextBox[]; editor: Editor | null; onChange: Change }) {
  const { t } = useTranslation();
  const { advanced, size: slide } = useContext(ModeContext);
  const brand = useContext(BrandContext);
  const first = boxes[0]!;
  const look = useEditorState({ editor, selector: ({ editor: current }) => (current ? { ...textLookAt(current), item: listItemAt(current), range: !current.state.selection.empty } : null) });
  const typing = editor && look;
  const runs = boxes.flatMap((box) => box.paragraphs.flatMap((paragraph) => paragraph.runs));
  const all = (key: "bold" | "italic" | "underline") => runs.length > 0 && runs.every((run) => run[key]);
  const onText = (edit: (box: TextBox) => TextBox, field?: string) => onChange((element) => (element.kind === "text" ? edit(element) : element), field);
  const everyRun = (edit: (run: TextBox["paragraphs"][number]["runs"][number]) => TextBox["paragraphs"][number]["runs"][number]) => onText((box) => ({ ...box, paragraphs: box.paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map(edit) })) }));
  const everyParagraph = (edit: Partial<DeckParagraph>) => onText((box) => ({ ...box, paragraphs: box.paragraphs.map((paragraph) => clean({ ...paragraph, ...edit })) }));
  const toggle = (key: "bold" | "italic" | "underline") => {
    if (typing) editor.chain().toggleMark(key).run();
    else {
      const on = !all(key);
      everyRun((run) => clean({ ...run, [key]: on || undefined }));
    }
  };
  const align = typing ? (look.align ?? "left") : (first.paragraphs[0]?.align ?? "left");
  const list = typing ? look.list : (first.paragraphs[0]?.list ?? null);
  const setAlign = (value: DeckParagraph["align"]) => (typing ? editor.chain().updateAttributes("paragraph", { align: value === "left" ? null : value }).run() : everyParagraph({ align: value === "left" ? undefined : value }));
  // Out of its list, a paragraph forgets what it said of it; from bullets to numbers (or back), only its sign.
  const setList = (value: DeckParagraph["list"] | null) => {
    const change = value === list ? NO_LIST : { list: value, marker: null, numbering: null, start: null };
    if (typing) editor.chain().updateAttributes("paragraph", change).run();
    else everyParagraph(Object.fromEntries(Object.keys(change).map((key) => [key, change[key as keyof typeof change] ?? undefined])));
  };
  const item = typing ? look.item : (first.paragraphs.find((paragraph) => paragraph.list) ?? null);
  // On the list being typed in; else on the boxes' lists, at its level.
  const onList = (edit: (one: DeckParagraph) => Pick<DeckParagraph, "marker" | "numbering" | "start">, field: string) => {
    const change = (one: DeckParagraph) => ({ marker: undefined, numbering: undefined, start: undefined, ...edit(one) });
    if (typing) setListLook(editor, (one) => Object.fromEntries(Object.entries(change(one)).map(([key, value]) => [key, value ?? null])));
    else onText((box) => ({ ...box, paragraphs: box.paragraphs.map((paragraph) => (paragraph.list === item?.list && (paragraph.level ?? 0) === (item?.level ?? 0) ? clean({ ...paragraph, ...change(paragraph) }) : paragraph)) }), field);
  };
  const withMarker = (one: DeckParagraph, change: Partial<NonNullable<DeckParagraph["marker"]>>) => {
    const marker = clean({ ...one.marker, ...change });
    return { ...one, marker: Object.keys(marker).length ? marker : undefined };
  };
  const listLook = ({ marker, numbering, start }: DeckParagraph) => ({ marker, numbering, start });
  // Typed into with words chosen, size and colour go on those words; otherwise on the box.
  const onWords = typing && look.range;
  return (
    <Group title={t("slidesApp.textLook")}>
      {advanced ? null : (
        // The brand's styles: its heading or body font, at a size for the slide.
        <div className="flex flex-col gap-1" role="group" aria-label={t("slidesApp.panel.styles")}>
          {TEXT_STYLES.map((style) => {
            const font = brand?.fonts[style.role] ? `brand:${style.role}` : undefined;
            const size = Math.round(slide.height * style.size);
            const on = boxes.every((box) => Math.abs(box.size - size) <= 1 && (!font || box.font === font));
            return (
              <button
                key={style.id}
                type="button"
                aria-pressed={on}
                onClick={() => onText((box) => clean({ ...box, size, ...(font ? { font } : {}), paragraphs: box.paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map((run) => clean({ ...run, bold: style.bold || undefined })) })) }))}
                className={cn("flex items-baseline justify-between rounded-md bg-muted/60 px-2.5 py-1.5 text-left hover:bg-muted", on && "bg-primary/10 ring-1 ring-primary")}
                data-testid={`text-style-${style.id}`}
              >
                <span className={cn(style.id === "title" ? "text-lg" : style.id === "heading" ? "text-base" : style.id === "body" ? "text-sm" : "text-xs", style.bold && "font-bold")}>{t(`slidesApp.panel.style.${style.id}`)}</span>
                <span className="text-xs text-muted-foreground">{font ? t(`slidesApp.brandPanel.${style.role}`) : ""}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <IconButton label={t("slidesApp.bold")} pressed={typing ? look.bold : all("bold")} onClick={() => toggle("bold")} testId="text-bold">
          <Bold />
        </IconButton>
        <IconButton label={t("slidesApp.italic")} pressed={typing ? look.italic : all("italic")} onClick={() => toggle("italic")} testId="text-italic">
          <Italic />
        </IconButton>
        <IconButton label={t("slidesApp.underline")} pressed={typing ? look.underline : all("underline")} onClick={() => toggle("underline")} testId="text-underline">
          <Underline />
        </IconButton>
        <span className="mx-1 h-5 w-px bg-border" />
        <IconButton label={t("slidesApp.bullets")} pressed={list === "bullet"} onClick={() => setList("bullet")} testId="text-bullets">
          <List />
        </IconButton>
        <IconButton label={t("slidesApp.numbers")} pressed={list === "number"} onClick={() => setList("number")} testId="text-numbers">
          <ListOrdered />
        </IconButton>
      </div>
      {item ? (
        <div className="grid grid-cols-2 gap-2" data-testid="list-look">
          {item.list === "bullet" ? (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("slidesApp.list.bullet")}
              <NativeSelect compact value={item.marker?.file ? PICTURE_BULLET : (item.marker?.char ?? "•")} onChange={(event) => event.target.value !== PICTURE_BULLET && onList((one) => listLook(withMarker(one, { file: undefined, char: event.target.value === "•" ? undefined : event.target.value })), "list")} data-testid="list-bullet">
                {item.marker?.file ? <option value={PICTURE_BULLET}>{t("slidesApp.list.picture")}</option> : null}
                {[...new Set([...BULLETS, item.marker?.char ?? "•"])].map((sign) => (
                  <option key={sign} value={sign}>
                    {sign}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {t("slidesApp.list.numbering")}
                <NativeSelect compact value={item.numbering ?? "1."} onChange={(event) => onList((one) => ({ ...listLook(one), numbering: event.target.value === "1." ? undefined : (event.target.value as DeckNumbering) }), "list")} data-testid="list-numbering">
                  {DECK_NUMBERINGS.map((numbering) => (
                    <option key={numbering} value={numbering}>
                      {[1, 2, 3].map((number) => deckNumber(number, numbering)).join(" ")}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <NumberField label={t("slidesApp.list.start")} value={item.start ?? 1} min={1} max={32767} onChange={(value) => onList((one) => ({ ...listLook(one), start: Math.round(value) > 1 ? Math.round(value) : undefined }), "list-start")} testId="list-start" />
            </>
          )}
          <ColorField label={t(item.list === "bullet" ? "slidesApp.list.bulletColor" : "slidesApp.list.numberColor")} value={item.marker?.color} optional onChange={(value) => onList((one) => listLook(withMarker(one, { color: value ?? undefined })), "list-color")} testId="list-color" />
        </div>
      ) : null}
      {advanced ? null : (
        <div className="flex gap-1" role="group" aria-label={t("slidesApp.textSize")}>
          {TEXT_SIZES.map(([name, share]) => {
            const value = Math.round(slide.height * share);
            const on = boxes.every((box) => Math.abs(box.size - value) <= 1);
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => onText((box) => ({ ...box, size: value }))} className={cn("h-8 flex-1 rounded-md bg-muted text-xs font-semibold hover:bg-muted/70", on && "bg-foreground text-background hover:bg-foreground")} data-testid={`text-size-${name.toLowerCase()}`}>
                {name}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("slidesApp.align")}>
        {(
          [
            ["left", AlignLeft, "slidesApp.alignLeft"],
            ["center", AlignCenter, "slidesApp.alignCenter"],
            ["right", AlignRight, "slidesApp.alignRight"],
            ["justify", AlignJustify, "slidesApp.alignJustify"],
          ] as const
        ).map(([value, Icon, label]) => (
          <IconButton key={value} label={t(label)} pressed={align === value} onClick={() => setAlign(value)} testId={`text-align-${value}`}>
            <Icon />
          </IconButton>
        ))}
        {advanced ? <NativeSelect compact value={first.valign} onChange={(event) => onText((box) => ({ ...box, valign: event.target.value as TextBox["valign"] }))} aria-label={t("slidesApp.valign")} data-testid="text-valign">
          <option value="top">{t("slidesApp.valignTop")}</option>
          <option value="middle">{t("slidesApp.valignMiddle")}</option>
          <option value="bottom">{t("slidesApp.valignBottom")}</option>
        </NativeSelect> : null}
      </div>
      {advanced ? (
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label={t("slidesApp.textSize")}
          value={Math.round(onWords && look.size ? look.size : first.size)}
          min={8}
          max={400}
          onChange={(value) => (onWords ? setTextStyle(editor, { size: value }) : onText((box) => ({ ...box, size: value }), "size"))}
          testId="text-box-size"
        />
        <ColorField label={t("slidesApp.textColor")} value={onWords && look.color ? look.color : first.color} onChange={(value) => (onWords ? setTextStyle(editor, { color: value }) : onText((box) => ({ ...box, color: value ?? box.color }), "color"))} testId="text-box-color" />
        <ColorField label={t("slidesApp.fill")} value={first.fill} optional onChange={(value) => onText((box) => clean({ ...box, fill: value ?? undefined, gradient: undefined }), "fill")} testId="text-box-fill" />
        {first.gradient ? <GradientNote onRemove={() => onText((box) => clean({ ...box, gradient: undefined }))} /> : null}
        <FontField value={(onWords ? look.font : null) ?? first.font} onChange={(value) => (onWords ? setTextStyle(editor, { font: value }) : onText((box) => clean({ ...box, font: value ?? undefined })))} />
      </div>
      ) : (
        <ColorField label={t("slidesApp.textColor")} value={onWords && look.color ? look.color : first.color} onChange={(value) => (onWords ? setTextStyle(editor, { color: value }) : onText((box) => ({ ...box, color: value ?? box.color }), "color"))} testId="text-box-color" />
      )}
    </Group>
  );
}

/**
 * A Bible passage's look (issue #648): its verses come from its Bible, so
 * only how they're shown changes here - to show other verses, insert them
 * again.
 */
function PassageLook({ passages, onChange }: { passages: Passage[]; onChange: Change }) {
  const { t } = useTranslation();
  const first = passages[0]!;
  const onPassage = (edit: (passage: Passage) => Passage, field?: string) => onChange((element) => (element.kind === "passage" ? clean(edit(element)) : element), field);
  const { advanced } = useContext(ModeContext);
  return (
    <Group title={t("slidesApp.textLook")}>
      {passages.length === 1 ? (
        <p className="text-sm" data-testid="passage-reference">
          {first.reference}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("slidesApp.passageHint")}</p>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("slidesApp.align")}>
        {(
          [
            ["left", AlignLeft, "slidesApp.alignLeft"],
            ["center", AlignCenter, "slidesApp.alignCenter"],
            ["right", AlignRight, "slidesApp.alignRight"],
          ] as const
        ).map(([value, Icon, label]) => (
          <IconButton key={value} label={t(label)} pressed={first.align === value} onClick={() => onPassage((passage) => ({ ...passage, align: value }))} testId={`passage-align-${value}`}>
            <Icon />
          </IconButton>
        ))}
        {advanced ? <NativeSelect compact value={first.valign} onChange={(event) => onPassage((passage) => ({ ...passage, valign: event.target.value as Passage["valign"] }))} aria-label={t("slidesApp.valign")} data-testid="passage-valign">
          <option value="top">{t("slidesApp.valignTop")}</option>
          <option value="middle">{t("slidesApp.valignMiddle")}</option>
          <option value="bottom">{t("slidesApp.valignBottom")}</option>
        </NativeSelect> : null}
      </div>
      {advanced ? (
      <div className="grid grid-cols-2 gap-2">
        <NumberField label={t("slidesApp.textSize")} value={first.size} min={8} max={400} onChange={(value) => onPassage((passage) => ({ ...passage, size: value }), "size")} testId="passage-size" />
        <ColorField label={t("slidesApp.textColor")} value={first.color} onChange={(value) => onPassage((passage) => ({ ...passage, color: value ?? passage.color }), "color")} testId="passage-color" />
        <ColorField label={t("slidesApp.fill")} value={first.fill} optional onChange={(value) => onPassage((passage) => ({ ...passage, fill: value ?? undefined }), "fill")} testId="passage-fill" />
        <FontField value={first.font} onChange={(value) => onPassage((passage) => ({ ...passage, font: value ?? undefined }))} />
      </div>
      ) : (
        <ColorField label={t("slidesApp.textColor")} value={first.color} onChange={(value) => onPassage((passage) => ({ ...passage, color: value ?? passage.color }), "color")} testId="passage-color" />
      )}
    </Group>
  );
}

/** A Quiz slide's part (issue #649): its words' size, colour and font, and a fill behind the time and the join code. What it shows comes from the quiz. */
function QuizPartLook({ parts, onChange }: { parts: QuizPart[]; onChange: Change }) {
  const { t } = useTranslation();
  const first = parts[0]!;
  const onPart = (edit: (part: QuizPart) => QuizPart, field?: string) => onChange((element) => (element.kind === first.kind ? clean(edit(element as QuizPart)) : element), field);
  return (
    <Group title={t("slidesApp.textLook")}>
      <p className="text-xs text-muted-foreground">{t("slidesApp.quizzes.quizPartHint")}</p>
      <div className="grid grid-cols-2 gap-2">
        {"size" in first ? <NumberField label={t("slidesApp.textSize")} value={first.size} min={8} max={400} onChange={(value) => onPart((part) => ("size" in part ? { ...part, size: value } : part), "size")} testId="quiz-part-size" /> : null}
        {first.kind === "media" ? <NumberField label={t("slidesApp.radius")} value={first.radius} min={0} max={500} onChange={(value) => onPart((part) => (part.kind === "media" ? { ...part, radius: value } : part), "radius")} testId="quiz-part-radius" /> : <ColorField label={t("slidesApp.textColor")} value={first.color} onChange={(value) => onPart((part) => (part.kind === "media" ? part : { ...part, color: value ?? part.color }), "color")} testId="quiz-part-color" />}
        {first.kind === "join" || first.kind === "countdown" ? <ColorField label={t("slidesApp.fill")} value={first.fill} optional onChange={(value) => onPart((part) => (part.kind === "join" || part.kind === "countdown" ? { ...part, fill: value ?? undefined } : part), "fill")} testId="quiz-part-fill" /> : null}
        {first.kind !== "join" && first.kind !== "media" ? <FontField value={first.font} onChange={(value) => onPart((part) => (part.kind !== "join" && part.kind !== "media" ? { ...part, font: value ?? undefined } : part))} /> : null}
      </div>
    </Group>
  );
}

/** A widget (issue #911): what it shows, when one is chosen, and its look. */
function WidgetLook({ widgets, onChange }: { widgets: Widget[]; onChange: Change }) {
  const { t } = useTranslation();
  const { advanced } = useContext(ModeContext);
  const first = widgets[0]!;
  const onWidget = (edit: (widget: Widget) => Widget, field?: string) => onChange((element) => (element.kind === "widget" ? clean(edit(element)) : element), field);
  const drawn = widgets.every((widget) => widget.widget === "qr-code" || widget.widget === "analog-clock");
  return (
    <>
      {widgets.length === 1 ? (
        <Group title={t("slidesApp.widgets.shows")}>
          <WidgetOptions widget={first} onChange={(change, field) => onWidget((widget) => ({ ...widget, options: clean({ ...widget.options, ...change }) }), field)} />
        </Group>
      ) : null}
      <Group title={t("slidesApp.textLook")}>
        <div className="grid grid-cols-2 gap-2">
          <ColorField label={t("slidesApp.textColor")} value={first.color} onChange={(value) => onWidget((widget) => ({ ...widget, color: value ?? widget.color }), "color")} testId="widget-color" />
          <ColorField label={t("slidesApp.fill")} value={first.fill} optional onChange={(value) => onWidget((widget) => ({ ...widget, fill: value ?? undefined }), "fill")} testId="widget-fill" />
          <FontField value={first.font} onChange={(value) => onWidget((widget) => ({ ...widget, font: value ?? undefined }))} />
          {advanced && !drawn ? (
            <>
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={first.size === undefined} onChange={(event) => onWidget((widget) => ({ ...widget, size: event.target.checked ? undefined : Math.max(8, Math.round(widget.h * 0.4)) }))} data-testid="widget-fits" />
                {t("slidesApp.widgets.fits")}
              </label>
              {first.size !== undefined ? <NumberField label={t("slidesApp.textSize")} value={first.size} min={8} max={1000} onChange={(value) => onWidget((widget) => ({ ...widget, size: value }), "size")} testId="widget-size" /> : null}
            </>
          ) : null}
          {advanced && first.fill ? <NumberField label={t("slidesApp.radius")} value={first.radius ?? 0} min={0} max={500} onChange={(value) => onWidget((widget) => ({ ...widget, radius: value || undefined }), "radius")} testId="widget-radius" /> : null}
        </div>
        {drawn ? null : (
          <div className="flex gap-1">
            {(
              [
                ["left", AlignLeft, "slidesApp.alignLeft"],
                ["center", AlignCenter, "slidesApp.alignCenter"],
                ["right", AlignRight, "slidesApp.alignRight"],
              ] as const
            ).map(([align, Icon, label]) => (
              <IconButton key={align} label={t(label)} pressed={first.align === align} onClick={() => onWidget((widget) => ({ ...widget, align }))} testId={`widget-align-${align}`}>
                <Icon />
              </IconButton>
            ))}
          </div>
        )}
      </Group>
    </>
  );
}

const LINE_ENDS = ["none", "arrow", "triangle", "stealth", "diamond", "oval"] as const;

/** A shape's fill and line; a line's ends. */
function ShapeLook({ shapes, line, onChange }: { shapes: Shape[]; line: boolean; onChange: Change }) {
  const { t } = useTranslation();
  const first = shapes[0]!;
  const onShape = (edit: (shape: Shape) => Shape, field?: string) => onChange((element) => (element.kind === "shape" ? clean(edit(element)) : element), field);
  const { advanced } = useContext(ModeContext);
  const end = (which: "start" | "end") => (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {t(which === "start" ? "slidesApp.lineStart" : "slidesApp.lineEnd")}
      <NativeSelect compact value={first[which]?.kind ?? "none"} onChange={(event) => onShape((shape) => ({ ...shape, [which]: event.target.value === "none" ? undefined : ({ kind: event.target.value, width: "medium", length: "medium" } as DeckLineEnd) }))} data-testid={`line-${which}`}>
        {LINE_ENDS.map((kind) => (
          <option key={kind} value={kind}>
            {t(`slidesApp.lineEnds.${kind}`)}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
  return (
    <Group title={line ? t("slidesApp.kind.line") : t("slidesApp.shapeLook")}>
      <div className="grid grid-cols-2 gap-2">
        {line ? null : <ColorField label={t("slidesApp.fill")} value={first.fill} optional onChange={(value) => onShape((shape) => ({ ...shape, fill: value ?? undefined, gradient: undefined }), "fill")} testId="shape-fill" />}
        <ColorField label={t("slidesApp.stroke")} value={first.stroke} optional={!line} onChange={(value) => onShape((shape) => ({ ...shape, stroke: value ?? undefined }), "stroke")} testId="shape-stroke" />
        {!line && first.gradient ? <GradientNote onRemove={() => onShape((shape) => ({ ...shape, gradient: undefined }))} /> : null}
        {advanced ? (
          <>
        <NumberField label={t("slidesApp.strokeWidth")} value={first.strokeWidth ?? (first.stroke ? 1 : 0)} min={0} max={200} onChange={(value) => onShape((shape) => ({ ...shape, strokeWidth: value || undefined }), "strokeWidth")} testId="shape-stroke-width" />
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("slidesApp.dash")}
          <NativeSelect compact value={first.dash ?? "solid"} onChange={(event) => onShape((shape) => ({ ...shape, dash: event.target.value === "solid" ? undefined : (event.target.value as Shape["dash"]) }))} data-testid="shape-dash">
            <option value="solid">{t("slidesApp.dashSolid")}</option>
            <option value="dash">{t("slidesApp.dashDash")}</option>
            <option value="dot">{t("slidesApp.dashDot")}</option>
          </NativeSelect>
        </label>
        {first.shape === "rect" ? <NumberField label={t("slidesApp.radius")} value={first.radius ?? 0} min={0} max={2000} onChange={(value) => onShape((shape) => ({ ...shape, radius: value || undefined }), "radius")} testId="shape-radius" /> : null}
        {line ? end("start") : null}
        {line ? end("end") : null}
          </>
        ) : null}
      </div>
    </Group>
  );
}

/** A picture's fit in its box and its corners. */
function PictureLook({ pictures, cropping, onCrop, onChange }: { pictures: Picture[]; cropping: string | null; onCrop?: () => void; onChange: Change }) {
  const { t } = useTranslation();
  const first = pictures[0]!;
  const onPicture = (edit: (picture: Picture) => Picture, field?: string) => onChange((element) => (element.kind === "picture" ? clean(edit(element)) : element), field);
  const { advanced } = useContext(ModeContext);
  return (
    <Group title={t("slidesApp.kind.picture")}>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("slidesApp.fit")}
          <NativeSelect compact value={first.fit} onChange={(event) => onPicture((picture) => ({ ...picture, fit: event.target.value as Picture["fit"] }))} data-testid="picture-fit">
            <option value="cover">{t("slidesApp.fitCover")}</option>
            <option value="contain">{t("slidesApp.fitContain")}</option>
            <option value="fill">{t("slidesApp.fitFill")}</option>
          </NativeSelect>
        </label>
        {advanced ? <NumberField label={t("slidesApp.radius")} value={first.radius ?? 0} min={0} max={2000} onChange={(value) => onPicture((picture) => ({ ...picture, radius: value || undefined }), "radius")} testId="picture-radius" /> : null}
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!first.round} onChange={(event) => onPicture((picture) => ({ ...picture, round: event.target.checked || undefined }))} data-testid="picture-round" />
          {t("slidesApp.round")}
        </label>
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!first.zoom} onChange={(event) => onPicture((picture) => ({ ...picture, zoom: event.target.checked ? (picture.zoom ?? { by: 1.14, x: 0.5, y: 0.5, seconds: 20 }) : undefined }))} data-testid="picture-zoom" />
          {t("slidesApp.slowZoom")}
        </label>
        {pictures.length === 1 && first.credit !== undefined ? (
          <label className="col-span-2 flex flex-col gap-1 text-xs text-muted-foreground">
            {t("slidesApp.credit")}
            <Input className="h-8" value={first.credit} maxLength={200} onChange={(event) => onPicture((picture) => ({ ...picture, credit: event.target.value }), "credit")} data-testid="picture-credit" />
          </label>
        ) : null}
        {onCrop ? (
          <Button size="sm" variant={cropping ? "default" : "outline"} className="col-span-2" onClick={onCrop} data-testid="picture-crop" data-state={cropping ? "on" : "off"}>
            <Crop />
            {cropping ? t("slidesApp.cropDone") : t("slidesApp.crop")}
          </Button>
        ) : null}
      </div>
      {cropping ? <p className="text-xs text-muted-foreground">{t("slidesApp.cropHint")}</p> : null}
    </Group>
  );
}

/** The chosen pictures' or videos' filter (issue #327), all given the same. */
function ElementFilter({ elements, onChange }: { elements: (Picture | Video)[]; onChange: Change }) {
  const first = elements[0]!;
  return <FilterLook filter={first.filter} picture={first.kind === "picture" ? first.file : null} video={first.kind === "video"} onChange={(filter, field) => onChange((element) => (element.kind === "picture" || element.kind === "video" ? clean({ ...element, filter }) : element), field)} />;
}

/**
 * A video's sound and loop, and a YouTube one's video, start and end (issue #688), which plays only on screens
 * that are online.
 */
/** A sound's settings (issue #722): played over and over, or once. */
function SoundLook({ sounds, onChange }: { sounds: Sound[]; onChange: Change }) {
  const { t } = useTranslation();
  return (
    <Group title={t("slidesApp.kind.sound")}>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={sounds[0]!.loop} onChange={(event) => onChange((element) => (element.kind === "sound" ? { ...element, loop: event.target.checked } : element), "loop")} data-testid="sound-loop" />
        {t("slidesApp.youtube.loop")}
      </label>
      <p className="text-xs text-muted-foreground">{t("slidesApp.soundHint")}</p>
    </Group>
  );
}

/** An HTML presentation (issue #768) as the slide itself, its pages the slide's steps, or as a piece in a box on it (issue #832). */
function HtmlLook({ html, onChange }: { html: Html; onChange: Change }) {
  const { t } = useTranslation();
  return (
    <Group title={t("slidesApp.htmlPiece.name")}>
      {!html.part && (html.pages > 1 || !html.box) ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!html.box} onChange={(event) => onChange((element) => (element.kind === "html" ? clean({ ...element, box: event.target.checked || undefined }) : element))} data-testid="html-box" />
          {t("slidesApp.htmlPiece.box")}
        </label>
      ) : null}
      <p className="text-xs text-muted-foreground">{t(html.part ? "slidesApp.htmlPiece.partHint" : html.box ? "slidesApp.htmlPiece.hint" : "slidesApp.htmlPiece.wholeHint")}</p>
    </Group>
  );
}

function VideoLook({ videos, onChange }: { videos: (Video | YouTube)[]; onChange: Change }) {
  const { t } = useTranslation();
  const first = videos[0]!;
  const youtube = first.kind === "youtube" ? first : null;
  const onVideo = (edit: (video: Video | YouTube) => Video | YouTube, field?: string) => onChange((element) => (element.kind === "video" || element.kind === "youtube" ? clean(edit(element)) : element), field);
  const onYouTube = (edit: (video: YouTube) => YouTube) => onChange((element) => (element.kind === "youtube" ? clean(edit(element)) : element));
  return (
    <Group title={t(youtube ? "slidesApp.kind.youtube" : "slidesApp.kind.video")}>
      <div className="grid grid-cols-2 gap-2">
        {youtube && videos.length === 1 ? (
          <>
            <CommittedField
              className="col-span-2"
              label={t("slidesApp.youtube.link")}
              value={deckYouTubeAddress(youtube)}
              read={(text) => {
                const link = deckYouTubeLink(text);
                return link ? { video: link.video, start: link.start } : null;
              }}
              onCommit={(link) => onYouTube((video) => ({ ...video, video: link.video, start: link.start }))}
              testId="youtube-video"
            />
            <CommittedField label={t("slidesApp.youtube.start")} value={youtube.start ? deckVideoTime(youtube.start) : ""} placeholder="0:00" read={(text) => readTime(text)} onCommit={(start) => onYouTube((video) => ({ ...video, start: start || undefined }))} testId="youtube-start" />
            <CommittedField label={t("slidesApp.youtube.end")} value={youtube.end ? deckVideoTime(youtube.end) : ""} placeholder={t("slidesApp.youtube.toTheEnd")} read={(text) => readTime(text)} onCommit={(end) => onYouTube((video) => ({ ...video, end: end && end > (video.start ?? 0) ? end : undefined }))} testId="youtube-end" />
          </>
        ) : null}
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!first.muted} onChange={(event) => onVideo((video) => ({ ...video, muted: !event.target.checked }))} data-testid="video-sound" />
          {t("slidesApp.youtube.sound")}
        </label>
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={first.loop} onChange={(event) => onVideo((video) => ({ ...video, loop: event.target.checked }))} data-testid="video-loop" />
          {t("slidesApp.youtube.loop")}
        </label>
        {youtube ? (
          <>
            <p className="col-span-2 text-xs text-muted-foreground" data-testid="youtube-online-only">
              {t("slidesApp.youtube.onlineOnly")}
            </p>
            {videos.length === 1 ? (
              <Button size="sm" variant="ghost" className="col-span-2 justify-start" render={<a href={deckYouTubeAddress(youtube)} target="_blank" rel="noreferrer noopener" />}>
                <ExternalLink />
                {t("slidesApp.youtube.open")}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    </Group>
  );
}

/** A time typed in a video, or nothing (0); null when it can't be read. */
function readTime(text: string): number | null {
  const seconds = deckReadVideoTime(text);
  if (seconds === undefined) return 0;
  return seconds === null || seconds > 86400 ? null : seconds;
}

/** A field changed as it's typed in but kept when it's left or Enter is pressed, and only if it reads: a link, a time. */
function CommittedField<T>({ label, value, placeholder, read, onCommit, testId, className }: { label: string; value: string; placeholder?: string; read: (text: string) => T | null; onCommit: (value: T) => void; testId: string; className?: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? value;
  const wrong = text !== null && read(text) === null;
  const commit = () => {
    if (text === null) return;
    const result = read(text);
    if (result !== null) onCommit(result);
    setText(null);
  };
  return (
    <label className={cn("flex flex-col gap-1 text-xs text-muted-foreground", className)}>
      {label}
      <Input
        className="h-8"
        value={shown}
        placeholder={placeholder}
        aria-invalid={wrong || undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape") setText(null);
        }}
        data-testid={testId}
      />
    </label>
  );
}

function NumberField({ label, value, min, max, onChange, testId }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; testId: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        className="h-8"
        value={Math.round(value * 100) / 100}
        min={min}
        max={max}
        onChange={(event) => {
          const number = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)));
        }}
        data-testid={testId}
      />
    </label>
  );
}

/** A colour: picked, or for an optional one also none. A brand's colour shows by name until another is picked. */
/** A gradient fill (brought in from PowerPoint): said, and taken off for the fill's one colour. Picking a fill also takes it off. */
export function GradientNote({ onRemove }: { onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <span className="col-span-2 flex items-center gap-1 text-xs text-muted-foreground" data-testid="gradient-note">
      {t("slidesApp.gradient")}
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onRemove} data-testid="gradient-remove">
        {t("slidesApp.removeGradient")}
      </Button>
    </span>
  );
}

function ColorField({ label, value, optional, onChange, testId }: { label: string; value: string | undefined; optional?: boolean; onChange: (value: string | null) => void; testId: string }) {
  const { t } = useTranslation();
  const brand = useContext(BrandContext);
  const theme = useContext(ThemeContext);
  const brandColor = value?.startsWith("brand:") ? brand?.colors.find((color) => `brand:${color.id}` === value) : undefined;
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <span className="flex items-center gap-1">
        <input type="color" value={value && HEX.test(value) ? value : (brandColor?.dark ?? "#000000")} onChange={(event) => onChange(event.target.value)} className={cn("h-8 w-10 cursor-pointer rounded border bg-transparent", !value && "opacity-40")} data-testid={testId} />
        {value && !HEX.test(value) ? <span className="truncate">{brandColor?.name ?? value.replace(/^brand:/, "")}</span> : null}
        {optional && value ? (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange(null)} data-testid={`${testId}-none`}>
            {t("slidesApp.none")}
          </Button>
        ) : null}
        {optional && !value ? <span>{t("slidesApp.none")}</span> : null}
      </span>
      {brand?.colors.length ? (
        // The brand's colours: one picked follows the brand when it changes.
        <span className="flex flex-wrap gap-1" role="group" aria-label={t("slidesApp.brandColors")}>
          {brand.colors.map((color) => (
            <button
              key={color.id}
              type="button"
              className={cn("size-5 rounded-full border", value === `brand:${color.id}` && "ring-2 ring-primary ring-offset-1")}
              style={{ background: color.dark }}
              title={color.name}
              aria-label={color.name}
              aria-pressed={value === `brand:${color.id}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.preventDefault();
                onChange(`brand:${color.id}`);
              }}
              data-testid={`${testId}-brand-${color.id}`}
            />
          ))}
        </span>
      ) : null}
      {theme?.colors.length ? (
        // The deck's theme colours: picked as they are.
        <span className="flex flex-wrap gap-1" role="group" aria-label={t("slidesApp.themeColors")} data-testid={`${testId}-theme`}>
          {theme.colors.map((color) => (
            <button
              key={color.name}
              type="button"
              className={cn("size-5 rounded-sm border", value?.toLowerCase() === color.color && "ring-2 ring-primary ring-offset-1")}
              style={{ background: color.color }}
              title={color.name}
              aria-label={color.name}
              aria-pressed={value?.toLowerCase() === color.color}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.preventDefault();
                onChange(color.color);
              }}
              data-testid={`${testId}-theme-color`}
              data-color={color.color}
            />
          ))}
        </span>
      ) : null}
    </label>
  );
}

/** A text's font: the brand's headings or body font (following the brand), or a free font every screen has. One it can't offer (an imported deck's) stays shown. */
function FontField({ value, onChange }: { value: string | null | undefined; onChange: (value: string | null) => void }) {
  const { t } = useTranslation();
  const brand = useContext(BrandContext);
  const theme = useContext(ThemeContext);
  const roles = (["heading", "body"] as const).filter((role) => brand?.fonts[role]);
  // The deck's theme fonts (a PowerPoint's), by name: drawn as any named font is.
  const themed = (["heading", "body"] as const).flatMap((role) => (theme?.fonts[role] ? [{ role, font: theme.fonts[role] }] : [])).filter((one, index, all) => all.findIndex((other) => other.font === one.font) === index);
  const known = new Set<string>([...roles.map((role) => `brand:${role}`), ...themed.map((one) => one.font), ...DECK_FONT_CHOICES]);
  return (
    <label className="col-span-2 flex flex-col gap-1 text-xs text-muted-foreground">
      {t("slidesApp.font")}
      <NativeSelect compact value={value ?? ""} onChange={(event) => onChange(event.target.value || null)} data-testid="text-font">
        <option value="">{t("slidesApp.fontDefault")}</option>
        {value && !known.has(value) ? <option value={value}>{value.startsWith("brand:") ? t("slidesApp.brandFont", { role: value.slice(6) }) : value}</option> : null}
        {roles.map((role) => (
          <option key={role} value={`brand:${role}`}>
            {t(role === "heading" ? "slidesApp.brandHeading" : "slidesApp.brandBody")}
          </option>
        ))}
        {themed.map((one) => (
          <option key={`theme-${one.font}`} value={one.font}>
            {t(one.role === "heading" ? "slidesApp.themeHeading" : "slidesApp.themeBody", { font: one.font })}
          </option>
        ))}
        {DECK_FONT_CHOICES.map((font) => (
          <option key={font} value={font}>
            {font}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

function IconButton({ label, pressed, onClick, testId, children }: { label: string; pressed?: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <Button
      variant={pressed ? "secondary" : "ghost"}
      size="icon"
      className="size-8"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // Keeps the words chosen in the editor chosen.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </Button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Leaves out what's undefined, so a saved element holds only what it says. */
function clean<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as T;
}
