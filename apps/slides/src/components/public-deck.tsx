import { ApiError, type PublicDeck } from "@oneverse/core";
import { DeckViewerPager, DeckViewerStage, useDeckViewing } from "@oneverse/screen/components/deck-viewer";
import { useDeckLook } from "@oneverse/screen/lib/deck-brand";
import { Maximize } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Spinner } from "@oneverse/ui/components/spinner";
import { DeckPlayer } from "#/components/deck-player";
import { apiClient } from "#/lib/api-client";
import { useCalendarsKept } from "#/lib/calendars";

/** What a presentation's public link opens (issue #905): its slides to go through, and full screen. */
export function PublicDeckPage({ token }: { token: string }) {
  const { t } = useTranslation();
  const [deck, setDeck] = useState<PublicDeck | null>(null);
  const [failed, setFailed] = useState<"gone" | "failed" | null>(null);
  const read = useCallback(() => {
    setFailed(null);
    apiClient
      .getPublicDeck(token)
      .then(setDeck)
      .catch((err: unknown) => setFailed(err instanceof ApiError && err.status === 404 ? "gone" : "failed"));
  }, [token]);
  useEffect(read, [read]);
  useEffect(() => {
    if (deck) document.title = deck.name;
  }, [deck]);
  if (deck) return <PublicViewer deck={deck} token={token} />;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      {failed === "gone" ? (
        <>
          <h1 className="text-xl font-semibold" data-testid="public-deck-gone">{t("slidesApp.publicView.gone")}</h1>
          <p className="text-muted-foreground">{t("slidesApp.publicView.goneHint")}</p>
        </>
      ) : failed ? (
        <>
          <p role="alert">{t("slidesApp.publicView.failed")}</p>
          <Button onClick={read}>{t("slidesApp.publicView.retry")}</Button>
        </>
      ) : (
        <Spinner className="size-8" label={t("common.loading")} />
      )}
    </main>
  );
}

function PublicViewer({ deck, token }: { deck: PublicDeck; token: string }) {
  const { t } = useTranslation();
  const { document } = deck;
  const calendars = useCalendarsKept(deck, () => apiClient.getPublicDeck(token));
  const look = useDeckLook(useMemo(() => ({ files: deck.files, brand: deck.brand, passages: deck.passages, calendars, quizzes: deck.quizzes, placeholders: false }), [deck, calendars]));
  const viewing = useDeckViewing(document, deck.quizzes);
  const [full, setFull] = useState(false);
  const latest = useRef({ viewing, full });
  latest.current = { viewing, full };
  // The keys anywhere on the page; full screen has its own.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const { viewing, full } = latest.current;
      if (full || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "f" || event.key === "F") setFull(true);
      // The space bar presses the button it's on.
      else if (!viewing.move(event.key === " " && !(event.target instanceof HTMLButtonElement) ? "PageDown" : event.key)) return;
      event.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  if (!viewing.slide)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-muted-foreground" data-testid="public-deck">
        {t("slidesApp.preview.none")}
      </main>
    );
  if (full)
    return (
      <DeckPlayer
        publicly
        document={document}
        look={look}
        startSlideId={viewing.slide.id}
        onClose={(last) => {
          setFull(false);
          if (last && last !== viewing.slide?.id) viewing.goToSlide(last);
        }}
      />
    );
  return (
    <main className="flex min-h-dvh flex-col gap-3 p-3 sm:p-4" data-testid="public-deck" data-index={viewing.index}>
      <h1 className="truncate text-center text-lg font-semibold">{deck.name}</h1>
      <div className="flex flex-1 items-center">
        <DeckViewerStage viewing={viewing} look={look} maxHeight="(100dvh - 9rem)" testId="public-deck-stage" />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <DeckViewerPager viewing={viewing} testId="public-deck" />
        <Button onClick={() => setFull(true)} data-testid="public-deck-full">
          <Maximize />
          {t("slidesApp.publicView.fullScreen")}
        </Button>
      </div>
    </main>
  );
}
