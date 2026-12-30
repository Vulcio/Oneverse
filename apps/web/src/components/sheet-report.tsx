import type { Attachment, SheetReport, SongbookSheets } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ListMusic } from "lucide-react";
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

/** A songbook's converted sheets (issue #1057): how many, and the songs with places to check. Nothing is shown until there are some. */
export function SongbookSheetsCard({ songbookId }: { songbookId: string }) {
  const { t } = useTranslation();
  const [sheets, setSheets] = useState<SongbookSheets | null>(null);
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
  }, [songbookId]);
  if (!sheets?.sheets) return null;
  return (
    <Card data-testid="songbook-sheets">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <ListMusic className="size-4" aria-hidden />
          {t("sheetReport.title")}
        </CardTitle>
        <CardDescription>
          {t("sheetReport.sheets", { count: sheets.sheets })} {sheets.toCheck ? t("sheetReport.toCheck", { count: sheets.toCheck }) : t("sheetReport.noneToCheck")} {t("sheetReport.notProof")}
        </CardDescription>
      </CardHeader>
      {sheets.songs.length ? (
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
