import { deckSlideFace, deckSlideName, type SetItemDeck } from "@oneverse/core";
import { publicEnvValue } from "@oneverse/app/public-env";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { WandSparkles } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

/** Oneverse Slides' address (issue #646), when this server has it: where a deck is made and changed. */
export function slidesUrl(deckId?: string, kind: "decks" | "quizzes" = "decks"): string | null {
  const base = publicEnvValue("SLIDES_URL")?.replace(/\/+$/, "");
  return base ? `${base}${deckId ? `/${kind}/${encodeURIComponent(deckId)}` : kind === "quizzes" ? "/quizzes" : ""}` : null;
}

/** A deck in a set (issue #646): its slides as the screens show them, each with its notes. */
export function DeckItemSlides({ deck, quiz = false }: { deck: SetItemDeck; /** A quiz on its own (issue #709): its deck is the quiz's one slide. */ quiz?: boolean }) {
  const { t } = useTranslation();
  const { width, height } = deck.document.size;
  const shown = deck.document.slides.filter((slide) => !slide.hidden);
  // The set's own photos or video (issue #906) aren't in Oneverse Slides.
  const open = deck.media ? null : slidesUrl(deck.id, quiz ? "quizzes" : "decks");
  // Audio (issue #909) has nothing to see: its tracks, to listen to.
  if (deck.media?.kind === "audio")
    return (
      <ol className="flex flex-col gap-3" data-testid="set-audio-tracks">
        {shown.map((slide, index) => {
          const sound = slide.elements.find((element) => element.kind === "sound");
          return (
            <li key={slide.id} className="flex flex-col gap-1 text-sm">
              <span>
                {index + 1}. {deckSlideName(slide, "")}
              </span>
              <audio controls preload="none" src={deck.files.find((file) => file.id === sound?.file)?.url} className="w-full max-w-md" aria-label={deckSlideName(slide, "")} />
            </li>
          );
        })}
      </ol>
    );
  return (
    <div className="flex flex-col gap-4" data-testid="set-deck-slides">
      {open ? (
        <a href={open} className="self-start text-sm text-primary hover:underline">
          {t(quiz ? "sets.quiz.open" : "sets.deck.open")}
        </a>
      ) : null}
      <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((slide, index) => (
          <li key={slide.id} className="flex flex-col gap-1.5">
            <div className="relative overflow-hidden rounded-md border bg-black" style={{ aspectRatio: `${width} / ${height}` }}>
              <DeckSlideView deck={deck.document} slide={slide} look={{ files: deck.files, brand: deck.brand ?? null, passages: deck.passages, calendars: deck.calendars, quizzes: deck.quizzes }} step={deckSlideFace(slide)} />
            </div>
            <span className="text-xs text-muted-foreground">
              {index + 1}. {deckSlideName(slide, "")}
            </span>
            {slide.notes ? <p className="text-xs whitespace-pre-line">{slide.notes}</p> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * A text item turned into slides (issue #648): a deck made from its text, a
 * slide a paragraph, which the item then shows - to make it more in
 * Oneverse Slides. Or the set's own photos or video (#906), made one.
 */
export function TurnIntoSlides({ setlistId, itemId, media = false, onTurned }: { setlistId: string; itemId: string; media?: boolean; onTurned: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.turnSetItemIntoSlides(setlistId, itemId);
      onTurned();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void turn()} data-testid="turn-into-slides">
        <WandSparkles />
        {t(media ? "sets.media.turnInto" : "sets.deck.turnIntoSlides")}
      </Button>
      <p className="text-xs text-muted-foreground">{t(media ? "sets.media.turnIntoHint" : "sets.deck.turnIntoSlidesHint")}</p>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
