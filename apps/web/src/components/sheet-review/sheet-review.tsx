import { ApiError, SheetEditError, correctSheet, SHEET_VERSIONS_KEPT, markPlaces, moveBars, readSheetMusic, sheetMusicText, sheetStem, type Attachment, type PlaceMark, type SheetEdit, type SheetEditProblem, type SheetReport, type SongbookSheets } from "@oneverse/core";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, Redo2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";
import { BarEditor } from "./bar-editor";
import { barsOf, barsText, inSongOrder, nextPlace, placeText, placeWhere } from "./places";
import { PdfSide, SheetSide, type Picked } from "./sides";

interface Song {
  id: string;
  title: string;
}

/** The song's PDF the sheet was made from: the one named as it is, else its first. */
const pdfOf = (files: Attachment[], sheet: Attachment) => files.find((file) => sheetStem(file.filename) === sheetStem(sheet.filename)) ?? files[0];

/** The sheet and its report; null when it can't be read. */
async function readSheet(songId: string, fileId: string) {
  const [{ undo, ...report }, blob] = await Promise.all([apiClient.getSheetReport(songId, fileId), apiClient.downloadAttachment(songId, fileId)]);
  const music = readSheetMusic(sheetMusicText(new Uint8Array(await blob.arrayBuffer())) ?? "");
  return music && { report: report as SheetReport, root: music.root, undo };
}
type Read = NonNullable<Awaited<ReturnType<typeof readSheet>>>;

/**
 * A converted sheet gone over beside the PDF it was made from (issue #1054):
 * the converter's places to check one after the other, shown on both sides,
 * each found right, ignored or corrected.
 */
export function SheetReview({ song, file, files, songbookId }: { song: Song; file: Attachment; files: Attachment[]; /** The songbook being gone over: its next song is offered. */ songbookId?: string }) {
  const { t } = useTranslation();
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    readSheet(song.id, file.id).then(
      (found) => {
        if (cancelled) return;
        if (found) setRead(found);
        else setError(t("sheetMusic.unreadable", { name: file.filename }));
      },
      (err) => !cancelled && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      cancelled = true;
    };
    // The file it was opened on: once corrected, the page has the new one already.
  }, []);
  if (error) return <FieldError>{error}</FieldError>;
  if (!read) return <Spinner className="m-6" />;
  return <Review song={song} file={file} files={files} songbookId={songbookId} opened={read} />;
}

function Review({ song, file: openedFile, files, songbookId, opened }: { song: Song; file: Attachment; files: Attachment[]; songbookId?: string; opened: Read }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [file, setFile] = useState(openedFile);
  /** As saved. */
  const [saved, setSaved] = useState(opened);
  /** Corrections not saved yet, each with the place it was made for; `undone`, the ones taken back. */
  const [edits, setEdits] = useState<{ edit: SheetEdit; place: number | null }[]>([]);
  const [undone, setUndone] = useState<typeof edits>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<"pdf" | "sheet">("pdf");
  const [informed, setInformed] = useState(false);

  const { root, report } = useMemo(() => {
    const { root, moved } = correctSheet(saved.root, edits.map(({ edit }) => edit));
    return { root, report: moved.reduce(moveBars, saved.report) };
  }, [saved, edits]);
  const count = Math.max(...root.children.filter((one) => one.name === "part").map((part) => part.children.filter((one) => one.name === "measure").length));

  const pick = (place: number | null): Picked => ({ place, bars: place === null ? null : barsOf(report.places[place]!) });
  const [picked, setPicked] = useState<Picked>(() => pick(nextPlace(opened.report, null)));
  const place = picked.place === null ? undefined : report.places[picked.place];
  const listed = inSongOrder(report).filter((index) => report.places[index]!.check || informed);
  const information = report.places.filter((one) => !one.check).length;
  const left = report.places.filter((one) => one.check && !one.mark).length;
  const position = picked.place === null ? -1 : listed.indexOf(picked.place);
  const canChange = file.canChange;

  const pdfs = files.filter((one) => one.type === "PDF" || one.mimeType === "application/pdf");
  const [pdfId, setPdfId] = useState(() => pdfOf(pdfs, openedFile)?.id);
  const pdf = pdfs.find((one) => one.id === pdfId);

  const blocker = useBlocker({ shouldBlockFn: ({ current, next }) => edits.length > 0 && current.pathname !== next.pathname, enableBeforeUnload: () => edits.length > 0, withResolver: true });

  /** A bar pressed on either side: that bar, and what's to check there. */
  const onPick = (bar: number) => {
    const there = (index: number) => {
      const bars = barsOf(report.places[index]!);
      return !!bars && bar >= bars[0] && bar <= bars[1];
    };
    const found = listed.find((index) => there(index) && !report.places[index]!.mark) ?? listed.find(there) ?? null;
    setError(null);
    setPicked({ place: found, bars: [bar, bar] });
  };
  const failed = (err: unknown) => setError(err instanceof ApiError && err.code === "SHEET_CHANGED" ? t("sheetReview.changed") : err instanceof Error ? err.message : String(err));

  const onEdit = useCallback(
    (edit: SheetEdit): boolean => {
      try {
        const { moved } = correctSheet(root, [edit]);
        setEdits([...edits, { edit, place: picked.place }]);
        setUndone([]);
        setError(null);
        // A bar line put in: both halves stay in view.
        for (const { bar, at, gone } of moved) setPicked(({ place, bars }) => gone ? { place, bars: [Math.min(bar, count - 2), Math.min(bar, count - 2)] } : ({ place, bars: bars && (at === null ? [Math.min(bars[0], bar), Math.max(bar, bars[1] - (bars[1] > bar ? 1 : 0))] : [bars[0], Math.max(bars[1], bar) + 1]) }));
        return true;
      } catch (err) {
        if (!(err instanceof SheetEditError)) throw err;
        const problem: SheetEditProblem = err.problem;
        setError(t(`sheetReview.problems.${problem}`));
        return false;
      }
    },
    [root, count, edits, picked.place, t],
  );
  function step(from: typeof edits, to: typeof edits, setFrom: typeof setEdits, setTo: typeof setEdits) {
    const last = from.at(-1);
    if (!last) return;
    setFrom(from.slice(0, -1));
    setTo([...to, last]);
    setError(null);
    // Bars may be elsewhere now: the place's own.
    if ("bar" in last.edit && ["split", "join", "removeBar", "copyBar"].includes(last.edit.do)) setPicked(last.place === null ? { place: null, bars: [last.edit.bar, last.edit.bar] } : { place: last.place, bars: barsOf(saved.report.places[last.place]!) });
  }

  const goTo = (index: number | null, from: SheetReport = report) => {
    setError(null);
    setPicked(index === null ? { place: null, bars: null } : { place: index, bars: barsOf(from.places[index]!) });
  };
  /** Marks a place, then goes on to the next one left. */
  async function mark(index: number, as: PlaceMark | null) {
    setBusy(true);
    try {
      const marks = [{ place: index, mark: as }];
      await apiClient.reviewSheet(song.id, file.id, { places: marks });
      setSaved((before) => ({ ...before, report: markPlaces(before.report, marks) }));
      if (as) goTo(nextPlace(markPlaces(report, marks), index));
      else setError(null);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }
  async function check(checked: boolean) {
    setBusy(true);
    try {
      await apiClient.reviewSheet(song.id, file.id, { checked });
      setSaved((before) => ({ ...before, report: { ...before.report, checked } }));
      setError(null);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      const places = [...new Set(edits.flatMap((one) => (one.place === null ? [] : [one.place])))];
      const revision = saved.report.revision ?? 0;
      const next = await apiClient.correctSheet(song.id, file.id, { revision, edits: edits.map(({ edit }) => edit), places });
      const corrected = { ...markPlaces(report, places.map((index) => ({ place: index, mark: "corrected" as const }))), corrected: true, revision: revision + 1 };
      setFile(next);
      setSaved({ root, report: corrected, undo: Math.min(SHEET_VERSIONS_KEPT, saved.undo + 1) });
      setEdits([]);
      setUndone([]);
      if (picked.place !== null) goTo(nextPlace(corrected, picked.place), corrected);
      follow(next);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }
  /** The corrected sheet is a file of its own: the address follows it. */
  const follow = (next: Attachment) =>
    void navigate({ to: "/library/$songVersionId/sheet-review/$attachmentId", params: { songVersionId: song.id, attachmentId: next.id }, search: { songbook: songbookId }, replace: true, resetScroll: false, ignoreBlocker: true });
  async function undoSaved() {
    setBusy(true);
    try {
      const next = await apiClient.undoSheet(song.id, file.id, saved.report.revision ?? 0);
      const found = await readSheet(song.id, next.id);
      if (!found) throw new Error(t("sheetMusic.unreadable", { name: next.filename }));
      setFile(next);
      setSaved(found);
      setUndone([]);
      goTo(nextPlace(found.report, null), found.report);
      follow(next);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  const next = useNextSong(songbookId, song.id);
  const partOf = place?.part ? Number(/^P(\d+)$/.exec(place.part)?.[1] ?? 1) - 1 : undefined;
  const corrected = edits.some((one) => one.place === picked.place);

  return (
    <div className="flex flex-col gap-3" data-testid="sheet-review">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="ghost" size="icon" render={<Link to="/library/$songVersionId" params={{ songVersionId: song.id }} />} aria-label={t("sheetReview.backToSong")} title={t("sheetReview.backToSong")}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{song.title}</h1>
          <p className="text-sm text-muted-foreground" data-testid="review-left">
            {left ? t("sheetReview.left", { count: left }) : report.places.some((one) => one.check) ? t("sheetReview.noneLeft") : t("sheetReview.nothingFlagged")}
          </p>
        </div>
        {report.checked ? (
          <Badge variant="success" data-testid="review-checked">
            <CircleCheck />
            {t("sheetReview.songChecked")}
          </Badge>
        ) : null}
        {canChange ? (
          <Button type="button" size="sm" variant={!report.checked && left === 0 ? "default" : "outline"} disabled={busy} onClick={() => void check(!report.checked)} data-testid="review-check">
            {report.checked ? t("sheetReview.uncheckSong") : t("sheetReview.checkSong")}
          </Button>
        ) : null}
        {next && songbookId ? (
          <Button size="sm" variant="outline" className="max-w-full" render={<Link to="/library/$songVersionId/sheet-review/$attachmentId" params={{ songVersionId: next.songVersionId, attachmentId: next.attachmentId }} search={{ songbook: songbookId }} />} data-testid="review-next-song">
            <span className="truncate">{t("sheetReview.nextSong", { song: [next.entryCode, next.title].filter(Boolean).join(" · ") })}</span>
            <ArrowRight />
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border p-0.5 lg:hidden" role="group" aria-label={t("sheetReview.side")}>
          {(["pdf", "sheet"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={side === one} onClick={() => setSide(one)} className={cn("rounded-sm px-3 py-1 text-sm pointer-coarse:py-2", side === one ? "bg-secondary font-medium" : "text-muted-foreground")} data-testid={`review-side-${one}`}>
              {t(`sheetReview.${one}`)}
            </button>
          ))}
        </div>
        {pdfs.length > 1 ? (
          <NativeSelect compact value={pdfId} onChange={(event) => setPdfId(event.target.value)} aria-label={t("sheetReview.which")}>
            {pdfs.map((one) => (
              <option key={one.id} value={one.id}>
                {one.filename}
              </option>
            ))}
          </NativeSelect>
        ) : null}
      </div>
      <div className="grid h-[46dvh] gap-3 lg:h-[54dvh] lg:grid-cols-2">
        <div className={cn("min-h-0 min-w-0", side !== "pdf" && "max-lg:hidden")}>
          {pdf ? <PdfSide key={pdf.id} source={async () => ({ url: (await apiClient.getAttachmentLink(song.id, pdf.id)).url })} name={pdf.filename} report={report} picked={picked} onPick={onPick} shown={side === "pdf"} /> : <p className="rounded-md border p-4 text-sm text-muted-foreground">{t("sheetReview.noPdf")}</p>}
        </div>
        <div className={cn("min-h-0 min-w-0", side !== "sheet" && "max-lg:hidden")}>
          <SheetSide root={root} name={file.filename} report={report} picked={picked} onPick={onPick} shown={side === "sheet"} />
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-md border p-3" data-testid="review-panel">
        <div className="flex flex-wrap items-center gap-2">
          {listed.length ? (
            <div className="flex items-center gap-1">
              <Button type="button" size="icon" variant="ghost" className="pointer-coarse:size-11" disabled={position === 0} onClick={() => goTo(listed[position < 0 ? listed.length - 1 : position - 1]!)} aria-label={t("sheetReview.previousPlace")} title={t("sheetReview.previousPlace")}>
                <ChevronLeft />
              </Button>
              <Button type="button" size="icon" variant="ghost" className="pointer-coarse:size-11" disabled={position === listed.length - 1} onClick={() => goTo(listed[position + 1]!)} aria-label={t("sheetReview.nextPlace")} title={t("sheetReview.nextPlace")} data-testid="review-next-place">
                <ChevronRight />
              </Button>
            </div>
          ) : null}
          <div className="min-w-48 flex-1 text-sm" data-testid="review-place">
            {place ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("sheetReview.place", { number: position + 1, count: listed.length })} · {placeWhere(t, place)}
                </p>
                <p className="font-medium">{placeText(t, place)}</p>
              </>
            ) : (
              <p className="text-muted-foreground">{picked.bars ? barsText(t, picked.bars) : canChange ? t("sheetReview.tapBar") : null}</p>
            )}
          </div>
          {place?.mark ? <Badge variant="muted">{t(`sheetReview.marks.${place.mark}`)}</Badge> : null}
          {place && canChange && picked.place !== null && !corrected ? (
            place.mark ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void mark(picked.place!, null)} data-testid="review-again">
                {t("sheetReview.again")}
              </Button>
            ) : place.check ? (
              <>
                <Button type="button" size="sm" className="pointer-coarse:h-11" disabled={busy} onClick={() => void mark(picked.place!, "right")} data-testid="review-right">
                  <Check />
                  {t("sheetReview.right")}
                </Button>
                <Button type="button" size="sm" variant="outline" className="pointer-coarse:h-11" disabled={busy} onClick={() => void mark(picked.place!, "ignored")} data-testid="review-ignore">
                  {t("sheetReview.ignore")}
                </Button>
              </>
            ) : null
          ) : null}
        </div>
        {error ? <FieldError data-testid="review-error">{error}</FieldError> : null}
        {canChange && picked.bars ? <BarEditor key={`${picked.place}.${picked.bars[0]}`} root={root} bars={picked.bars} part={partOf} uneven={!!place && ["bar-length", "bar-gap"].includes(place.kind)} verse={place?.verse ? String(place.verse) : undefined} count={count} onEdit={onEdit} /> : null}
        {edits.length || undone.length ? (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button type="button" size="icon" variant="outline" disabled={!edits.length || busy} onClick={() => step(edits, undone, setEdits, setUndone)} aria-label={t("sheetReview.undo")} title={t("sheetReview.undo")} data-testid="review-undo">
              <Undo2 />
            </Button>
            <Button type="button" size="icon" variant="outline" disabled={!undone.length || busy} onClick={() => step(undone, edits, setUndone, setEdits)} aria-label={t("sheetReview.redo")} title={t("sheetReview.redo")}>
              <Redo2 />
            </Button>
            <span className="flex-1 text-sm text-muted-foreground" role="status">
              {edits.length ? t("sheetReview.unsaved", { count: edits.length }) : null}
            </span>
            <Button type="button" size="sm" className="pointer-coarse:h-11" disabled={!edits.length || busy} onClick={() => void save()} data-testid="review-save">
              {busy ? <Spinner /> : null}
              {corrected && left > 1 ? t("sheetReview.saveNext") : t("sheetReview.save")}
            </Button>
          </div>
        ) : null}
        {canChange && saved.undo > 0 && !edits.length ? (
          <div className="self-start" data-testid="review-undo-saved">
            <ConfirmButton label={t("sheetReview.undoSaved")} confirmLabel={t("sheetReview.undoSavedConfirm")} busyLabel={<Spinner />} cancelLabel={t("common.cancel")} busy={busy} onConfirm={undoSaved} />
          </div>
        ) : null}
        {information ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={informed} onChange={(event) => { setInformed(event.target.checked); if (!event.target.checked && place && !place.check) goTo(null); }} />
            {t("sheetReview.information", { count: information })}
          </label>
        ) : null}
      </div>

      <Dialog open={blocker.status === "blocked"} onOpenChange={(open) => !open && blocker.reset?.()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("songEditor.leaveTitle")}</DialogTitle>
            <DialogDescription>{t("sheetReview.unsaved", { count: edits.length })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => blocker.reset?.()}>
              {t("songEditor.keepEditing")}
            </Button>
            <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>
              {t("songEditor.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The songbook's next song with places to check, after this one in its list. */
function useNextSong(songbookId: string | undefined, songVersionId: string) {
  const [sheets, setSheets] = useState<SongbookSheets | null>(null);
  useEffect(() => {
    if (!songbookId) return;
    let current = true;
    apiClient.getSongbookSheets(songbookId).then(
      (found) => current && setSheets(found),
      // Offline: no next song.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [songbookId]);
  const songs = sheets?.songs ?? [];
  const here = songs.findIndex((one) => one.songVersionId === songVersionId);
  return [...songs.slice(here + 1), ...songs.slice(0, Math.max(0, here))].find((one) => one.songVersionId !== songVersionId);
}
