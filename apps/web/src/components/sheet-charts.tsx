import { taskStarted } from "@oneverse/app/background-tasks";
import type { SongbookSheetCharts } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { FileMusic, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { FieldError } from "@oneverse/ui/components/field";
import { apiClient } from "#/lib/api-client";

const ASKED_AGAIN_AFTER_MS = 2000;
const TAKEN = ["bars", "chords", "chart"] as const;

/** A songbook's charts made or completed from its songs' sheet music (issue #1099): what there is to take, how far it is, what came of it, and taking it back. Nothing is shown until there's some. */
export function SongbookSheetChartsCard({ songbookId }: { songbookId: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<SongbookSheetCharts | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = state?.run ?? null;
  const undoing = run?.status === "undoing";
  const working = undoing || run?.status === "queued" || run?.status === "running";
  useEffect(() => {
    let current = true;
    const ask = () =>
      apiClient.getSongbookSheetCharts(songbookId).then(
        (found) => current && setState(found),
        // Offline, or an older API: no card, or asked again while it's under way.
        () => current && setState((before) => before && { ...before }),
      );
    if (!state) void ask();
    const timer = working ? setTimeout(() => void ask(), ASKED_AGAIN_AFTER_MS) : undefined;
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [songbookId, state, working]);

  const todo = state ? state.bars + state.chords + state.chart : 0;
  if (!state || (!todo && !run)) return null;
  const made = run ? run.bars + run.chords + run.chart : 0;

  async function ask(request: Promise<SongbookSheetCharts>) {
    setBusy(true);
    setError(null);
    try {
      setState(await request);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="songbook-sheet-charts">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <FileMusic className="size-4" aria-hidden />
          {t("sheetCharts.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {working && run ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="flex items-center gap-2" role="status">
                <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
                {t(undoing ? "sheetCharts.undoing" : "sheetCharts.progress", { done: run.done, total: run.total })}
              </p>
              {undoing ? null : (
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void ask(apiClient.stopSongbookSheetCharts(songbookId))}>
                  {t("sheetCharts.stop")}
                </Button>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-primary transition-[width]" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{t("songbookConversions.leave")}</p>
          </div>
        ) : null}
        {!working && run ? (
          <div className="flex flex-col items-start gap-2">
            {run.status === "stopped" || run.status === "failed" ? <p>{t(run.status === "stopped" ? "sheetCharts.stopped" : "sheetCharts.failed")}</p> : null}
            {run.undone ? <p>{t("sheetCharts.undone", { count: run.undone })}</p> : null}
            {run.kept ? <p>{t("sheetCharts.kept", { count: run.kept })}</p> : null}
            {made ? (
              <>
                <p>{t("sheetCharts.made", { count: made })}</p>
                <ConfirmButton label={t("sheetCharts.undo")} confirmLabel={t("sheetCharts.undoConfirm")} busyLabel={t("sheetCharts.undoConfirm")} cancelLabel={t("songEditor.cancel")} busy={busy} onConfirm={() => ask(apiClient.undoSongbookSheetCharts(songbookId))} />
                <p className="text-xs text-muted-foreground">{t("sheetCharts.undoHint")}</p>
              </>
            ) : null}
          </div>
        ) : null}
        {!working && todo ? (
          <div className="flex flex-col items-start gap-2">
            <ul className="flex flex-col gap-1">{TAKEN.map((took) => (state[took] ? <li key={took}>{t(`sheetCharts.${took}`, { count: state[took] })}</li> : null))}</ul>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void ask(apiClient.makeSongbookSheetCharts(songbookId)).then(taskStarted)}>
              {t("sheetCharts.start", { count: todo })}
            </Button>
          </div>
        ) : null}
        {state.left.length ? (
          <div className="flex flex-col gap-2">
            <p>{t("sheetCharts.left")}</p>
            <ul className="flex max-h-48 flex-col gap-1 overflow-auto text-xs">
              {state.left.map((song) => (
                <li key={song.songVersionId}>
                  <Link to="/library/$songVersionId" params={{ songVersionId: song.songVersionId }} className="font-medium hover:underline">
                    {[song.entryCode, song.title].filter(Boolean).join(" ")}
                  </Link>{" "}
                  <span className="text-muted-foreground">{t(`sheetCharts.why.${song.why}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}
