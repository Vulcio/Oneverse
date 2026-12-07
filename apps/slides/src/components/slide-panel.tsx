import { generateId, ID_PREFIXES, paragraphsFromText, textBoxText, type DeckDocument, type DeckElement, type DeckParagraph, type DeckSlide } from "@oneverse/core";
import { ImageUp, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";

type TextBox = Extract<DeckElement, { kind: "text" }>;

/** A text box across the middle of the slide, its words centred: a title slide's, or a new box's. */
export function titleBox(size: DeckDocument["size"], text: string, { y = 0.35, h = 0.3, fontSize = 0.09 } = {}): TextBox {
  return {
    id: generateId(ID_PREFIXES.slideElement),
    kind: "text",
    x: Math.round(size.width * 0.08),
    y: Math.round(size.height * y),
    w: Math.round(size.width * 0.84),
    h: Math.round(size.height * h),
    paragraphs: [{ runs: [{ text }], align: "center" }],
    size: Math.round(size.height * fontSize),
    color: "#ffffff",
    valign: "middle",
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** What's on the chosen slide (issue #646): its name, background, text boxes and notes. */
export function SlidePanel({ slide, size, editable, onChange, onPicture, className }: { slide: DeckSlide; size: DeckDocument["size"]; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide) => void; onPicture: (file: File) => void; className?: string }) {
  const { t } = useTranslation();
  const boxes = slide.elements.filter((element): element is TextBox => element.kind === "text");
  const changeBox = (boxId: string, edit: (box: TextBox) => TextBox) => onChange((current) => ({ ...current, elements: current.elements.map((element) => (element.id === boxId && element.kind === "text" ? edit(element) : element)) }));
  return (
    <aside className={cn("flex min-h-0 flex-col gap-5 overflow-y-auto p-4", className)} data-testid="slide-panel">
      <Field>
        <FieldLabel htmlFor="slide-name">{t("slidesApp.slideName")}</FieldLabel>
        <Input id="slide-name" value={slide.name ?? ""} disabled={!editable} maxLength={120} onChange={(event) => onChange((current) => ({ ...current, name: event.target.value || null }))} data-testid="slide-name" />
        <FieldDescription>{t("slidesApp.slideNameHint")}</FieldDescription>
      </Field>

      <Section title={t("slidesApp.background")}>
        <div className="flex flex-wrap items-center gap-2">
          {HEX.test(slide.background.color) ? (
            <input
              type="color"
              value={slide.background.color}
              disabled={!editable}
              onChange={(event) => onChange((current) => ({ ...current, background: { ...current.background, color: event.target.value } }))}
              className="h-8 w-10 cursor-pointer rounded border bg-transparent"
              aria-label={t("slidesApp.background")}
              data-testid="slide-background-color"
            />
          ) : (
            <span className="text-xs text-muted-foreground">{slide.background.color}</span>
          )}
          {editable ? (
            <Button variant="outline" size="sm" render={<label />}>
              <ImageUp />
              {slide.background.file ? t("slidesApp.backgroundPicture") : t("slidesApp.choosePicture")}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onPicture(file);
                }}
                data-testid="slide-background-file"
              />
            </Button>
          ) : null}
          {editable && slide.background.file ? (
            <Button variant="ghost" size="sm" onClick={() => onChange((current) => ({ ...current, background: { color: current.background.color, fit: current.background.fit } }))} data-testid="slide-background-remove">
              {t("slidesApp.removePicture")}
            </Button>
          ) : null}
        </div>
      </Section>

      <Section title={t("slidesApp.textBoxes")}>
        {boxes.map((box, index) => (
          <div key={box.id} className="flex flex-col gap-2 rounded-md border p-2" data-testid="text-box">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              {t("slidesApp.textBox", { n: index + 1 })}
              {editable ? (
                <Button variant="ghost" size="icon" className="size-7" onClick={() => onChange((current) => ({ ...current, elements: current.elements.filter((element) => element.id !== box.id) }))} aria-label={t("slidesApp.removeTextBox")} title={t("slidesApp.removeTextBox")}>
                  <Trash2 />
                </Button>
              ) : null}
            </div>
            <Textarea value={textBoxText(box.paragraphs)} disabled={!editable} rows={3} onChange={(event) => changeBox(box.id, (current) => ({ ...current, paragraphs: paragraphsFromText(event.target.value, current.paragraphs) }))} aria-label={t("slidesApp.textBox", { n: index + 1 })} data-testid="text-box-text" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                {t("slidesApp.textSize")}
                <Input type="number" min={8} max={400} value={Math.round(box.size)} disabled={!editable} onChange={(event) => changeBox(box.id, (current) => ({ ...current, size: Math.min(400, Math.max(8, Number(event.target.value) || current.size)) }))} className="h-8 w-16" data-testid="text-box-size" />
              </label>
              {HEX.test(box.color) ? (
                <input type="color" value={box.color} disabled={!editable} onChange={(event) => changeBox(box.id, (current) => ({ ...current, color: event.target.value }))} className="h-8 w-10 cursor-pointer rounded border bg-transparent" aria-label={t("slidesApp.textColor")} data-testid="text-box-color" />
              ) : null}
              <NativeSelect compact value={box.paragraphs[0]?.align ?? "left"} disabled={!editable} onChange={(event) => changeBox(box.id, (current) => ({ ...current, paragraphs: current.paragraphs.map((paragraph): DeckParagraph => ({ ...paragraph, align: event.target.value as DeckParagraph["align"] })) }))} aria-label={t("slidesApp.align")} data-testid="text-box-align">
                <option value="left">{t("slidesApp.alignLeft")}</option>
                <option value="center">{t("slidesApp.alignCenter")}</option>
                <option value="right">{t("slidesApp.alignRight")}</option>
              </NativeSelect>
            </div>
          </div>
        ))}
        {editable ? (
          <Button variant="outline" size="sm" className="self-start" onClick={() => onChange((current) => ({ ...current, elements: [...current.elements, titleBox(size, "", { y: 0.6, h: 0.25, fontSize: 0.05 })] }))} data-testid="add-text-box">
            <Plus />
            {t("slidesApp.addTextBox")}
          </Button>
        ) : null}
      </Section>

      <Field>
        <FieldLabel htmlFor="slide-notes">{t("slidesApp.notes")}</FieldLabel>
        <Textarea id="slide-notes" value={slide.notes} disabled={!editable} rows={5} maxLength={10000} onChange={(event) => onChange((current) => ({ ...current, notes: event.target.value }))} data-testid="slide-notes" />
        <FieldDescription>{t("slidesApp.notesHint")}</FieldDescription>
      </Field>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}
