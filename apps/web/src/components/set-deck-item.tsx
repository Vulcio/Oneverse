import { deckSlideName, type DeckSummary, type QuizSummary, type SetItemDeck, type SetlistDetail } from "@oneverse/core";
import { publicEnvValue } from "@oneverse/app/public-env";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { ListChecks, Presentation, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";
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
  const open = slidesUrl(deck.id, quiz ? "quizzes" : "decks");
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
              <DeckSlideView deck={deck.document} slide={slide} look={{ files: deck.files, brand: deck.brand ?? null, passages: deck.passages, quizzes: deck.quizzes }} />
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

/** A deck for the screens (issue #646): one of the decks the person sees. */
export function AddDeck({ set, onAdded }: { set: SetlistDetail; onAdded: (set: SetlistDetail) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    if (!open || decks) return;
    apiClient
      .listDecks()
      .then(setDecks)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [open, decks]);
  const add = async (deck: DeckSummary) => {
    setAdding(deck.id);
    setError(null);
    try {
      onAdded(await apiClient.addSetlistItem(set.id, { deckId: deck.id }));
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(null);
    }
  };
  const make = slidesUrl();
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-xs text-muted-foreground">{t("sets.deck.addHint")}</p>
      <Button size="sm" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="set-add-deck">
        {t("sets.deck.add")}
      </Button>
      {open && decks ? (
        decks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {make ? (
              <a href={make} className="text-primary hover:underline">
                {t("sets.deck.none")}
              </a>
            ) : (
              t("sets.deck.none")
            )}
          </p>
        ) : (
          <ul className="flex w-full flex-col divide-y rounded-md border" data-testid="set-deck-choices">
            {decks.map((deck) => (
              <li key={deck.id} className="flex items-center gap-2 px-3 py-2">
                <Presentation className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {deck.name}
                  {deck.ownerName ? <span className="text-muted-foreground"> · {deck.ownerName}</span> : null}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{t("sets.deck.slides", { count: deck.slides })}</span>
                <Button size="sm" variant="outline" disabled={adding !== null} aria-label={t("sets.deck.addThis", { name: deck.name })} onClick={() => void add(deck)}>
                  {t("sets.add")}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

/** A quiz for the screens on its own (issue #709): one of the quizzes the person sees, drawn as a Quiz slide. */
export function AddQuiz({ set, onAdded }: { set: SetlistDetail; onAdded: (set: SetlistDetail) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    if (!open || quizzes) return;
    apiClient
      .listQuizzes()
      .then(setQuizzes)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [open, quizzes]);
  const add = async (quiz: QuizSummary) => {
    setAdding(quiz.id);
    setError(null);
    try {
      onAdded(await apiClient.addSetlistItem(set.id, { quizId: quiz.id }));
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(null);
    }
  };
  const make = slidesUrl(undefined, "quizzes");
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-xs text-muted-foreground">{t("sets.quiz.addHint")}</p>
      <Button size="sm" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="set-add-quiz">
        {t("sets.quiz.add")}
      </Button>
      {open && quizzes ? (
        quizzes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {make ? (
              <a href={make} className="text-primary hover:underline">
                {t("sets.quiz.none")}
              </a>
            ) : (
              t("sets.quiz.none")
            )}
          </p>
        ) : (
          <ul className="flex w-full flex-col divide-y rounded-md border" data-testid="set-quiz-choices">
            {quizzes.map((quiz) => (
              <li key={quiz.id} className="flex items-center gap-2 px-3 py-2">
                <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {quiz.name}
                  {quiz.ownerName ? <span className="text-muted-foreground"> · {quiz.ownerName}</span> : null}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{t("sets.quiz.questions", { count: quiz.questions })}</span>
                <Button size="sm" variant="outline" disabled={adding !== null} aria-label={t("sets.quiz.addThis", { name: quiz.name })} onClick={() => void add(quiz)}>
                  {t("sets.add")}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

/**
 * A text item turned into slides (issue #648): a deck made from its text, a
 * slide a paragraph, which the item then shows - to make it more in
 * Oneverse Slides.
 */
export function TurnIntoSlides({ setlistId, itemId, onTurned }: { setlistId: string; itemId: string; onTurned: () => void }) {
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
        {t("sets.deck.turnIntoSlides")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("sets.deck.turnIntoSlidesHint")}</p>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
