import {
  songCredit,
  CHORD_NOTATIONS,
  defaultSetExportSources,
  isCodeNotLoaded,
  setExportInstruments,
  setExportFileId,
  type Attachment,
  type ChartPreferences,
  type ChordNotationValue,
  type RenderedPass,
  type SetExportContent,
  type SetExportSource,
  setRows,
  type SetlistDetail,
} from "@oneverse/core";
import { passLabel } from "@oneverse/screen/components/song-chart";
import { ChevronDown, FileArchive, FileDown, Loader2, Printer } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "@oneverse/ui/components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@oneverse/ui/components/collapsible";
import { Dialog, DialogContent, DialogTitle } from "@oneverse/ui/components/dialog";
import { Drawer, DrawerContent, DrawerTitle } from "@oneverse/ui/components/drawer";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { deviceChoice, deviceFlag } from "@oneverse/ui/lib/device-store";
import { useMediaQuery } from "@oneverse/ui/hooks/use-media-query";
import { cn } from "@oneverse/ui/lib/utils";
import { renderPlayerChart } from "#/components/player-chart";
import { downloadBlob } from "@oneverse/ui/lib/download";
import { collectSetExport, type ExportItem } from "#/lib/set-export/collect";
import { setOwnerLabel, setItemTitle, setlistTitle } from "#/lib/setlists";
import { groupText } from "@oneverse/ui/lib/texts";

// The choices kept on the device, so the next export starts the same way (issue #34).
const contentStore = deviceChoice<SetExportContent>("songverse.setExport.content", "chart", ["chart", "words", "files"]);
const paperStore = deviceChoice<"auto" | "a4" | "letter">("songverse.setExport.paper", "auto", ["auto", "a4", "letter"]);
const runningOrderStore = deviceFlag("songverse.setExport.runningOrder", true);
const newPageStore = deviceFlag("songverse.setExport.newPage", true);
// The chord names the PDF writes (issue #34): the player's own until changed here.
const notationStore = deviceChoice<"own" | ChordNotationValue>("songverse.setExport.notation", "own", ["own", ...CHORD_NOTATIONS]);

/** Letter where it's the usual paper (the Americas' Letter countries), A4 elsewhere. */
function localPaper(): "a4" | "letter" {
  const region = (globalThis.navigator?.language ?? "").split("-")[1]?.toUpperCase();
  return region && ["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "PR"].includes(region) ? "letter" : "a4";
}

/** Why an export failed; its code not loaded is said in words, not the browser's (issue #805). */
function exportError(error: unknown, t: TFunction): string {
  if (isCodeNotLoaded(error)) return t("common.codeNotLoaded");
  return error instanceof Error ? error.message : String(error);
}

type Format = "pdf" | "chordpro";

/** Every chord, as written: a printed set is read by others, so the viewer's hidden or simpler chords aren't applied. */
const ALL_CHORDS: ChartPreferences = { $schema: "chart-preferences/v1", hiddenChordIds: [], simplifyChords: false, hideBassNotes: false };

/**
 * The set page's Export (issue #34): a PDF of the set - its running order,
 * then each item as it was picked - to print or to send to people who
 * aren't on Songverse, or its songs as ChordPro files in a .zip. One column
 * of folded sections, each saying what it's set to; a sheet from the bottom
 * on a phone.
 */
export function SetExportButton({ set }: { set: SetlistDetail }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 640px)");
  const trigger = (
    <Button variant="outline" onClick={() => setOpen(true)} data-testid="set-export">
      <FileDown />
      {t("setExport.open")}
    </Button>
  );
  const body = open ? <ExportBody set={set} /> : null;
  if (wide) {
    return (
      <>
        {trigger}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" data-testid="set-export-dialog">
            <DialogTitle>{t("setExport.title")}</DialogTitle>
            {body}
          </DialogContent>
        </Dialog>
      </>
    );
  }
  return (
    <>
      {trigger}
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent data-testid="set-export-dialog" aria-label={t("setExport.title")}>
          <div className="overflow-y-auto px-4 pt-1 pb-6">
            <DrawerTitle className="mb-3 text-base font-semibold">{t("setExport.title")}</DrawerTitle>
            {body}
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function ExportBody({ set }: { set: SetlistDetail }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ExportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<Format>("pdf");

  useEffect(() => {
    let cancelled = false;
    collectSetExport(set)
      .then((collected) => !cancelled && setItems(collected))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [set]);

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label={t("setExport.format")} className="flex gap-0.5 rounded-lg bg-muted p-0.5">
        {(["pdf", "chordpro"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={format === value}
            onClick={() => setFormat(value)}
            className={cn("h-8 flex-1 rounded-md text-sm", format === value ? "bg-background font-semibold shadow-sm" : "text-muted-foreground")}
            data-testid={`set-export-format-${value}`}
          >
            {t(`setExport.${value}`)}
          </button>
        ))}
      </div>
      {error ? <FieldError>{t("setExport.failed", { error })}</FieldError> : null}
      {!items && !error ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="set-export-preparing">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t("setExport.preparing")}
        </p>
      ) : null}
      {items ? format === "pdf" ? <PdfExport set={set} items={items} /> : <ChordProExport set={set} items={items} /> : null}
    </div>
  );
}

/** A folded section: its name and what it's set to, opened to change it. */
function Section({ title, summary, children, testId, defaultOpen = false }: { title: string; summary: string; children: ReactNode; testId: string; defaultOpen?: boolean }) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="border-t" data-testid={testId}>
      <CollapsibleTrigger className="group flex min-h-12 w-full items-center gap-3 py-2.5 text-left" data-testid={`${testId}-toggle`}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block truncate text-sm text-muted-foreground" data-testid={`${testId}-summary`}>
            {summary}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** What an item can print: its chart and words (a song it can read), a text or passage itself, and its printable files. */
function sourcesOf(entry: ExportItem): SetExportSource[] {
  const kind = entry.item.kind ?? "SONG";
  if (kind === "TEXT") return ["text"];
  if (kind === "PASSAGE") return ["passage"];
  if (kind !== "SONG" || !entry.view) return [];
  return ["chart", "words", ...entry.files.map((file) => `file:${file.id}` as const)];
}

function sourceLabel(source: SetExportSource, files: Attachment[], t: TFunction): string {
  const fileId = setExportFileId(source);
  if (fileId) {
    const file = files.find((one) => one.id === fileId);
    if (!file) return source;
    return [file.instrument?.trim() || null, file.filename].filter(Boolean).join(" · ");
  }
  return groupText(t, "setExport", `source${source[0]!.toUpperCase()}${source.slice(1)}`);
}

const sameSources = (a: SetExportSource[], b: SetExportSource[]) => a.length === b.length && a.every((source, index) => source === b[index]);

/** The key a song is played in. */
function keyOf(entry: ExportItem): string | null {
  const view = entry.view;
  if (!view) return null;
  return renderPlayerChart(view, ALL_CHORDS).key;
}

function PdfExport({ set, items }: { set: SetlistDetail; items: ExportItem[] }) {
  const { t, i18n } = useTranslation();
  const content = contentStore.use();
  const storedPaper = paperStore.use();
  const paper = storedPaper === "auto" ? localPaper() : storedPaper;
  const runningOrder = runningOrderStore.use();
  const newPage = newPageStore.use();
  const storedNotation = notationStore.use();
  const notation = storedNotation === "own" ? undefined : storedNotation;
  // Only one instrument's files (issue #34): a bass player's set. Empty: every file.
  const [instrument, setInstrument] = useState("");
  const instruments = useMemo(() => setExportInstruments(items.flatMap((entry) => entry.files)), [items]);
  const forInstrument = content === "files" && instruments.includes(instrument) ? instrument : null;
  // Items changed from the choice for everything, by item.
  const [own, setOwn] = useState<Record<string, SetExportSource[]>>({});
  const [busy, setBusy] = useState<"print" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const defaults = useMemo(
    () => new Map(items.map((entry) => [entry.item.id, defaultSetExportSources({ kind: entry.item.kind ?? "SONG", hasSong: !!entry.view, files: entry.files }, content, forInstrument)])),
    [items, content, forInstrument],
  );
  const chosen = (entry: ExportItem) => own[entry.item.id] ?? defaults.get(entry.item.id) ?? [];
  const changed = items.filter((entry) => own[entry.item.id] && !sameSources(own[entry.item.id]!, defaults.get(entry.item.id) ?? [])).length;

  function toggle(entry: ExportItem, source: SetExportSource, on: boolean) {
    const all = sourcesOf(entry);
    const current = new Set(chosen(entry));
    if (on) current.add(source);
    else current.delete(source);
    setOwn((before) => ({ ...before, [entry.item.id]: all.filter((one) => current.has(one)) }));
  }

  async function make(): Promise<Blob> {
    const { buildSetPdf } = await import("#/lib/set-export/pdf");
    const passName = (pass: RenderedPass) => passLabel(pass, t);
    const bytes = await buildSetPdf(
      items.map((entry, index) => {
        const chart = entry.view ? renderPlayerChart(entry.view, ALL_CHORDS, notation) : null;
        const song = entry.item.song;
        const kind = entry.item.kind ?? "SONG";
        return {
          number: index + 1,
          title: setItemTitle(entry.item, t),
          credits:
            kind === "TEXT" ? t("setExport.text") : kind === "PASSAGE" ? (entry.item.passage?.bible?.name ?? null) : song ? songCredit(song) : null,
          key: chart?.key ?? null,
          tempo: chart ? [chart.tempo ? Math.round(chart.tempo) : null, chart.timeSignature ? `${chart.timeSignature.numerator}/${chart.timeSignature.denominator}` : null].filter(Boolean).join(" · ") || null : null,
          sources: chosen(entry),
          chart,
          passName,
          text: entry.item.text ?? null,
          passage: entry.passage,
          files: entry.files,
          load: entry.load,
        };
      }),
      {
        setTitle: setlistTitle(set, t, i18n.language),
        setSubtitle: setOwnerLabel(set, t),
        number: t("setExport.number"),
        item: t("setExport.item"),
        key: t("setExport.key"),
        tempo: t("setExport.tempo"),
        page: t("setExport.page"),
        capo: (capo) => t("setExport.capo", { capo }),
        playedIn: (key) => t("setExport.playedIn", { key }),
        writtenIn: (key) => t("setExport.writtenIn", { key }),
        unreadable: (name) => t("setExport.unreadable", { name }),
        madeWith: t("setExport.madeWith"),
        pageOf: (page, pages) => t("setExport.pageOf", { page, pages }),
      },
      { paper, runningOrder, newPage, order: setRows({ items: items.map((entry) => entry.item), segments: set.segments }).map((row) => (row.kind === "segment" ? row.segment.name : items.findIndex((entry) => entry.item.id === row.id) + 1)) },
    );
    return new Blob([bytes as BlobPart], { type: "application/pdf" });
  }

  async function run(kind: "print" | "pdf") {
    setBusy(kind);
    setError(null);
    try {
      const blob = await make();
      const name = `${setlistTitle(set, t, i18n.language).replace(/[\\/:*?"<>|]+/g, " ").trim() || "Set"}.pdf`;
      if (kind === "print") printBlob(blob);
      else await shareOrDownload(blob, name);
    } catch (err) {
      setError(exportError(err, t));
    } finally {
      setBusy(null);
    }
  }

  const contents: SetExportContent[] = ["chart", "words", "files"];
  const contentLabel = (value: SetExportContent) => groupText(t, "setExport", `content${value[0]!.toUpperCase()}${value.slice(1)}`);
  const notationLabel = (value: ChordNotationValue) => groupText(t, "dashboard", `notation${value[0]}${value.slice(1).toLowerCase()}`);
  const pagesSummary = [paper === "a4" ? t("setExport.paperA4") : t("setExport.paperLetter"), notation ? notationLabel(notation) : null, runningOrder ? t("setExport.pagesRunningOrder") : null, newPage ? t("setExport.pagesNewPage") : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col border-b">
        <Section title={t("setExport.content")} summary={[contentLabel(content), forInstrument].filter(Boolean).join(" · ")} testId="set-export-content">
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="sr-only">{t("setExport.content")}</legend>
            {contents.map((value) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="set-export-content" checked={content === value} onChange={() => contentStore.set(value)} data-testid={`set-export-content-${value}`} />
                {contentLabel(value)}
              </label>
            ))}
            {content === "files" && instruments.length > 0 ? (
              <label className="flex items-center gap-2 pl-6">
                {t("setExport.instrument")}
                <NativeSelect compact value={forInstrument ?? ""} onChange={(event) => setInstrument(event.target.value)} data-testid="set-export-instrument">
                  <option value="">{t("setExport.everyInstrument")}</option>
                  {instruments.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
            {content === "files" ? <p className="text-xs text-muted-foreground">{t(forInstrument ? "setExport.contentInstrumentHint" : "setExport.contentFilesHint")}</p> : null}
          </fieldset>
        </Section>
        <Section
          title={t("setExport.items")}
          summary={changed ? t("setExport.itemsSummaryChanged", { count: items.length, changed }) : t("setExport.itemsSummary", { count: items.length })}
          testId="set-export-items"
        >
          <ol className="flex flex-col">
            {items.map((entry, index) => {
              const all = sourcesOf(entry);
              const picked = chosen(entry);
              const title = setItemTitle(entry.item, t);
              const isChanged = !!own[entry.item.id] && !sameSources(own[entry.item.id]!, defaults.get(entry.item.id) ?? []);
              const choice = picked.length === 0 ? t("setExport.leftOut") : picked.map((source) => sourceLabel(source, entry.files, t)).join(", ");
              return (
                <li key={entry.item.id} className="flex items-center gap-2 border-t py-2 first:border-t-0" data-testid="set-export-item">
                  <span className="w-5 shrink-0 text-sm text-muted-foreground">{index + 1}</span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block truncate font-medium">{title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[entry.view ? keyOf(entry) : null, (entry.item.kind ?? "SONG") === "SONG" && !entry.view ? t("setExport.hiddenSong") : null, isChanged ? t("setExport.changed") : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {all.length > 0 ? (
                    <Popover>
                      <PopoverTrigger
                        render={<Button variant="outline" size="sm" className="max-w-44" />}
                        aria-label={t("setExport.choiceFor", { item: title })}
                        data-testid="set-export-item-choice"
                      >
                        <span className="truncate">{choice}</span>
                        <ChevronDown aria-hidden />
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-64 p-2">
                        <ul className="flex flex-col">
                          {all.map((source) => (
                            <li key={source}>
                              <label className="flex min-h-9 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent">
                                <input type="checkbox" checked={picked.includes(source)} onChange={(event) => toggle(entry, source, event.target.checked)} data-testid={`set-export-source-${source.startsWith("file:") ? "file" : source}`} />
                                <span className="truncate">{sourceLabel(source, entry.files, t)}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                        {isChanged ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="mt-1 w-full"
                            onClick={() =>
                              setOwn((before) => {
                                const rest = { ...before };
                                delete rest[entry.item.id];
                                return rest;
                              })
                            }
                          >
                            {t("setExport.reset")}
                          </Button>
                        ) : null}
                      </PopoverContent>
                    </Popover>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("setExport.leftOut")}</span>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="pt-2 text-xs text-muted-foreground">{t("setExport.itemsHint")}</p>
        </Section>
        <Section title={t("setExport.pages")} summary={pagesSummary} testId="set-export-pages">
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              {t("setExport.paper")}
              <NativeSelect compact value={paper} onChange={(event) => paperStore.set(event.target.value as "a4" | "letter")} data-testid="set-export-paper">
                <option value="a4">{t("setExport.paperA4")}</option>
                <option value="letter">{t("setExport.paperLetter")}</option>
              </NativeSelect>
            </label>
            <label className="flex items-center gap-2">
              {t("setExport.chordNames")}
              <NativeSelect compact value={storedNotation} onChange={(event) => notationStore.set(event.target.value as "own" | ChordNotationValue)} data-testid="set-export-notation">
                <option value="own">{t("setExport.chordNamesOwn")}</option>
                {CHORD_NOTATIONS.map((value) => (
                  <option key={value} value={value}>
                    {notationLabel(value)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={runningOrder} onChange={(event) => runningOrderStore.set(event.target.checked)} data-testid="set-export-running-order" />
              {t("setExport.runningOrder")}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={newPage} onChange={(event) => newPageStore.set(event.target.checked)} />
              {t("setExport.newPage")}
            </label>
          </div>
        </Section>
      </div>
      {error ? <FieldError>{t("setExport.failed", { error })}</FieldError> : null}
      <div className="flex gap-2">
        <Button variant="outline" size="lg" className="flex-1" disabled={!!busy} onClick={() => void run("print")} data-testid="set-export-print">
          {busy === "print" ? <Loader2 className="animate-spin" aria-hidden /> : <Printer />}
          {t("setExport.print")}
        </Button>
        <Button size="lg" className="flex-1" disabled={!!busy} onClick={() => void run("pdf")} data-testid="set-export-pdf">
          {busy === "pdf" ? <Loader2 className="animate-spin" aria-hidden /> : <FileDown />}
          {t("setExport.createPdf")}
        </Button>
      </div>
      {busy ? (
        <p className="sr-only" role="status">
          {t("setExport.working")}
        </p>
      ) : null}
    </div>
  );
}

function ChordProExport({ set, items }: { set: SetlistDetail; items: ExportItem[] }) {
  const { t, i18n } = useTranslation();
  const songs = items.filter((entry) => entry.view);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const kept = songs.filter((entry) => !left.has(entry.item.id));

  async function download() {
    setError(null);
    try {
      const { setChordProZip } = await import("#/lib/set-export/chordpro");
      const blob = setChordProZip(
        kept.map((entry) => ({
          number: items.indexOf(entry) + 1,
          title: setItemTitle(entry.item, t),
          artists: entry.item.song?.artists ?? [],
          // Chords as they sound, in letters: what every other app reads.
          chart: renderPlayerChart(entry.view!, ALL_CHORDS, "LETTERS", "SOUNDING"),
          passName: (pass: RenderedPass) => passLabel(pass, t),
        })),
      );
      const name = `${setlistTitle(set, t, i18n.language).replace(/[\\/:*?"<>|]+/g, " ").trim() || "Set"}.zip`;
      downloadBlob(blob, name);
    } catch (err) {
      setError(exportError(err, t));
    }
  }

  if (songs.length === 0) return <p className="text-sm text-muted-foreground">{t("setExport.noSongs")}</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col border-b">
        <Section title={t("setExport.songs")} summary={kept.length === 1 ? t("setExport.songsSummaryOne") : t("setExport.songsSummary", { count: kept.length })} testId="set-export-songs">
          <ul className="flex flex-col">
            {songs.map((entry) => (
              <li key={entry.item.id}>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!left.has(entry.item.id)}
                    onChange={(event) =>
                      setLeft((before) => {
                        const next = new Set(before);
                        if (event.target.checked) next.delete(entry.item.id);
                        else next.add(entry.item.id);
                        return next;
                      })
                    }
                  />
                  <span className="w-5 text-muted-foreground">{items.indexOf(entry) + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{setItemTitle(entry.item, t)}</span>
                  <span className="text-xs text-muted-foreground">{keyOf(entry)}</span>
                </label>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <p className="text-sm text-muted-foreground">{t("setExport.chordproHint")}</p>
      {error ? <FieldError>{t("setExport.failed", { error })}</FieldError> : null}
      <Button size="lg" disabled={kept.length === 0} onClick={() => void download()} data-testid="set-export-zip">
        <FileArchive />
        {t("setExport.downloadZip")}
      </Button>
    </div>
  );
}

/** Prints a PDF through a hidden frame; where a browser won't (some phones), opens it to print from there. */
function printBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.src = url;
  frame.dataset.testid = "set-export-print-frame";
  const cleanUp = () => {
    frame.remove();
    URL.revokeObjectURL(url);
  };
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      // The print dialog keeps the frame; it goes a while after.
      setTimeout(cleanUp, 60_000);
    } catch {
      cleanUp();
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    }
  };
  document.body.append(frame);
}

/** A phone's share sheet when it can take a file (to send it on), else a download. */
async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  const touch = globalThis.matchMedia?.("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      // Closed without sharing: nothing more to do.
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }
  downloadBlob(blob, name);
}
