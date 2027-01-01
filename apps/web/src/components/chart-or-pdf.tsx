import type { AppModeValue, Attachment, ChartPreferences, EffectiveDisplaySettings, LiveViewValue } from "@oneverse/core";
import { AArrowDown, AArrowUp, AudioLines, BookOpen, ListMusic, ChevronDown, Drum, Expand, FileText, LayoutGrid, MicVocal, MoveVertical, Music, Shrink, SunMoon, type LucideIcon } from "lucide-react";
import { createContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Button } from "@oneverse/ui/components/button";
import { apiClient } from "#/lib/api-client";
import { changeDisplaySettings, stepChartSizes } from "#/lib/display-settings";
import { FULL_SCREEN_BUTTON, SheetMusicView, type SheetMusicProps } from "#/components/sheet-music-view";
import { switchSheetPaper, useSheetMusicOpen, useSheetOnScreen } from "#/lib/sheet-view";
import { useBarsOpen } from "#/lib/bars-open";
import { setPdfFullScreen, setPdfReading, usePdfFullScreen, usePdfFullScreenWhile, usePdfReading } from "#/lib/pdf-full-screen";
import { loadPdfjs, pdfjsWasmUrl } from "#/lib/pdfjs";
import { scrollerOf } from "#/lib/pinch-zoom";
import { fileLoader, songFiles } from "#/lib/song-files";
import { cn } from "@oneverse/ui/lib/utils";
import { Spinner } from "@oneverse/ui/components/spinner";

/** A song's PDFs: its sheet music, its original chart. */
function pdfsOf(attachments: Attachment[]): Attachment[] {
  return attachments.filter((file) => file.type === "PDF" || file.mimeType === "application/pdf");
}

type ViewChoice = Pick<ChartPreferences, "view" | "pdfId">;

/**
 * Where a player's choice of view for a song is kept (issue #155): with
 * their chart preferences, on the server - for a song of a set, as the set
 * plays it; else the song as written. A field left out keeps its value.
 */
export interface ViewStore {
  /** Known already (a set's song view carries it); else loaded. */
  initial?: ViewChoice | null;
  load?: () => Promise<ViewChoice | null>;
  save: (choice: ViewChoice) => Promise<unknown>;
}

export function setSongViewStore(setId: string, itemId: string, initial: ChartPreferences | null | undefined): ViewStore {
  return { initial: initial ?? null, save: (choice) => apiClient.setSetlistChartPreferences(setId, itemId, choice) };
}

export function songViewStore(songVersionId: string): ViewStore {
  return {
    load: () => apiClient.getChartPreferences(songVersionId),
    save: (choice) => apiClient.saveChartPreferences(songVersionId, null, choice),
  };
}

/** How a player reads a song, chosen for it or else their default: its chart, its chord grid (issue #238), its words (issue #416), its sheet music (issue #1043), or one of its PDFs - the chart when it has none. */
export interface ReadingView {
  pdfs: Attachment[];
  /** The PDF shown; null: the chart or the grid. */
  shown: Attachment | null;
  /** The chord grid shown, rather than the chart (never with a PDF). */
  grid: boolean;
  /** The Grid view is open to this player (Admin > Features, `gridView`): else it isn't offered, and a song kept in it shows its chart. */
  gridOpen: boolean;
  /** The words laid out for singers (issue #416), rather than the chart (never with a PDF). */
  words: boolean;
  /** What a drummer needs (issue #107): the sections, the beat and the words, big (never with a PDF). */
  drums: boolean;
  /** Its MusicXML files (issue #1043), where the Sheet music view is open to this player: none otherwise. */
  sheets: Attachment[];
  /** Read as sheet music, rather than the chart (never with a PDF, nor without a file). */
  sheet: boolean;
  /** All the song's files. */
  files: Attachment[];
  choose: (view: LiveViewValue, pdfId?: string) => void;
  /** Where to read a PDF from: its signed address online (streamed by ranges), its bytes offline. */
  source: (file: Attachment) => Promise<PdfSource>;
  /** A file's bytes, from the API or the device. */
  bytes: (file: Attachment) => Promise<Uint8Array>;
}

/**
 * The view a player reads a song in (issue #155), in Practice and in Live
 * alike: as chosen for the song, else their default (account settings).
 * `attachments` when the page has them; else they're listed here (the API's,
 * or the device's copy offline).
 */
export function useReadingView(songVersionId: string, attachments: Attachment[] | undefined, defaultView: LiveViewValue, store: ViewStore): ReadingView {
  const [listed, setListed] = useState<{ attachments: Attachment[]; offline: boolean } | null>(null);
  useEffect(() => {
    // A song hidden from this player (a set's): nothing to list.
    if (attachments || !songVersionId) return;
    let cancelled = false;
    songFiles(songVersionId)
      .then((files) => {
        if (!cancelled) setListed(files);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [songVersionId, attachments]);
  const files = attachments ?? listed?.attachments ?? [];
  const pdfs = pdfsOf(files);
  const sheetOpen = useSheetMusicOpen();
  const sheets = sheetOpen ? files.filter((file) => file.type === "MUSICXML") : [];
  const offline = !attachments && !!listed?.offline;

  const gridOpen = useBarsOpen();
  const [choice, setChoice] = useState<ViewChoice | null>(store.initial ?? null);
  // Chosen here before the saved choice arrived: that one's older.
  const chosen = useRef(false);
  const initialKey = JSON.stringify([store.initial?.view, store.initial?.pdfId]);
  useEffect(() => {
    setChoice(store.initial ?? null);
    chosen.current = false;
    if (!store.load || !songVersionId) return;
    let cancelled = false;
    store
      .load()
      .then((saved) => {
        if (!cancelled && saved && !chosen.current) setChoice({ view: saved.view, pdfId: saved.pdfId });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Another song, or its saved choice changed (the page reloaded it).
  }, [songVersionId, initialKey]);

  const wanted = choice?.view ?? defaultView;
  // Not open to them (yet): the chart, their choice kept for when it is.
  const view = (wanted === "GRID" && !gridOpen) || (wanted === "SHEET" && sheets.length === 0) ? "CHART" : wanted;
  const shown = view === "PDF" ? (pdfs.find((file) => file.id === choice?.pdfId) ?? pdfs[0] ?? null) : null;
  const bytes = async (file: Attachment) => new Uint8Array(await (await fileLoader(songVersionId, offline)(file)).arrayBuffer());
  return {
    pdfs,
    shown,
    grid: view === "GRID",
    gridOpen,
    words: view === "WORDS",
    drums: view === "DRUMS",
    sheets,
    sheet: view === "SHEET",
    files,
    choose: (next, pdfId) => {
      chosen.current = true;
      const change: ViewChoice = next === "PDF" ? { view: next, ...(pdfId ? { pdfId } : {}) } : { view: next };
      setChoice((before) => ({ ...before, ...change }));
      // Offline, it holds for this page.
      store.save(change).catch(() => {});
    },
    source: async (file) => {
      if (!offline) {
        try {
          return { url: (await apiClient.getAttachmentLink(songVersionId, file.id)).url };
        } catch {
          // No link: the whole file, downloaded, below.
        }
      }
      return { data: await bytes(file) };
    },
    bytes,
  };
}

/**
 * How the view switch looks: `tabs` named (on a phone only the one shown),
 * `icons` alone, or `picker` - one button showing the view, the others in
 * its menu (Live's header on a narrow screen, #359), with `extra` items
 * at the end of that menu.
 */
export type ViewSwitchLook = "tabs" | "icons" | "picker";

/** The Chart / Grid / Words / Drums / Sheet music / PDF switch - the last two when the song has one - and which PDF when there are several. */
export function ViewSwitch({
  reading,
  look = "tabs",
  tracks,
  extra,
}: {
  reading: ReadingView;
  look?: ViewSwitchLook;
  /** The Tracks view (issue #374), where the page offers it: shown or not, and how to show it. */
  tracks?: { shown: boolean; show: () => void };
  /** In the picker's menu, after the views (Live's Search on a phone). */
  extra?: ReactNode;
}) {
  const { t } = useTranslation();
  const { pdfs, shown, grid, gridOpen, words, drums, sheets, sheet, choose } = reading;
  const onTracks = !!tracks?.shown;
  const views: { key: string; label: string; icon: LucideIcon; on: boolean; pick: () => void }[] = [
    { key: "chart", label: t("chartView.chart"), icon: Music, on: !shown && !grid && !words && !drums && !sheet && !onTracks, pick: () => choose("CHART") },
    ...(gridOpen ? [{ key: "grid", label: t("chartView.grid"), icon: LayoutGrid, on: grid && !onTracks, pick: () => choose("GRID") }] : []),
    { key: "words", label: t("chartView.words"), icon: MicVocal, on: words && !onTracks, pick: () => choose("WORDS") },
    { key: "drums", label: t("chartView.drums"), icon: Drum, on: drums && !onTracks, pick: () => choose("DRUMS") },
    ...(sheets.length > 0 ? [{ key: "sheet", label: t("chartView.sheet"), icon: ListMusic, on: sheet && !onTracks, pick: () => choose("SHEET") }] : []),
    ...(pdfs.length > 0 ? [{ key: "pdf", label: t("chartView.pdf"), icon: FileText, on: !!shown && !onTracks, pick: () => choose("PDF", shown?.id ?? pdfs[0]!.id) }] : []),
    ...(tracks ? [{ key: "tracks", label: t("chartView.tracks"), icon: AudioLines, on: onTracks, pick: tracks.show }] : []),
  ];

  if (look === "picker") {
    const current = views.find((view) => view.on) ?? views[0]!;
    const Icon = current.icon;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t("chartView.picker", { view: current.label })}
              className="flex h-10 shrink-0 items-center gap-1 rounded-lg border px-2 text-muted-foreground hover:text-foreground data-popup-open:border-primary data-popup-open:text-foreground [&_svg]:size-4"
              data-testid="chart-view"
              data-view={current.key}
            />
          }
        >
          <Icon className="size-5!" />
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuRadioGroup value={current.key}>
            {views.map(({ key, label, icon: ViewIcon, pick }) => (
              <DropdownMenuRadioItem key={key} value={key} onClick={pick} className="py-2.5 text-base [&_svg]:size-4.5" data-testid={`chart-view-${key}`}>
                <ViewIcon />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {extra ? (
            <>
              <DropdownMenuSeparator />
              {extra}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="chart-view">
      <div className="inline-flex rounded-md border p-0.5" role="group" aria-label={t("chartView.label")}>
        {views.map(({ key, label, icon: ViewIcon, on, pick }) => (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={pick}
            className={cn("flex items-center gap-1.5 rounded-sm py-1 text-sm whitespace-nowrap [&_svg]:size-4", look === "icons" ? "px-2" : "px-2.5", on ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground")}
            title={look === "icons" || !on ? label : undefined}
            data-testid={`chart-view-${key}`}
          >
            <ViewIcon />
            {/* On a phone only the view shown is named, the others are their icons (and their titles). */}
            <span className={look === "icons" ? "sr-only" : on ? undefined : "max-sm:sr-only"}>{label}</span>
          </button>
        ))}
      </div>
      {shown && !onTracks && pdfs.length > 1 && look === "tabs" ? (
        <NativeSelect compact value={shown.id} onChange={(event) => choose("PDF", event.target.value)} aria-label={t("chartView.which")}>
          {pdfs.map((file) => (
            <option key={file.id} value={file.id}>
              {file.filename}
            </option>
          ))}
        </NativeSelect>
      ) : null}
    </div>
  );
}

/** Room at the right of the view switch, for what the view shows there (the Tracks view's bar, issue #390). */
export const ViewSwitchAside = createContext<HTMLElement | null>(null);

/**
 * A song's chart - or, when the player reads it as its chord grid or a
 * PDF, that instead (issues #152, #155, #238): the switch above it, the
 * choice kept with their chart preferences, so Live shows the same.
 */
export function ChartOrPdf({
  songVersionId,
  attachments,
  defaultView,
  store,
  grid,
  words,
  drums,
  sheet,
  structure,
  tracks,
  overlay,
  display,
  children,
}: {
  songVersionId: string;
  attachments?: Attachment[];
  defaultView: LiveViewValue;
  store: ViewStore;
  /** The song's chord grid; without one (no chart), the chart's place shows. */
  grid?: ReactNode;
  /** Its words laid out for singers (issue #416); without them (no chart), the chart's place shows. */
  words?: ReactNode;
  /** What a drummer needs (issue #107): its own sections and beat, so no sections bar over it. */
  drums?: ReactNode;
  /** Its sheet music (issue #1043): the key it's played in, or without one the semitones it's moved by, and what the metronome is started as. */
  sheet: Pick<SheetMusicProps, "playedKey" | "steps" | "songId" | "tempo" | "chart" | "player" | "title" | "print">;
  /** The sections bar (issue #416), over the chart, the grid and the words. */
  structure?: ReactNode;
  /** Its parts as lanes (issue #374), where the song has stems. */
  tracks?: ReactNode;
  /** Shown with the chart, the grid or the PDF, not with the tracks: Practice's autoscroll (issue #414). */
  overlay?: ReactNode;
  /** The mode's display settings: A− and A+ change its sizes, in reach as in Live (issue #967). */
  display?: { mode: AppModeValue; settings: EffectiveDisplaySettings };
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const reading = useReadingView(songVersionId, attachments, defaultView, store);
  const { shown } = reading;
  const [onTracks, setOnTracks] = useTracksChoice(songVersionId);
  const [aside, setAside] = useState<HTMLElement | null>(null);
  const onPdf = !!shown && !(tracks && onTracks);
  usePdfFullScreenWhile(onPdf || (reading.sheet && !(tracks && onTracks)));
  const switching: ReadingView = {
    ...reading,
    choose: (view, pdfId) => {
      setOnTracks(false);
      reading.choose(view, pdfId);
    },
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <ViewSwitch reading={switching} tracks={tracks ? { shown: onTracks, show: () => setOnTracks(true) } : undefined} />
        <span ref={setAside} className="ml-auto flex items-center" />
        {/* The drums fill the page, a PDF is zoomed by the browser, the tracks have their own zoom. */}
        {display && !shown && !(reading.drums && drums) && !(tracks && onTracks) ? <ChartSizes {...display} words={reading.words && !!words} /> : null}
        {/* Sheet music has its own, with its other buttons: no room here on a phone. */}
        {onPdf ? (
          <Button type="button" variant="ghost" size="icon" className="pointer-coarse:size-11 [&_svg]:size-5" onClick={() => setPdfFullScreen(true)} aria-label={t("live.fullScreen")} title={t("live.fullScreen")} data-testid="pdf-full-screen">
            <Expand />
          </Button>
        ) : null}
      </div>
      {/* On a phone, out to the screen's edges (the page's gutter, --gutter). */}
      {tracks && onTracks ? null : overlay}
      <LeavePdfFullScreen />
      {tracks && onTracks ? (
        <ViewSwitchAside.Provider value={aside}>{tracks}</ViewSwitchAside.Provider>
      ) : shown ? (
        <PdfPages key={shown.id} source={() => reading.source(shown)} name={shown.filename} className="max-sm:-mx-(--gutter)" />
      ) : reading.sheet ? (
        <SheetMusicView key={songVersionId} songVersionId={songVersionId} files={reading.sheets} open={reading.bytes} recordings={reading.files} size={display?.settings.textSize ?? 1} notation={display?.settings.chordNotation} {...sheet} />
      ) : reading.grid && grid ? (
        <>
          {structure}
          {grid}
        </>
      ) : reading.drums && drums ? (
        drums
      ) : reading.words && words ? (
        <>
          {structure}
          {words}
        </>
      ) : (
        <>
          {structure}
          {children}
        </>
      )}
      {/* Room for the last line to come up above autoscroll's control, which floats at the bottom (issue #972). */}
      {overlay && !(tracks && onTracks) ? <div aria-hidden className="h-9" /> : null}
    </div>
  );
}

/** On a PDF or sheet music full screen (lib/pdf-full-screen.ts), always there in the corner: a PDF's scrolling or turning pages, or the sheet's light or dark, and the way back. */
export function LeavePdfFullScreen() {
  const { t } = useTranslation();
  const pages = usePdfReading() === "pages";
  const sheet = useSheetOnScreen();
  if (!usePdfFullScreen()) return null;
  const look = FULL_SCREEN_BUTTON;
  const other = t(pages ? "chartView.scroll" : "chartView.turnPages");
  return createPortal(
    <div className="fixed top-[calc(0.5rem+env(safe-area-inset-top))] right-[calc(0.5rem+env(safe-area-inset-right))] z-50 flex gap-2">
    {sheet ? (
      <button type="button" onClick={switchSheetPaper} aria-label={t("sheetMusic.paper")} title={t("sheetMusic.paper")} className={look} data-testid="sheet-full-screen-paper">
        <SunMoon />
      </button>
    ) : (
      <button type="button" onClick={() => setPdfReading(pages ? "scroll" : "pages")} aria-label={other} title={other} className={look} data-testid="pdf-reading">
        {pages ? <MoveVertical /> : <BookOpen />}
      </button>
    )}
    <button
      type="button"
      onClick={() => setPdfFullScreen(false)}
      aria-label={t("chartView.leaveFullScreen")}
      title={t("chartView.leaveFullScreen")}
      className={look}
      data-testid="pdf-leave-full-screen"
    >
      <Shrink />
    </button>
    </div>,
    document.body,
  );
}

/** The chart smaller or bigger, a step at a time: its text and chords, or the Words view's own size. */
function ChartSizes({ mode, settings, words }: { mode: AppModeValue; settings: EffectiveDisplaySettings; words: boolean }) {
  const { t } = useTranslation();
  const smaller = stepChartSizes(settings, words, -1);
  const bigger = stepChartSizes(settings, words, 1);
  return (
    <div className="flex shrink-0 items-center" data-testid="chart-sizes">
      <Button type="button" variant="ghost" size="icon" className="pointer-coarse:size-11 [&_svg]:size-5" disabled={!smaller} onClick={() => smaller && changeDisplaySettings(mode, smaller.change)} aria-label={t("live.smaller")} title={t("live.smaller")} data-testid="chart-smaller">
        <AArrowDown />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="pointer-coarse:size-11 [&_svg]:size-5" disabled={!bigger} onClick={() => bigger && changeDisplaySettings(mode, bigger.change)} aria-label={t("live.bigger")} title={t("live.bigger")} data-testid="chart-bigger">
        <AArrowUp />
      </Button>
    </div>
  );
}

const TRACKS_KEY = "songverse.tracksView.";

/**
 * Whether a song is read as its tracks (issue #374): kept on this device, by
 * song - not with the chart preferences, as Live doesn't show it.
 */
function useTracksChoice(songVersionId: string): [boolean, (on: boolean) => void] {
  const read = () => {
    try {
      return localStorage.getItem(TRACKS_KEY + songVersionId) === "1";
    } catch {
      return false;
    }
  };
  const [on, setOn] = useState(false);
  useEffect(() => setOn(read()), [songVersionId]);
  return [
    on,
    (next) => {
      setOn(next);
      try {
        if (next) localStorage.setItem(TRACKS_KEY + songVersionId, "1");
        else localStorage.removeItem(TRACKS_KEY + songVersionId);
      } catch {
        // Not kept: for this page only.
      }
    },
  ];
}

/** Where pdf.js reads a PDF from: a signed address it fetches by byte ranges (streamed), or bytes already here (offline). */
export type PdfSource = { url: string } | { data: Uint8Array };

type PdfDocument = Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfjs>>["getDocument"]>["promise"]>;

/**
 * A PDF's pages, drawn with pdf.js as wide as there's room (sharp on a
 * high-density screen), streamed (issue #156): pdf.js reads the file by
 * byte ranges, so the first page shows before the rest has arrived (the
 * rest follows in the background). Every page gets its place at once, the
 * first page's size, and is drawn as it comes near the screen.
 */
export function PdfPages({ source, name, className, over, onReady }: { source: () => Promise<PdfSource>; name: string; className?: string; /** What's drawn over a page (from 1), as large as it is. */ over?: (page: number) => ReactNode; /** Its pages have their places, the first one drawn. */ onReady?: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [width, setWidth] = useState(0);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [covered, setCovered] = useState<HTMLElement[]>([]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Opened once: by its address when there's one (ranges, the first page first), else from its bytes.
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    (async () => {
      try {
        const [pdfjs, from] = await Promise.all([loadPdfjs(), source()]);
        const task = pdfjs.getDocument({ ...("url" in from ? { url: from.url, rangeChunkSize: 128 * 1024 } : { data: from.data }), wasmUrl: pdfjsWasmUrl(pdfjs) });
        destroy = () => void task.destroy();
        const opened = await task.promise;
        if (!cancelled) setPdf(opened);
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
    // `source` is the same file for this component (keyed by it).
  }, []);

  // Laid out again when the room changes: a place per page, each drawn once it's near.
  useEffect(() => {
    const el = box.current;
    if (!el || !pdf || width === 0) return;
    let cancelled = false;
    let observer: IntersectionObserver | null = null;
    const ratio = window.devicePixelRatio || 1;
    const drawn = new Set<number>();
    const draw = async (canvas: HTMLCanvasElement, number: number) => {
      if (drawn.has(number)) return;
      drawn.add(number);
      const page = await pdf.getPage(number);
      if (cancelled) return;
      const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
      if (!cancelled) canvas.dataset.state = "drawn";
    };
    (async () => {
      try {
        const first = await pdf.getPage(1);
        if (cancelled) return;
        const size = first.getViewport({ scale: (width / first.getViewport({ scale: 1 }).width) * ratio });
        const canvases = Array.from({ length: pdf.numPages }, (_, index) => {
          const canvas = document.createElement("canvas");
          // Its place, the first page's size, until it's drawn at its own.
          canvas.width = Math.floor(size.width);
          canvas.height = Math.floor(size.height);
          // On a phone, edge to edge: every pixel of its width for the page.
          canvas.className = "w-full bg-white sm:rounded-md sm:border sm:shadow-sm";
          canvas.setAttribute("aria-label", t("chartView.page", { page: index + 1, pages: pdf.numPages }));
          canvas.setAttribute("role", "img");
          canvas.dataset.testid = "pdf-page";
          canvas.dataset.page = String(index + 1);
          return canvas;
        });
        if (over) {
          const pages = canvases.map((canvas) => {
            const page = document.createElement("div");
            page.className = "relative";
            page.append(canvas);
            return page;
          });
          el.replaceChildren(...pages);
          setCovered(pages);
        } else el.replaceChildren(...canvases);
        await draw(canvases[0]!, 1);
        if (cancelled) return;
        setState("ready");
        onReady?.();
        // The rest as they come within a screen's height of being seen.
        // In Live it's the view that scrolls: the margin counts only from the box that does.
        const scroller = scrollerOf(el);
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const canvas = entry.target as HTMLCanvasElement;
              void draw(canvas, Number(canvas.dataset.page)).catch(() => {});
            }
          },
          { root: scroller === document.scrollingElement ? null : scroller, rootMargin: "100% 0px" },
        );
        for (const canvas of canvases.slice(1)) observer.observe(canvas);
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [pdf, width]);

  return (
    <div className={cn("flex flex-col gap-2", className)} data-testid="pdf-view" data-state={state} data-full-screen-keep>
      {state === "loading" ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Spinner />
            {t("chartView.loading", { name })}
          </CardContent>
        </Card>
      ) : null}
      {state === "failed" ? <p className="text-sm text-destructive">{t("chartView.failed", { name })}</p> : null}
      <div ref={box} className="flex flex-col gap-1 sm:gap-3" />
      {covered.map((page, index) => createPortal(over?.(index + 1), page, String(index)))}
    </div>
  );
}
