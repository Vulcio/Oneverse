import { copyDeckSlide, type DeckBrandView, type DeckDocument, type DeckFileView, type DeckPassages } from "@oneverse/core";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { SlideThumb } from "#/components/slide-thumb";

/** A deck's slides down the side (issue #646): the chosen one's tools under it. */
export function SlideList({ document, files, brand, passages, selected, editable, onSelect, onChange }: { document: DeckDocument; files: DeckFileView[]; brand: DeckBrandView | null; passages: DeckPassages; selected: string | null; editable: boolean; onSelect: (slideId: string | null) => void; onChange: (edit: (document: DeckDocument) => DeckDocument) => void }) {
  const { t } = useTranslation();
  const slides = document.slides;
  const move = (from: number, to: number) =>
    onChange((current) => {
      const next = [...current.slides];
      const [one] = next.splice(from, 1);
      next.splice(to, 0, one!);
      return { ...current, slides: next };
    });
  return (
    <ol className="flex min-h-0 flex-col gap-3 overflow-y-auto border-r p-3" aria-label={t("slidesApp.decks")} data-testid="slide-list">
      {slides.map((slide, index) => {
        const here = slide.id === selected;
        return (
          <li key={slide.id} className="flex flex-col gap-1">
            <button type="button" onClick={() => onSelect(slide.id)} className="flex items-start gap-1.5 text-left" aria-current={here || undefined} data-testid="slide-list-item" data-slide-id={slide.id}>
              <span className="w-4 shrink-0 pt-0.5 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
              <SlideThumb size={document.size} slide={slide} files={files} brand={brand} passages={passages} className={cn("flex-1", here ? "ring-2 ring-primary" : "", slide.hidden ? "opacity-40" : "")} />
            </button>
            {here && editable ? (
              <div className="flex flex-wrap justify-end gap-0.5 pl-5">
                <Button variant="ghost" size="icon" className="size-7" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={t("slidesApp.moveUp")} title={t("slidesApp.moveUp")} data-testid="slide-up">
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" disabled={index === slides.length - 1} onClick={() => move(index, index + 1)} aria-label={t("slidesApp.moveDown")} title={t("slidesApp.moveDown")} data-testid="slide-down">
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="icon" className="size-7"
                  onClick={() => {
                    const copy = copyDeckSlide(slide);
                    onChange((current) => ({ ...current, slides: [...current.slides.slice(0, index + 1), copy, ...current.slides.slice(index + 1)] }));
                    onSelect(copy.id);
                  }}
                  aria-label={t("slidesApp.duplicate")}
                  title={t("slidesApp.duplicate")}
                  data-testid="slide-duplicate"
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon" className="size-7"
                  onClick={() => onChange((current) => ({ ...current, slides: current.slides.map((one) => (one.id === slide.id ? { ...one, hidden: !one.hidden } : one)) }))}
                  aria-label={slide.hidden ? t("slidesApp.show") : t("slidesApp.hide")}
                  title={slide.hidden ? t("slidesApp.show") : t("slidesApp.hide")}
                  data-testid="slide-hide"
                >
                  {slide.hidden ? <Eye /> : <EyeOff />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon" className="size-7"
                  onClick={() => {
                    onChange((current) => ({ ...current, slides: current.slides.filter((one) => one.id !== slide.id) }));
                    onSelect(slides[index + 1]?.id ?? slides[index - 1]?.id ?? null);
                  }}
                  aria-label={t("slidesApp.delete")}
                  title={t("slidesApp.delete")}
                  data-testid="slide-delete"
                >
                  <Trash2 />
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
