import type { DeckImporting } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Spinner } from "@oneverse/ui/components/spinner";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

/** An import, on a line under the bar (issue #683): how far it got, then how many slides came in and how many things to check. */
export function ImportNotice({ importing, toCheck, onReview, onClose }: { importing: DeckImporting; toCheck: number; onReview: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { state } = importing;
  const finished = state === "done" || state === "failed";
  return (
    <div className={state === "failed" ? "border-b bg-destructive/10 text-sm text-destructive" : "border-b bg-accent text-sm text-accent-foreground"} data-testid="deck-importing" data-state={state}>
      <div className="flex items-center gap-2 px-4 py-1.5">
        {finished ? null : <Spinner />}
        <p className="min-w-0 flex-1">
          {state === "failed" ? t("slidesApp.importFailed", { name: importing.name, error: importing.error ?? "" }) : state === "done" ? t("slidesApp.importDone", { name: importing.name, count: importing.done }) : state === "waiting" || !importing.pages ? t("slidesApp.importWaiting", { name: importing.name }) : t("slidesApp.importWorking", { name: importing.name, done: importing.done, pages: importing.pages })}
          {state === "done" && toCheck ? ` ${t("slidesApp.check.found", { count: toCheck })}` : null}
        </p>
        {state === "done" && toCheck ? (
          <Button size="sm" variant="outline" className="h-7" onClick={onReview} data-testid="deck-import-review">
            {t("slidesApp.check.review")}
          </Button>
        ) : null}
        {finished ? (
          <Button size="icon" variant="ghost" className="size-7" aria-label={t("slidesApp.closeImport")} onClick={onClose} data-testid="deck-import-close">
            <X />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
