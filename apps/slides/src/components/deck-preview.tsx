import { ApiError, type DeckDetail } from "@oneverse/core";
import { DeckViewerPager, DeckViewerStage, useDeckViewing } from "@oneverse/screen/components/deck-viewer";
import { useDeckLook } from "@oneverse/screen/lib/deck-brand";
import { Link, useNavigate } from "@tanstack/react-router";
import { Pencil, Play, Presentation } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { PrivateMark } from "@oneverse/ui/components/private-mark";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { deckChecks, useSettledChecks } from "#/lib/deck-check";
import { ImportNotice } from "#/components/import-summary";
import { DeckPlayer } from "#/components/deck-player";
import { SlideThumb } from "#/components/slide-thumb";
import { apiClient } from "#/lib/api-client";
import { useCalendarsKept } from "#/lib/calendars";

/** How often one whose slides are being made is read again. */
const IMPORT_POLL_MS = 1500;

/**
 * A presentation looked through without opening the editor (issue #876): its
 * slides as the screens show them, with their thumbnails to jump, and Play
 * and Edit from there. One whose slides are being made from a file says how
 * far they got, and shows them once they're there.
 */
export function DeckPreview({ deckId, onClose }: { /** Null: closed. */ deckId: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState<DeckDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDeck(null);
    setError(null);
    if (!deckId) return;
    let current = true;
    apiClient
      .getDeck(deckId)
      .then((found) => current && setDeck(found))
      .catch((err: unknown) => current && setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : err instanceof Error ? err.message : String(err)));
    return () => {
      current = false;
    };
  }, [deckId, t]);
  const state = deck?.importing?.state;
  const making = state === "waiting" || state === "working";
  useEffect(() => {
    if (!deckId || !making) return;
    let current = true;
    const poll = setInterval(() => {
      apiClient
        .getDeck(deckId)
        .then((found) => current && setDeck(found))
        .catch(() => undefined);
    }, IMPORT_POLL_MS);
    return () => {
      current = false;
      clearInterval(poll);
    };
  }, [deckId, making]);
  if (!deckId) return null;
  if (deck?.id === deckId) return <Preview key={deckId} deck={deck} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-5xl" data-testid="deck-preview-loading">
        <DialogTitle>{t("slidesApp.preview.title")}</DialogTitle>
        {error ? <FieldError>{error}</FieldError> : <Spinner label={t("common.loading")} />}
      </DialogContent>
    </Dialog>
  );
}

function Preview({ deck, onClose }: { deck: DeckDetail; onClose: () => void }) {
  const { t } = useTranslation();
  const { document } = deck;
  const calendars = useCalendarsKept(deck, () => apiClient.getDeck(deck.id));
  const look = useDeckLook(useMemo(() => ({ files: deck.files, brand: deck.brand, passages: deck.passages, calendars, quizzes: deck.quizzes, placeholders: false }), [deck, calendars]));
  const viewing = useDeckViewing(document, deck.quizzes);
  const [playing, setPlaying] = useState(false);
  const navigate = useNavigate();
  const [noticeClosed, setNoticeClosed] = useState(false);
  const { importing } = deck;
  const making = importing?.state === "waiting" || importing?.state === "working";
  // What its import left to check (issue #685), for who can: said here, looked at in the editor.
  const settled = useSettledChecks(deck.id);
  const toCheck = useMemo(() => (deck.canEdit && importing?.state === "done" ? deckChecks(document, importing, new Set(settled)).length : 0), [deck.canEdit, document, importing, settled]);
  const shown = useMemo(() => document.slides.filter((slide) => !slide.hidden), [document]);
  const slideId = viewing.slide?.id;
  const strip = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Braces: Chrome's scrollIntoView returns a promise, which isn't a clean-up.
    strip.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [slideId]);
  const edit = (
    <Link to="/decks/$deckId" params={{ deckId: deck.id }} className={buttonVariants({ variant: deck.canEdit ? "default" : "outline" })} data-testid="deck-preview-edit">
      {deck.canEdit ? <Pencil /> : <Presentation />}
      {deck.canEdit ? t("slidesApp.preview.edit") : t("slidesApp.deckMenu.open")}
    </Link>
  );
  if (playing)
    return (
      <DeckPlayer
        document={document}
        look={look}
        startSlideId={slideId ?? null}
        deckId={deck.id}
        onClose={(last) => {
          setPlaying(false);
          if (last && last !== slideId) viewing.goToSlide(last);
        }}
      />
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 sm:max-w-5xl"
        onKeyDown={(event: KeyboardEvent) => {
          if (viewing.move(event.key)) event.preventDefault();
        }}
        data-testid="deck-preview"
        data-index={viewing.index}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 leading-snug">
            <span className="min-w-0 truncate">{deck.name}</span>
            {deck.ownerScope === "USER" && !deck.ownerName && !deck.isShared ? <PrivateMark label={t("slidesApp.private")} className="shrink-0 text-muted-foreground" /> : null}
          </DialogTitle>
          <DialogDescription>{[deck.ownerName ?? t("slidesApp.mine"), t("slidesApp.slides", { count: document.slides.length })].join(" · ")}</DialogDescription>
        </DialogHeader>
        {importing && !noticeClosed && (making || importing.state === "failed" || toCheck) ? (
          <div className="overflow-hidden rounded-md">
            <ImportNotice importing={importing} toCheck={toCheck} onReview={() => void navigate({ to: "/decks/$deckId", params: { deckId: deck.id } })} onClose={() => setNoticeClosed(true)} />
          </div>
        ) : null}
        {shown.length ? (
          <>
            <DeckViewerStage viewing={viewing} look={look} maxHeight="58dvh" testId="deck-preview-stage" />
            {shown.length > 1 ? (
              <ol ref={strip} className="flex gap-2 overflow-x-auto p-1" aria-label={t("slidesApp.preview.slides")} data-testid="deck-preview-strip">
                {shown.map((slide, at) => (
                  <li key={slide.id} className="w-24 shrink-0">
                    <button type="button" className={cn("block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring", slide.id === slideId && "ring-2 ring-primary")} aria-label={t("slidesApp.preview.slide", { n: at + 1 })} aria-current={slide.id === slideId || undefined} onClick={() => viewing.goToSlide(slide.id)}>
                      <SlideThumb size={document.size} slide={slide} deck={document} files={deck.files} brand={deck.brand} passages={deck.passages} calendars={calendars} quizzes={deck.quizzes} />
                    </button>
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        ) : (
          <div className="mx-auto flex aspect-video w-full items-center justify-center rounded-md border bg-muted text-muted-foreground" style={{ maxWidth: `calc(58dvh * ${16 / 9})` }}>
            {making ? <Spinner className="size-8" /> : t("slidesApp.preview.none")}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {shown.length ? <DeckViewerPager viewing={viewing} testId="deck-preview" /> : <span />}
          <div className="ml-auto flex gap-2">
            {shown.length ? (
              <Button variant="outline" onClick={() => setPlaying(true)} data-testid="deck-preview-play">
                <Play />
                {t("slidesApp.play")}
              </Button>
            ) : null}
            {edit}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
