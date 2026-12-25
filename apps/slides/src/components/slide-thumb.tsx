import { deckSlideFace, type DeckBrandView, type DeckCalendars, type DeckDocument, type DeckFileView, type DeckPassages, type DeckQuizzes, type DeckSlide } from "@oneverse/core";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { cn } from "@oneverse/ui/lib/utils";

/** A slide drawn small, as the screens draw it (issue #646), at the step with the most on it (issue #844): a deck's card, the slide list. */
export function SlideThumb({ size, slide, deck, files, brand, passages, calendars, quizzes, className }: { size: DeckDocument["size"]; slide: DeckSlide | null; /** The deck it's in: an overview shows its other slides (issue #858). */ deck?: DeckDocument; files: DeckFileView[]; brand: DeckBrandView | null; /** Its Bible passages' verses (issue #648); without them, their references. */ passages?: DeckPassages; /** Its calendars' events (issue #650). */ calendars?: DeckCalendars; /** Its Quiz slides' quizzes (issue #649). */ quizzes?: DeckQuizzes; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-md border bg-black", className)} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {slide ? <DeckSlideView deck={slide.overview && deck ? deck : { size }} slide={slide} look={{ files, brand, passages, calendars, quizzes, placeholders: true }} step={deckSlideFace(slide)} /> : null}
    </div>
  );
}
