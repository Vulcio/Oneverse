import { generateId, ID_PREFIXES, type DeckDocument, type DeckElement, type DeckSlide } from "@oneverse/core";
import { ImageUp } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";

type TextBox = Extract<DeckElement, { kind: "text" }>;

/** A text box across the middle of the slide, its words centred: a title slide's, or a new box's. */
export function titleBox(size: DeckDocument["size"], text: string, { y = 0.35, h = 0.3, fontSize = 0.09, font }: { y?: number; h?: number; fontSize?: number; font?: string } = {}): TextBox {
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
    ...(font ? { font } : {}),
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The chosen slide when nothing on it is chosen (issue #646): its name, background and notes. */
export function SlidePanel({ slide, editable, onChange, onPicture, className }: { slide: DeckSlide; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide) => void; onPicture: (file: File) => void; className?: string }) {
  const { t } = useTranslation();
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
