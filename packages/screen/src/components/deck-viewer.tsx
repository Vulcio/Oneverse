import { deckHtmlElement, deckSlides, slidesInOrder, stepSlide, type DeckDocument, type DeckSlide } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DeckGoToHere, DeckHtmlHere, DeckPressHere, useDeckPresses, type DeckHtmlControl } from "./deck-html.js";
import type { DeckLook } from "./deck-slide.js";
import { DeckLiveHere } from "./deck-widget.js";
import { PlayedSlide } from "./played-slide.js";
import { useSlideStarts } from "../lib/slide-starts.js";

export interface DeckViewing {
  document: DeckDocument;
  index: number;
  /** The slide shown, and the step of it. */
  slide: DeckSlide | null;
  step: number;
  /** Whether it's an HTML presentation, played under the hand. */
  isHtml: boolean;
  /** "2 / 14": slides, and an HTML presentation's pages - not a slide's animations. */
  count: string;
  next: number | null;
  previous: number | null;
  go: (to: number | null) => void;
  goToSlide: (slideId: string) => void;
  /** A key that moves on or back: true when it did. */
  move: (key: string) => boolean;
  control: DeckHtmlControl;
}

/** Going through a deck's slides without editing them (issues #835, #876), as the screens cut it: a slide a step of its animations, or a page of an HTML presentation. */
export function useDeckViewing(document: DeckDocument, quizzes?: DeckLook["quizzes"]): DeckViewing {
  const { t } = useTranslation();
  const cut = useMemo(() => deckSlides({ ...document, quizzes }), [document, quizzes]);
  const [index, setIndex] = useState(0);
  const slideOf = useCallback((one: { deck?: { slideId: string } } | undefined) => document.slides.find((slide) => slide.id === one?.deck?.slideId), [document]);
  const at = cut[index];
  const slide = slideOf(at) ?? null;
  const places = useMemo(() => cut.map((one) => (deckHtmlElement(slideOf(one)!) ? `${one.passIndex}/${one.deck?.step ?? 0}` : `${one.passIndex}`)), [cut, slideOf]);
  const counted = [...new Set(places.slice(0, slidesInOrder(cut)))];
  const next = stepSlide(cut, index, 1);
  const previous = stepSlide(cut, index, -1);
  const go = (to: number | null) => to !== null && setIndex(to);
  const goToSlide = useCallback(
    (slideId: string) => {
      const to = cut.findIndex((one) => one.deck?.slideId === slideId);
      if (to >= 0) setIndex(to);
    },
    [cut],
  );
  const move = (key: string) => {
    if (["ArrowRight", "ArrowDown", "PageDown"].includes(key)) go(next);
    else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(key)) go(previous);
    else return false;
    return true;
  };
  const control: DeckHtmlControl = {
    interactive: true,
    onPage: (page) => {
      const to = cut.findIndex((one) => one.passIndex === at?.passIndex && (one.deck?.step ?? 0) === page);
      if (to >= 0) setIndex(to);
    },
    onKey: move,
  };
  return {
    document,
    index,
    slide,
    step: at?.deck?.step ?? 0,
    isHtml: !!slide && !!deckHtmlElement(slide),
    count: at?.aside ? t("screens.hiddenSlide") : t("slidesApp.playCount", { n: counted.indexOf(places[index] ?? "") + 1, count: counted.length }),
    next,
    previous,
    go,
    goToSlide,
    move,
    control,
  };
}

/** The slide shown, a press moving on; never taller than `maxHeight`, for what's around it to fit. */
export function DeckViewerStage({ viewing, look, maxHeight, testId }: { viewing: DeckViewing; look: DeckLook; maxHeight: string; testId: string }) {
  const { lists, press } = useDeckPresses(viewing.slide?.id);
  const pressing = useMemo(() => ({ lists, onPress: press }), [lists, press]);
  const { document, slide } = viewing;
  const { width, height } = document.size;
  // What its widgets count from (issue #911).
  const slideStarts = useSlideStarts(slide?.id ?? null);
  const live = useMemo(() => ({ slideStarts }), [slideStarts]);
  return (
    <div className="relative mx-auto w-full overflow-hidden rounded-md border bg-black select-none" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc(${maxHeight} * ${width / height})` }} onClick={() => viewing.go(viewing.next)} data-testid={testId} data-slide-id={slide?.id}>
      {slide ? (
        <DeckHtmlHere.Provider value={viewing.control}>
          <DeckGoToHere.Provider value={viewing.goToSlide}>
            <DeckPressHere.Provider value={pressing}>
              <DeckLiveHere.Provider value={live}>
                <PlayedSlide document={document} slide={slide} step={viewing.step} look={look} />
              </DeckLiveHere.Provider>
            </DeckPressHere.Provider>
          </DeckGoToHere.Provider>
        </DeckHtmlHere.Provider>
      ) : null}
    </div>
  );
}

/** Previous and next, and which slide it is of how many. */
export function DeckViewerPager({ viewing, testId }: { viewing: DeckViewing; testId: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-center gap-2">
      <Button variant="outline" size="icon" aria-label={t("speakerFiles.slides.previous")} disabled={viewing.previous === null} onClick={() => viewing.go(viewing.previous)} data-testid={`${testId}-previous`}>
        <ChevronLeft />
      </Button>
      <span className="min-w-20 text-center text-sm tabular-nums" role="status" data-testid={`${testId}-count`}>
        {viewing.count}
      </span>
      <Button variant="outline" size="icon" aria-label={t("speakerFiles.slides.next")} disabled={viewing.next === null} onClick={() => viewing.go(viewing.next)} data-testid={`${testId}-next`}>
        <ChevronRight />
      </Button>
    </div>
  );
}
