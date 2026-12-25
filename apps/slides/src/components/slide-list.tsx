import { copyDeckSlide, deckAddSection, deckInsertSlides, deckMoveSection, deckMoveSlides, deckRemoveSection, deckRenameSection, deckSectionRuns, deckTidySections, deckSlideSteps, type DeckBrandView, type DeckCalendars, type DeckSlide, type DeckDocument, type DeckFileView, type DeckPassages, type DeckQuizzes, type DeckSectionRun } from "@oneverse/core";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Ellipsis, Eye, EyeOff, Pencil, Sparkles, SquareSplitVertical, Trash2 } from "lucide-react";
import { useState, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";
import { SlideThumb } from "#/components/slide-thumb";

/** What a slide dragged carries: its id, under the app's own type so nothing else is taken for one. */
export const SLIDE_DRAG = "application/x-oneverse-slide";

/** A change to the deck: the list's (moving, copying, sections) go through it, undone as one. */
type Change = (edit: (document: DeckDocument) => DeckDocument) => void;

/** Where a slide dragged would land: before one (null: at the end), in a section when it says so. */
export interface SlideDrop {
  before: string | null;
  section?: string | null;
}

/** Slides dragged in the list or the grid: where they'd land is shown, and they move there when let go. */
export function useSlideDrag(editable: boolean, onChange: Change) {
  const [over, setOver] = useState<string | null>(null);
  const start = (slideId: string) => (event: DragEvent) => {
    event.dataTransfer.setData(SLIDE_DRAG, slideId);
    event.dataTransfer.effectAllowed = "move";
  };
  /** A place slides can be dropped on: `key` names it, to show it while a slide is over it. */
  const target = (key: string, drop: SlideDrop) =>
    editable
      ? {
          onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes(SLIDE_DRAG)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(key);
          },
          onDragLeave: () => setOver((current) => (current === key ? null : current)),
          onDrop: (event: DragEvent) => {
            const slideId = event.dataTransfer.getData(SLIDE_DRAG);
            setOver(null);
            if (!slideId) return;
            event.preventDefault();
            onChange((current) => deckMoveSlides(current, [slideId], drop.before, drop.section));
          },
        }
      : {};
  return { over, start, target, end: () => setOver(null) };
}

/**
 * A deck's slides down the side (issues #646, #690): in their sections, each
 * folding away; the chosen one's tools under it; dragged to move them, into
 * another section too.
 */
export function SlideList({ document, toCheck, files, brand, passages, calendars, quizzes, selected, editable, onSelect, onChange }: { document: DeckDocument; /** Slides with something to check (issue #685), marked. */ toCheck?: ReadonlySet<string>; files: DeckFileView[]; brand: DeckBrandView | null; passages: DeckPassages; calendars?: DeckCalendars; quizzes?: DeckQuizzes; selected: string | null; editable: boolean; onSelect: (slideId: string | null) => void; onChange: Change }) {
  const { t } = useTranslation();
  const slides = document.slides;
  const runs = deckSectionRuns(document);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const drag = useSlideDrag(editable, onChange);
  const move = (index: number, by: -1 | 1) => {
    const slide = slides[index];
    if (!slide) return;
    // Up: before the one above; down: before the one after the one below.
    const before = by < 0 ? slides[index - 1]?.id : (slides[index + 2]?.id ?? null);
    if (before !== undefined) onChange((current) => deckMoveSlides(current, [slide.id], before));
  };
  const fold = (id: string) => setFolded((current) => new Set(current.has(id) ? [...current].filter((one) => one !== id) : [...current, id]));
  const header = (run: DeckSectionRun, at: number) => {
    const section = run.section;
    if (!section) return null;
    const open = !folded.has(section.id);
    return (
      <div className={cn("flex items-center gap-0.5 rounded-md pr-0.5", drag.over === `section-${section.id}` && "ring-2 ring-primary")} {...drag.target(`section-${section.id}`, { before: run.slides[0]?.slide.id ?? null, section: section.id })} data-testid="section-header" data-section-id={section.id}>
        <button type="button" onClick={() => fold(section.id)} className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted [&>svg]:size-4" aria-expanded={open} aria-label={open ? t("slidesApp.sections.fold", { name: section.name }) : t("slidesApp.sections.unfold", { name: section.name })} data-testid="section-fold">
          {open ? <ChevronDown /> : <ChevronRight />}
        </button>
        {renaming === section.id ? (
          <Input
            autoFocus
            defaultValue={section.name}
            maxLength={120}
            className="h-7 flex-1 text-xs"
            aria-label={t("slidesApp.sections.name")}
            onBlur={(event) => {
              const name = event.target.value;
              setRenaming(null);
              onChange((current) => deckRenameSection(current, section.id, name));
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setRenaming(null);
            }}
            data-testid="section-name-input"
          />
        ) : (
          <button type="button" onClick={() => fold(section.id)} onDoubleClick={() => editable && setRenaming(section.id)} className="min-w-0 flex-1 truncate py-1 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase" data-testid="section-name">
            {section.name}
          </button>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">{run.slides.length}</span>
        {editable ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-6" aria-label={t("slidesApp.sections.menu", { name: section.name })} data-testid="section-menu" />}>
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRenaming(section.id)} data-testid="section-rename">
                <Pencil />
                {t("slidesApp.sections.rename")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={at === 0} onClick={() => onChange((current) => deckMoveSection(current, section.id, "up"))} data-testid="section-up">
                <ArrowUp />
                {t("slidesApp.sections.up")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={at === runs.length - 1} onClick={() => onChange((current) => deckMoveSection(current, section.id, "down"))} data-testid="section-down">
                <ArrowDown />
                {t("slidesApp.sections.down")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onChange((current) => deckRemoveSection(current, section.id))} data-testid="section-remove">
                <Trash2 />
                {t("slidesApp.sections.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    );
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2" data-testid="slide-list">
      {runs.map((run, at) => (
        <section key={run.section?.id ?? `none-${at}`} className="flex flex-col gap-1" aria-label={run.section?.name} data-testid={run.section ? "slide-list-section" : undefined}>
          {header(run, at)}
          {run.section && folded.has(run.section.id) ? null : (
            <ol className="flex flex-col gap-2">
              {run.slides.map(({ slide, index }) => {
                const here = slide.id === selected;
                return (
                  <li key={slide.id} className="flex flex-col gap-1" {...drag.target(slide.id, { before: slide.id })}>
                    <button
                      type="button"
                      draggable={editable}
                      onDragStart={drag.start(slide.id)}
                      onDragEnd={drag.end}
                      onClick={() => onSelect(slide.id)}
                      className={cn("flex items-start gap-1.5 rounded-md text-left", drag.over === slide.id && "shadow-[0_-3px_0_0_var(--color-primary)]")}
                      aria-current={here || undefined}
                      data-testid="slide-list-item"
                      data-slide-id={slide.id}
                    >
                      <span className="w-4 shrink-0 pt-0.5 text-right text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                        {toCheck?.has(slide.id) ? <span className="mt-1 ml-auto block size-2 rounded-full bg-amber-600" role="img" aria-label={t("slidesApp.check.here")} title={t("slidesApp.check.here")} data-testid="slide-to-check" /> : null}
                      </span>
                      <span className="relative flex-1">
                        <SlideThumb size={document.size} slide={slide} deck={document} files={files} brand={brand} passages={passages} calendars={calendars} quizzes={quizzes} className={cn(here ? "ring-2 ring-primary" : "", slide.hidden ? "opacity-40" : "")} />
                        <MotionMarks slide={slide} />
                      </span>
                    </button>
                    {here && editable ? (
                      <div className="flex flex-wrap justify-end gap-0.5 pl-5">
                        <Tool label={t("slidesApp.moveUp")} disabled={index === 0} onClick={() => move(index, -1)} testId="slide-up">
                          <ArrowUp />
                        </Tool>
                        <Tool label={t("slidesApp.moveDown")} disabled={index === slides.length - 1} onClick={() => move(index, 1)} testId="slide-down">
                          <ArrowDown />
                        </Tool>
                        <Tool
                          label={t("slidesApp.duplicate")}
                          onClick={() => {
                            const copy = copyDeckSlide(slide);
                            onChange((current) => deckInsertSlides(current, slide.id, [copy]));
                            onSelect(copy.id);
                          }}
                          testId="slide-duplicate"
                        >
                          <Copy />
                        </Tool>
                        <Tool label={slide.hidden ? t("slidesApp.show") : t("slidesApp.hide")} onClick={() => onChange((current) => ({ ...current, slides: current.slides.map((one) => (one.id === slide.id ? { ...one, hidden: !one.hidden } : one)) }))} testId="slide-hide">
                          {slide.hidden ? <Eye /> : <EyeOff />}
                        </Tool>
                        <Tool
                          label={t("slidesApp.sections.startHere")}
                          onClick={() => {
                            let made = "";
                            onChange((current) => {
                              const added = deckAddSection(current, slide.id, t("slidesApp.sections.untitled"));
                              made = added.sectionId;
                              return added.document;
                            });
                            if (made) setRenaming(made);
                          }}
                          testId="slide-section"
                        >
                          <SquareSplitVertical />
                        </Tool>
                        <Tool
                          label={t("slidesApp.delete")}
                          onClick={() => {
                            onChange((current) => deckTidySections({ ...current, slides: current.slides.filter((one) => one.id !== slide.id) }));
                            onSelect(slides[index + 1]?.id ?? slides[index - 1]?.id ?? null);
                          }}
                          testId="slide-delete"
                        >
                          <Trash2 />
                        </Tool>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      ))}
      {/* Let go below the last slide: to the end. */}
      {editable && slides.length ? <div className={cn("min-h-8 flex-1 rounded-md", drag.over === "end" && "shadow-[inset_0_3px_0_0_var(--color-primary)]")} {...drag.target("end", { before: null })} /> : null}
    </div>
  );
}

function Tool({ label, disabled, onClick, testId, children }: { label: string; disabled?: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="size-7" disabled={disabled} onClick={onClick} aria-label={label} title={label} data-testid={testId}>
      {children}
    </Button>
  );
}

/** A slide's clicks and its transition (issue #652), small on its thumbnail. */
function MotionMarks({ slide }: { slide: DeckSlide }) {
  const { t } = useTranslation();
  const clicks = slide.animations?.length ? deckSlideSteps(slide) - 1 : 0;
  const transition = slide.transition && slide.transition.effect !== "none" ? slide.transition.effect : null;
  if (!clicks && !transition && !slide.animations?.length) return null;
  return (
    <span className="pointer-events-none absolute right-1 bottom-1 flex gap-0.5" data-testid="slide-motion">
      {slide.animations?.length ? (
        <span className="flex items-center gap-0.5 rounded bg-black/75 px-1 text-[9px] font-semibold text-white [&_svg]:size-2.5" data-testid="slide-motion-clicks">
          <Sparkles />
          {clicks ? t("slidesApp.animate.list.clicks", { count: clicks }) : t("slidesApp.animate.list.auto")}
        </span>
      ) : null}
      {transition ? (
        <span className="rounded bg-black/75 px-1 text-[9px] font-semibold text-white" data-testid="slide-motion-transition">
          {t(`slidesApp.animate.transition.effects.${transition}`)}
        </span>
      ) : null}
    </span>
  );
}
