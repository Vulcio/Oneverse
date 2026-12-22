import { generateId, ID_PREFIXES, type DeckDocument, type DeckElement, type DeckSlide } from "@oneverse/core";
import { ImageUp } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";
import { FilterLook } from "#/components/filter-look";
import { GradientNote } from "#/components/element-panel";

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

/**
 * The chosen slide when nothing on it is chosen (issues #646, #690): its
 * layout, name and background (its notes are under the stage). In Simple
 * mode, the background's colour from the brand's.
 */
export function SlidePanel({ html, slide, editable, advanced = true, layoutName, onLayouts, quizName, onQuiz, onChange, onPicture, className }: { /** An HTML presentation's slide (issue #768): what makes slides to edit of it. */ html?: ReactNode; slide: DeckSlide; editable: boolean; advanced?: boolean; /** A Quiz slide's quiz (issue #649): its name, null when it's gone or can't be seen. */ quizName?: string | null; /** Chooses another quiz for it. */ onQuiz?: (() => void) | null; /** The layout it was made from, named. */ layoutName?: string | null; /** Opens the layouts, to add a slide from one. */ onLayouts?: (() => void) | null; onChange: (edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => void; onPicture: (file: File) => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex min-h-0 flex-col gap-5 overflow-y-auto p-4", className)} data-testid="slide-panel" data-mode={advanced ? "advanced" : "simple"}>
      {html ? <Section title={t("slidesApp.kind.html")}>{html}</Section> : null}
      {slide.quiz ? (
        <Section title={t("slidesApp.quizzes.slide")}>
          <div className="flex flex-col gap-1.5 text-sm" data-testid="slide-quiz">
            <span className={cn("truncate", !quizName && "text-muted-foreground")} data-testid="slide-quiz-name">
              {quizName ?? t("slidesApp.quizzes.gone")}
            </span>
            <div className="flex flex-wrap gap-x-3">
              {quizName ? (
                <Link to="/quizzes/$quizId" params={{ quizId: slide.quiz.quizId }} className="text-primary hover:underline" data-testid="slide-quiz-edit">
                  {t("slidesApp.quizzes.edit")}
                </Link>
              ) : null}
              {editable && onQuiz ? (
                <Button variant="link" size="sm" className="h-auto p-0" onClick={onQuiz} data-testid="slide-quiz-change">
                  {t("slidesApp.quizzes.change")}
                </Button>
              ) : null}
            </div>
          </div>
        </Section>
      ) : null}
      {layoutName || onLayouts ? (
        <Section title={t("slidesApp.panel.layout")}>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate text-muted-foreground" data-testid="slide-layout">
              {layoutName || t("slidesApp.panel.noLayout")}
            </span>
            {onLayouts ? (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onLayouts} data-testid="slide-layouts">
                {t("slidesApp.panel.layouts")}
              </Button>
            ) : null}
          </div>
        </Section>
      ) : null}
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
              onChange={(event) => onChange((current) => ({ ...current, background: { ...current.background, color: event.target.value, gradient: undefined } }))}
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
            <Button variant="ghost" size="sm" onClick={() => onChange((current) => ({ ...current, background: { color: current.background.color, fit: current.background.fit, ...(current.background.gradient ? { gradient: current.background.gradient } : {}) } }))} data-testid="slide-background-remove">
              {t("slidesApp.removePicture")}
            </Button>
          ) : null}
        </div>
        {slide.background.gradient ? <GradientNote onRemove={() => onChange((current) => ({ ...current, background: { ...current.background, gradient: undefined } }))} /> : null}
        {editable && slide.background.file ? (
          <FilterLook
            filter={slide.background.filter}
            picture={slide.background.kind === "video" ? null : slide.background.file}
            video={slide.background.kind === "video"}
            onChange={(filter, field) =>
              onChange((current) => {
                const background = { ...current.background, filter };
                if (!filter) delete background.filter;
                return { ...current, background };
              }, field && `background-${field}`)
            }
          />
        ) : null}
      </Section>

    </div>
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
