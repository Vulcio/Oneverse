import type { DeckDetail, DeckSave, DeckSaveDetail } from "@oneverse/core";
import { DeckViewerPager, DeckViewerStage, useDeckViewing } from "@oneverse/screen/components/deck-viewer";
import { useDeckLook } from "@oneverse/screen/lib/deck-brand";
import type { TFunction } from "i18next";
import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { cn } from "@oneverse/ui/lib/utils";
import { SlideThumb } from "#/components/slide-thumb";
import { apiClient } from "#/lib/api-client";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * A presentation's history (issue #1049): its saves, newest first, with who
 * made each and through which AI app; one opened shows its slides as they
 * were, those it added or changed marked, and is brought back from there by
 * who can change the presentation. That's a save too: nothing is lost by it.
 */
export function DeckHistoryDialog({ deckId, canEdit, saved, onRestored, onClose }: { deckId: string; canEdit: boolean; /** What's changed here saved first; false when it can't be. */ saved: () => Promise<boolean>; onRestored: (deck: DeckDetail) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [saves, setSaves] = useState<DeckSave[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [detail, setDetail] = useState<DeckSaveDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  // The last changes are in the list too, once saved.
  const [ready] = useState(saved);
  useEffect(() => {
    let current = true;
    ready
      .then(() => apiClient.getDeckHistory(deckId))
      .then((list) => {
        if (!current) return;
        setSaves(list);
        setChosen((one) => one ?? list[0]?.id ?? null);
      })
      .catch((err: unknown) => current && setError(message(err)));
    return () => {
      current = false;
    };
  }, [deckId, ready]);
  useEffect(() => {
    if (!chosen) return;
    let current = true;
    setDetail(null);
    setError(null);
    apiClient
      .getDeckSave(deckId, chosen)
      .then((found) => current && setDetail(found))
      .catch((err: unknown) => current && setError(message(err)));
    return () => {
      current = false;
    };
  }, [deckId, chosen]);

  const restore = async (save: DeckSave) => {
    setRestoring(true);
    try {
      if (!(await saved())) return void toast.error(t("slidesApp.saves.failedHint"));
      onRestored(await apiClient.restoreDeckSave(deckId, save.id));
      toast.success(t("slidesApp.history.restored"));
      onClose();
    } catch (err) {
      toast.error(message(err));
    } finally {
      setRestoring(false);
    }
  };
  const when = (date: string) => new Date(date).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-1rem)] flex-col gap-3 overflow-y-auto p-4 sm:max-w-6xl" data-testid="deck-history">
        <DialogHeader>
          <DialogTitle>{t("history.title")}</DialogTitle>
          <DialogDescription>{t("slidesApp.history.hint")}</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
          <ol className="flex max-h-40 flex-col gap-0.5 overflow-y-auto md:max-h-[75dvh]" aria-label={t("history.title")} data-testid="deck-history-list">
            {saves?.map((save) => (
              <li key={save.id}>
                <button
                  type="button"
                  className={cn("flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", save.id === chosen && "bg-muted")}
                  aria-current={save.id === chosen || undefined}
                  onClick={() => setChosen(save.id)}
                  data-testid="deck-history-save"
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">{when(save.savedAt)}</span>
                    {save.current ? <span className="text-xs font-medium text-primary">{t("slidesApp.history.now")}</span> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">{[byWhom(save, t), save.savedAs ? t(`slidesApp.history.as.${save.savedAs}`) : null, t("slidesApp.slides", { count: save.slides })].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="min-w-0">
            {error ? <FieldError>{error}</FieldError> : detail && detail.id === chosen ? <SaveShown key={detail.id} save={detail} canRestore={canEdit && !detail.current} restoring={restoring} onRestore={() => void restore(detail)} /> : <Spinner label={t("common.loading")} className="mx-auto my-16" />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One of its saves: what it changed, its slides, and bringing it back. */
function SaveShown({ save, canRestore, restoring, onRestore }: { save: DeckSaveDetail; canRestore: boolean; restoring: boolean; onRestore: () => void }) {
  const { t } = useTranslation();
  const { document, changes } = save;
  const look = useDeckLook(useMemo(() => ({ files: save.files, brand: save.brand, passages: save.passages, calendars: save.calendars, quizzes: save.quizzes, placeholders: false }), [save]));
  const viewing = useDeckViewing(document, save.quizzes);
  const shown = useMemo(() => document.slides.filter((slide) => !slide.hidden), [document]);
  const marks = useMemo(() => new Map([...(changes?.added ?? []).map((id) => [id, "added"] as const), ...(changes?.changed ?? []).map((id) => [id, "changed"] as const)]), [changes]);
  // Opened on the first slide it's about.
  const { goToSlide } = viewing;
  useEffect(() => {
    const first = shown.find((slide) => marks.has(slide.id));
    if (first) goToSlide(first.id);
  }, [goToSlide, marks, shown]);
  const slideId = viewing.slide?.id;
  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(event: KeyboardEvent) => {
        if (viewing.move(event.key)) event.preventDefault();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm" data-testid="deck-history-changes">
          {changesSaid(save, t)}
        </p>
        {canRestore ? (
          <Button size="sm" disabled={restoring} onClick={onRestore} data-testid="deck-history-restore">
            {restoring ? <Spinner /> : <RotateCcw />}
            {t("history.restore")}
          </Button>
        ) : null}
      </div>
      {shown.length ? (
        <>
          <DeckViewerStage viewing={viewing} look={look} maxHeight="50dvh" testId="deck-history-stage" />
          <ol className="flex gap-2 overflow-x-auto p-1" aria-label={t("slidesApp.preview.slides")} data-testid="deck-history-slides">
            {shown.map((slide, at) => {
              const mark = marks.get(slide.id);
              return (
                <li key={slide.id} className="w-28 shrink-0">
                  <button
                    type="button"
                    className={cn("relative block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring", slide.id === slideId && "ring-2 ring-primary")}
                    aria-label={[t("slidesApp.preview.slide", { n: at + 1 }), mark && t(`slidesApp.history.${mark}`)].filter(Boolean).join(" · ")}
                    aria-current={slide.id === slideId || undefined}
                    onClick={() => goToSlide(slide.id)}
                    data-mark={mark}
                  >
                    <SlideThumb size={document.size} slide={slide} deck={document} files={save.files} brand={save.brand} passages={save.passages} calendars={save.calendars} quizzes={save.quizzes} />
                    {mark ? <span className={cn("absolute top-1 left-1 rounded px-1 text-[0.65rem] leading-4 font-medium text-white", mark === "added" ? "bg-green-700" : "bg-blue-700")}>{t(`slidesApp.history.${mark}`)}</span> : null}
                  </button>
                </li>
              );
            })}
          </ol>
          <DeckViewerPager viewing={viewing} testId="deck-history" />
        </>
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-md border bg-muted text-muted-foreground">{t("slidesApp.preview.none")}</div>
      )}
    </div>
  );
}

/** Who made it: "Brice", or "Brice via Claude" through an AI app (issue #751). */
function byWhom(save: DeckSave, t: TFunction): string | null {
  const name = save.savedBy?.displayName;
  if (!name) return save.viaApp;
  return save.viaApp ? t("history.byVia", { name, app: save.viaApp }) : name;
}

/** "2 slides added · 1 slide changed", or that it's the oldest one kept. */
function changesSaid({ changes, revision }: DeckSaveDetail, t: TFunction): string {
  if (!changes) return t(revision === 0 ? "slidesApp.history.first" : "slidesApp.history.oldest");
  const { added, changed, removed, moved, design } = changes;
  const said = [
    added.length ? t("slidesApp.history.addedCount", { count: added.length }) : null,
    changed.length ? t("slidesApp.history.changedCount", { count: changed.length }) : null,
    removed ? t("slidesApp.history.removedCount", { count: removed }) : null,
    moved ? t("slidesApp.history.moved") : null,
    design ? t("slidesApp.history.design") : null,
  ].filter(Boolean);
  return said.length ? said.join(" · ") : t("slidesApp.history.nothing");
}
