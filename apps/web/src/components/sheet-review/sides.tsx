import { writeXml, type SheetReport, type XmlElement } from "@oneverse/core";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { PdfPages, type PdfSource } from "#/components/chart-or-pdf";
import { openSheetDrawing, type DrawnBar, type SheetDrawing } from "#/lib/sheet-drawing";
import { barsOf } from "./places";

/** What's picked, the same on both sides. */
export interface Picked {
  place: number | null;
  bars: [number, number] | null;
}

interface SideProps {
  report: SheetReport;
  picked: Picked;
  onPick: (bar: number) => void;
  /** On a phone, one side at a time. */
  shown: boolean;
}

/** A bar's or a place's look over the music: what's picked, what's still to look at. */
const look = (picked: boolean, waiting: boolean) => cn("absolute rounded-sm", picked ? "bg-primary/15 ring-2 ring-primary" : waiting ? "bg-warning/20 ring-1 ring-warning" : "hover:bg-primary/10");

const within = (bar: number, bars: [number, number] | null | undefined) => !!bars && bar >= bars[0] && bar <= bars[1];
/** The bars with a place nobody has looked at. */
const waitingBars = (report: SheetReport) => {
  const places = report.places.filter((place) => place.check && !place.mark).map(barsOf);
  return (bar: number) => places.some((bars) => within(bar, bars));
};

/** Brings what's picked into the side's view, the page itself staying where it is. */
function showPicked(box: HTMLElement | null, behavior: ScrollBehavior) {
  const target = box?.querySelector<HTMLElement>("[data-picked]");
  if (!box || !target) return;
  const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top;
  if (top < 20 || top + target.offsetHeight > box.clientHeight - 20) box.scrollTo({ top: box.scrollTop + top - box.clientHeight / 3, behavior });
}

/** When something else is picked, and whenever the music it's on is drawn or this side comes up. */
function useInView(side: RefObject<HTMLElement | null>, picked: Picked, drawn: unknown, shown: boolean) {
  const key = JSON.stringify(picked);
  useEffect(() => showPicked(side.current, "smooth"), [side, key]);
  useEffect(() => showPicked(side.current, "instant"), [side, drawn, shown]);
}

/** The PDF's pages, each bar where the converter found it. */
export function PdfSide({ source, name, report, picked, onPick, shown }: SideProps & { source: () => Promise<PdfSource>; name: string }) {
  const { t } = useTranslation();
  const side = useRef<HTMLDivElement>(null);
  const waiting = waitingBars(report);
  const place = picked.place === null ? undefined : report.places[picked.place];
  const [drawn, setDrawn] = useState(false);
  useInView(side, picked, drawn, shown);
  const percent = ([left, top, width, height]: [number, number, number, number]) => ({ left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` });
  return (
    <div ref={side} className="h-full overflow-auto rounded-md border bg-muted/40 p-1" data-testid="review-pdf">
      <PdfPages
        source={source}
        name={name}
        onReady={() => setDrawn(true)}
        over={(page) => (
          <>
            {report.bars.map((bar) =>
              bar.page === page && bar.box ? (
                <button key={bar.bar} type="button" tabIndex={-1} aria-label={t("sheetReview.bar", { bar: bar.bar + 1 })} onClick={() => onPick(bar.bar)} className={look(within(bar.bar, picked.bars), waiting(bar.bar))} style={percent(bar.box)} data-picked={within(bar.bar, picked.bars) ? "" : undefined} data-testid="review-pdf-bar" />
              ) : null,
            )}
            {/* What exactly is meant, inside the bar or the line. */}
            {place?.page === page && place.box ? <div className="pointer-events-none absolute rounded-sm border-2 border-dashed border-warning" style={percent(place.box)} data-picked={picked.bars ? undefined : ""} data-testid="review-pdf-place" /> : null}
          </>
        )}
      />
    </div>
  );
}

/** The sheet as the file has it, every voice and verse, drawn again after each correction. */
export function SheetSide({ root, report, picked, onPick, shown, name }: SideProps & { root: XmlElement; name: string }) {
  const { t } = useTranslation();
  const side = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<SheetDrawing | null>(null);
  const [bars, setBars] = useState<DrawnBar[]>([]);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const written = useMemo(() => writeXml(root), [root]);
  const waiting = waitingBars(report);

  useEffect(() => {
    let cancelled = false;
    // Drawn beside the one shown, which stays until this one is ready.
    const page = document.createElement("div");
    openSheetDrawing(page, written).then(
      (opened) => {
        if (cancelled || !host.current) return;
        // As tall as before until it's drawn: the side doesn't jump back to its top.
        host.current.style.minHeight = `${host.current.offsetHeight}px`;
        host.current.replaceChildren(page);
        setFailed(false);
        setDrawing(opened);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [written]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!drawing || width === 0) return;
    try {
      setBars(drawing.draw(0.68));
      host.current!.style.minHeight = "";
    } catch {
      setFailed(true);
    }
  }, [drawing, width]);
  useInView(side, picked, bars, shown);

  return (
    <div ref={side} className="h-full overflow-auto rounded-md border bg-white p-1 dark:bg-black" data-testid="review-sheet" data-state={bars.length ? "drawn" : "drawing"}>
      {failed ? <p className="p-3 text-sm text-destructive">{t("sheetMusic.undrawn", { name })}</p> : bars.length === 0 ? <Spinner className="m-3" /> : null}
      <div className={cn("relative", failed && "hidden")}>
        <div ref={host} className="dark:invert" role="img" aria-label={t("sheetMusic.label", { name })} />
        {bars.map(({ left, top, width: wide, height }, bar) =>
          wide ? <button key={bar} type="button" tabIndex={-1} aria-label={t("sheetReview.bar", { bar: bar + 1 })} onClick={() => onPick(bar)} className={look(within(bar, picked.bars), waiting(bar))} style={{ left, top: top - 14, width: wide, height: height + 28 }} data-picked={within(bar, picked.bars) ? "" : undefined} data-testid="review-sheet-bar" /> : null,
        )}
      </div>
    </div>
  );
}
