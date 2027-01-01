import { taskStarted } from "@oneverse/app/background-tasks";
import type { Attachment, ConvertSongbookSheetsRequest, SheetReport, SongbookSheetConversions, SongbookSheets } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ListMusic, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { cn } from "@oneverse/ui/lib/utils";
import { placeText } from "#/components/sheet-review/places";
import { apiClient } from "#/lib/api-client";
import { useSheetMusicOpen } from "#/lib/sheet-view";

/** What the converter that made a sheet flagged in it (issue #1057), under the file: how many places, then which. */
export function SheetReportLine({ songVersionId, attachment }: { songVersionId: string; attachment: Attachment }) {
  const { t } = useTranslation();
  const sheetMusicOpen = useSheetMusicOpen();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<SheetReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = attachment.sheetReport;
  if (!summary) return null;

  async function toggle() {
    setOpen(!open);
    if (open || report) return;
    setError(null);
    try {
      setReport(await apiClient.getSheetReport(songVersionId, attachment.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const said = summary.checked ? t("sheetReport.checked") : summary.toCheck ? t("sheetReport.places", { count: summary.toCheck }) : t("sheetReport.nothingFlagged");
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="sheet-report">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <span className={cn(summary.toCheck > 0 && !summary.checked && "font-medium text-foreground")}>{said}</span>
        {summary.source === "digital" || summary.source === "picture" ? <span>{t(summary.source === "digital" ? "sheetReport.fromDigital" : "sheetReport.fromPicture")}</span> : null}
        {sheetMusicOpen ? (
          <Button variant="outline" size="sm" render={<Link to="/library/$songVersionId/sheet-review/$attachmentId" params={{ songVersionId, attachmentId: attachment.id }} search={{}} />} data-testid="sheet-review-open">
            {t("sheetReview.open")}
          </Button>
        ) : null}
        {summary.toCheck > 0 ? (
          <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => void toggle()}>
            {t("sheetReport.show")}
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        ) : null}
      </div>
      {open && report ? (
        <ul className="flex flex-col gap-1">
          {report.places.filter((place) => place.check && !place.mark).map((place, index) => (
            <li key={index}>
              {place.page ? <span className="text-muted-foreground">{t("sheetReport.page", { page: place.page })} </span> : null}
              {placeText(t, place)}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

const ASKED_AGAIN_AFTER_MS = 5000;

/** A songbook's converted sheets (issue #1057): how many, and the songs with places to check; and its PDFs made into sheet music at once (issue #1086). Nothing is shown until there are some of either. */
export function SongbookSheetsCard({ songbookId }: { songbookId: string }) {
  const { t } = useTranslation();
  const [sheets, setSheets] = useState<SongbookSheets | null>(null);
  const [conversions, setConversions] = useState<SongbookSheetConversions | null>(null);
  const done = conversions?.progress ? conversions.progress.done : -1;
  useEffect(() => {
    let current = true;
    apiClient.getSongbookSheets(songbookId).then(
      (found) => current && setSheets(found),
      // Offline, or an older API: no card.
      () => {},
    );
    return () => {
      current = false;
    };
    // Again as each new sheet comes in.
  }, [songbookId, done]);
  useEffect(() => {
    let current = true;
    const ask = () =>
      apiClient.getSongbookSheetConversions(songbookId).then(
        (found) => current && setConversions(found),
        () => current && setConversions((before) => before && { ...before }),
      );
    if (!conversions) void ask();
    const timer = conversions?.progress ? setTimeout(() => void ask(), ASKED_AGAIN_AFTER_MS) : undefined;
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [songbookId, conversions]);
  const toConvert = !!conversions && (!!conversions.progress || (conversions.available && conversions.missing + conversions.older + conversions.failed > 0));
  if (!sheets?.sheets && !toConvert) return null;
  return (
    <Card data-testid="songbook-sheets">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <ListMusic className="size-4" aria-hidden />
          {t("sheetReport.title")}
        </CardTitle>
        {sheets?.sheets ? (
          <CardDescription>
            {t("sheetReport.sheets", { count: sheets.sheets })} {sheets.toCheck ? t("sheetReport.toCheck", { count: sheets.toCheck }) : t("sheetReport.noneToCheck")} {t("sheetReport.notProof")}
          </CardDescription>
        ) : null}
      </CardHeader>
      {toConvert ? <SongbookConversions songbookId={songbookId} conversions={conversions} onChange={setConversions} /> : null}
      {sheets?.songs.length ? (
        <CardContent>
          <ul className="flex max-h-80 flex-col divide-y overflow-auto">
            {sheets.songs.map((song) => (
              <li key={song.attachmentId} className="flex items-center gap-3 py-2 text-sm" data-testid="songbook-sheet">
                <span className="w-12 shrink-0 text-xs text-muted-foreground">{song.entryCode}</span>
                <Link to="/library/$songVersionId/sheet-review/$attachmentId" params={{ songVersionId: song.songVersionId, attachmentId: song.attachmentId }} search={{ songbook: songbookId }} className="min-w-0 flex-1 truncate hover:underline">
                  {song.title}
                </Link>
                <span className="text-xs whitespace-nowrap text-muted-foreground">{t("sheetReport.places", { count: song.places })}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      ) : null}
    </Card>
  );
}

/** The songbook's PDFs made into sheet music (issue #1086): what there is to convert, how far it is, and what couldn't be. */
function SongbookConversions({ songbookId, conversions, onChange }: { songbookId: string; conversions: SongbookSheetConversions; onChange: (next: SongbookSheetConversions) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { progress, failures } = conversions;

  async function ask(request: Promise<SongbookSheetConversions>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await request);
      taskStarted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const convert = (which: ConvertSongbookSheetsRequest["which"]) => () => void ask(apiClient.convertSongbookSheets(songbookId, which));

  return (
    <CardContent className="flex flex-col gap-3 text-sm" data-testid="songbook-conversions">
      {progress ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex items-center gap-2" role="status">
              <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
              {t("songbookConversions.progress", { done: progress.done, total: progress.total })}
            </p>
            {progress.waiting ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void ask(apiClient.stopSongbookSheetConversions(songbookId))}>
                {t("songbookConversions.stop")}
              </Button>
            ) : null}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full bg-primary transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">{conversions.heldBack ? t("songbookConversions.heldBack", { why: conversions.heldBack }) : t("songbookConversions.leave")}</p>
        </div>
      ) : null}
      {!progress && conversions.missing + conversions.older > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {conversions.missing ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={convert("missing")}>
                {t("songbookConversions.make", { count: conversions.missing })}
              </Button>
            ) : null}
            {conversions.older ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={convert("older")}>
                {t("songbookConversions.again", { count: conversions.older })}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{conversions.older ? t("songbookConversions.newer") : t("songbookConversions.hint")}</p>
        </div>
      ) : null}
      {failures.length ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p>{t("songbookConversions.failed", { count: conversions.failed })}</p>
            {progress ? null : (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={convert("failed")}>
                {t("sheetConversion.retry")}
              </Button>
            )}
          </div>
          <ul className="flex max-h-48 flex-col gap-1 overflow-auto text-xs">
            {failures.map((failure, index) => (
              <li key={index}>
                <Link to="/library/$songVersionId" params={{ songVersionId: failure.songVersionId }} search={{ tab: "files" }} className="font-medium hover:underline">
                  {[failure.entryCode, failure.title].filter(Boolean).join(" ")}
                </Link>{" "}
                <span className="text-muted-foreground">{failure.error}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </CardContent>
  );
}
