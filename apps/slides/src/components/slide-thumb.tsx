import type { DeckBrandView, DeckDocument, DeckFileView, DeckPassages, DeckSlide } from "@oneverse/core";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { cn } from "@oneverse/ui/lib/utils";

/** A slide drawn small, as the screens draw it (issue #646): a deck's card, the slide list. */
export function SlideThumb({ size, slide, files, brand, passages, className }: { size: DeckDocument["size"]; slide: DeckSlide | null; files: DeckFileView[]; brand: DeckBrandView | null; /** Its Bible passages' verses (issue #648); without them, their references. */ passages?: DeckPassages; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-md border bg-black", className)} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {slide ? <DeckSlideView deck={{ size }} slide={slide} look={{ files, brand, passages, placeholders: true }} /> : null}
    </div>
  );
}
