import { deckHtmlElement, deckSlides, slidesInOrder, SPEAKER_FILE_ACCEPT, stepSlide, type DeckLeftOut } from "@oneverse/core";
import type { SpeakerSlidesView } from "@oneverse/app/components/speaker-page";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Check, ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { DeckGoToHere, DeckHtmlHere, type DeckHtmlControl } from "./deck-html.js";
import { DeckPlaysOnline } from "./deck-slide.js";
import { PlayedSlide } from "./played-slide.js";

/**
 * The slides made from a speaker's file (issue #835), as the screens will
 * show them, for the speaker to go through on their upload page: nothing to
 * edit, what changed from their file listed, then right or corrected.
 */
export function SpeakerSlidesDialog({ file, slides, onRight, onCorrected, onClose }: SpeakerSlidesView) {
  const { t, i18n } = useTranslation();
  const { document } = slides;
  const slideOf = useCallback((one: { deck?: { slideId: string } } | undefined) => document.slides.find((slide) => slide.id === one?.deck?.slideId), [document]);
  // As screens cut it: a slide a step of its animations, or a page of an HTML presentation.
  const cut = useMemo(() => deckSlides(document), [document]);
  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const look = useMemo(() => ({ files: slides.files }), [slides.files]);
  const at = cut[index];
  const slide = slideOf(at);
  const isHtml = !!slide && !!deckHtmlElement(slide);
  // What's counted: slides, and an HTML presentation's pages - not a slide's animations.
  const places = useMemo(() => cut.map((one) => (deckHtmlElement(slideOf(one)!) ? `${one.passIndex}/${one.deck?.step ?? 0}` : `${one.passIndex}`)), [cut, slideOf]);
  const counted = [...new Set(places.slice(0, slidesInOrder(cut)))];
  const next = stepSlide(cut, index, 1);
  const previous = stepSlide(cut, index, -1);
  const go = (to: number | null) => to !== null && setIndex(to);
  const goToSlide = useCallback((slideId: string) => {
    const to = cut.findIndex((one) => one.deck?.slideId === slideId);
    if (to >= 0) setIndex(to);
  }, [cut]);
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
  const { outside, ...left } = slides.leftOut;
  const things = (Object.entries(left) as [keyof DeckLeftOut, number][]).filter(([, count]) => count > 0).map(([kind, count]) => t(`slidesApp.summary.count.${kind}`, { count }));
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  const changes = [slides.fonts.length ? t("speakerFiles.slides.fonts", { fonts: list.format(slides.fonts) }) : "", things.length ? t("speakerFiles.slides.leftOut", { things: list.format(things) }) : "", outside ? t("speakerFiles.slides.outside") : ""].filter(Boolean);
  const right = async () => {
    setSaving(true);
    setError(false);
    try {
      await onRight();
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 sm:max-w-4xl sm:p-6"
        onKeyDown={(event: KeyboardEvent) => {
          if (move(event.key)) event.preventDefault();
        }}
        data-testid="speaker-slides"
        data-index={index}
      >
        <DialogHeader>
          <DialogTitle className="leading-snug break-words">{t("speakerFiles.slides.title", { name: file.filename })}</DialogTitle>
          <DialogDescription>{t(isHtml ? "speakerFiles.slides.htmlHint" : "speakerFiles.slides.hint")}</DialogDescription>
        </DialogHeader>
        {/* Never taller than leaves room for the buttons. */}
        <div className="relative mx-auto w-full overflow-hidden rounded-md border bg-black select-none" style={{ aspectRatio: `${document.size.width} / ${document.size.height}`, maxWidth: `calc(55dvh * ${document.size.width / document.size.height})` }} onClick={() => go(next)} data-testid="speaker-slides-stage">
          {slide ? (
            <DeckPlaysOnline.Provider value={false}>
              <DeckHtmlHere.Provider value={control}>
                <DeckGoToHere.Provider value={goToSlide}>
                  <PlayedSlide document={document} slide={slide} step={at?.deck?.step ?? 0} look={look} />
                </DeckGoToHere.Provider>
              </DeckHtmlHere.Provider>
            </DeckPlaysOnline.Provider>
          ) : null}
        </div>
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="icon" aria-label={t("speakerFiles.slides.previous")} disabled={previous === null} onClick={() => go(previous)} data-testid="speaker-slides-previous">
            <ChevronLeft />
          </Button>
          <span className="min-w-20 text-center text-sm tabular-nums" role="status" data-testid="speaker-slides-count">{at?.aside ? t("screens.hiddenSlide") : t("slidesApp.playCount", { n: counted.indexOf(places[index] ?? "") + 1, count: counted.length })}</span>
          <Button variant="outline" size="icon" aria-label={t("speakerFiles.slides.next")} disabled={next === null} onClick={() => go(next)} data-testid="speaker-slides-next">
            <ChevronRight />
          </Button>
        </div>
        {changes.length ? (
          <section className="rounded-md bg-muted p-3 text-sm" data-testid="speaker-slides-changes">
            <h3 className="mb-1 font-medium">{t("speakerFiles.slides.changed")}</h3>
            <ul className="list-disc space-y-1 pl-5">
              {changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-center text-sm text-muted-foreground">{t("speakerFiles.slides.same")}</p>
        )}
        {error ? <FieldError>{t("speakerFiles.slides.errorRight")}</FieldError> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <input
            ref={picker}
            type="file"
            accept={SPEAKER_FILE_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const corrected = event.target.files?.[0];
              if (corrected) onCorrected(corrected);
            }}
            data-testid="speaker-corrected-input"
          />
          <Button variant="outline" disabled={saving} onClick={() => picker.current?.click()}>
            <Upload />
            {t("speakerFiles.slides.corrected")}
          </Button>
          <Button disabled={saving} onClick={() => void right()} data-testid="speaker-slides-right">
            <Check />
            {t("speakerFiles.slides.right")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
