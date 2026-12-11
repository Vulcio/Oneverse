import type { DeckBrandView, DeckDocument, DeckFileView, DeckPassages, DeckQuizzes, DeckSlide } from "@oneverse/core";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { cn } from "@oneverse/ui/lib/utils";

/** A slide drawn small, as the screens draw it (issue #646): a deck's card, the slide list. */
export function SlideThumb({ size, slide, files, brand, passages, quizzes, className }: { size: DeckDocument["size"]; slide: DeckSlide | null; files: DeckFileView[]; brand: DeckBrandView | null; /** Its Bible passages' verses (issue #648); without them, their references. */ passages?: DeckPassages; /** Its Quiz slides' quizzes (issue #649). */ quizzes?: DeckQuizzes; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-md border bg-black", className)} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {slide ? <DeckSlideView deck={{ size }} slide={slide} look={{ files, brand, passages, quizzes, placeholders: true }} /> : null}
    </div>
  );
}
