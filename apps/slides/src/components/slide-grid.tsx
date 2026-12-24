import { deckSectionRuns, type DeckBrandView, type DeckCalendars, type DeckDocument, type DeckFileView, type DeckPassages, type DeckQuizzes } from "@oneverse/core";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { useSlideDrag } from "#/components/slide-list";
import { SlideThumb } from "#/components/slide-thumb";

/**
 * The whole deck at once (issue #690): a row of slides for each section, as
 * Figma Slides zooms out. A slide opened goes back to it alone; dragged, it
 * moves, into another section too; a section's "+" adds a slide at its end.
 */
export function SlideGrid({ document, files, brand, passages, calendars, quizzes, selected, editable, onOpen, onAdd, onChange }: { document: DeckDocument; files: DeckFileView[]; brand: DeckBrandView | null; passages: DeckPassages; calendars?: DeckCalendars; quizzes?: DeckQuizzes; selected: string | null; editable: boolean; onOpen: (slideId: string) => void; onAdd: (afterSlideId: string) => void; onChange: (edit: (document: DeckDocument) => DeckDocument) => void }) {
  const { t } = useTranslation();
  const drag = useSlideDrag(editable, onChange);
  const runs = deckSectionRuns(document);
  if (!runs.length) return <p className="m-auto text-muted-foreground">{t("slidesApp.noSlides")}</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto bg-muted/40 px-6 py-6 md:px-10" data-testid="slide-grid">
      {runs.map((run, at) => (
        <section key={run.section?.id ?? `none-${at}`} className="flex flex-col gap-3" data-testid="grid-section">
          {run.section || runs.length > 1 ? (
            <h2 className={cn("flex items-baseline gap-2 rounded-md text-sm font-semibold", drag.over === `grid-section-${at}` && "ring-2 ring-primary")} {...drag.target(`grid-section-${at}`, { before: run.slides[0]?.slide.id ?? null, section: run.section?.id ?? null })}>
              {run.section?.name ?? t("slidesApp.sections.none")}
              <span className="text-xs font-normal text-muted-foreground">{t("slidesApp.slides", { count: run.slides.length })}</span>
            </h2>
          ) : null}
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-4">
            {run.slides.map(({ slide, index }) => (
              <li key={slide.id} {...drag.target(`grid-${slide.id}`, { before: slide.id })}>
                <button
                  type="button"
                  draggable={editable}
                  onDragStart={drag.start(slide.id)}
                  onDragEnd={drag.end}
                  onClick={() => onOpen(slide.id)}
                  className={cn("flex w-full flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", drag.over === `grid-${slide.id}` && "shadow-[-4px_0_0_0_var(--color-primary)]")}
                  aria-current={slide.id === selected || undefined}
                  data-testid="grid-slide"
                  data-slide-id={slide.id}
                >
                  <SlideThumb size={document.size} slide={slide} deck={document} files={files} brand={brand} passages={passages} calendars={calendars} quizzes={quizzes} className={cn("w-full", slide.id === selected && "ring-2 ring-primary", slide.hidden && "opacity-40")} />
                  <span className="text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                </button>
              </li>
            ))}
            {editable ? (
              <li>
                <button
                  type="button"
                  onClick={() => onAdd(run.slides.at(-1)!.slide.id)}
                  className="flex w-full items-center justify-center rounded-md border-2 border-dashed text-muted-foreground hover:border-primary hover:text-primary [&>svg]:size-6"
                  style={{ aspectRatio: `${document.size.width} / ${document.size.height}` }}
                  aria-label={run.section ? t("slidesApp.sections.addTo", { name: run.section.name }) : t("slidesApp.addSlide")}
                  data-testid="grid-add-slide"
                >
                  <Plus />
                </button>
              </li>
            ) : null}
          </ol>
        </section>
      ))}
    </div>
  );
}
