import { chartWithLyrics, CHART_FILE_EXTENSIONS, decodeSongFile, detectImportFormatDetails, readSheetMusic, readSongFile, sheetMusicChart, sheetMusicText, SUPPORTED_IMPORT_FORMATS, type SongFileDetails, type SupportedImportFormat } from "@oneverse/core";
import { ClipboardPaste, FileText, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { readChartOnDevice, readChartOnServer, type ReadProgress } from "#/lib/read-chart";
import { useSheetMusicOpen } from "#/lib/sheet-view";
import { isChartImage, isPdf, isSheetMusic } from "./attachment-types";
import { FindChords } from "./find-chords";
import { SheetLyrics, sheetRead, type SheetRead } from "./sheet-lyrics";
import type { ChordContent, MetadataMatch } from "@oneverse/core";
import { FieldError } from "@oneverse/ui/components/field";

const SHEET_FILE_ACCEPT = ".musicxml,.mxl,.xml";
export const SOURCE_FILE_ACCEPT = [...CHART_FILE_EXTENSIONS, ".pdf", "text/plain", "application/pdf", ".png", ".jpg", ".jpeg", ".webp", "image/png", "image/jpeg", "image/webp"].join(",");
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

export interface SourceFile {
  file: File;
  /** Also keep it under Files when the song's saved. */
  keep: boolean;
}


/** ChordPro / Chords over lyrics / Lyrics only, as a segmented control; with "Auto" when a guess is in use. */
export function FormatToggle({
  content,
  format,
  onChange,
}: {
  content: string;
  format: SupportedImportFormat | null;
  onChange: (format: SupportedImportFormat | null) => void;
}) {
  const { t } = useTranslation();
  const detected = detectImportFormatDetails(content);
  const current = format ?? detected.format;
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label={t("songEditor.format")} className="inline-flex w-full rounded-md border p-0.5 sm:w-fit">
        {SUPPORTED_IMPORT_FORMATS.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={current === option}
            onClick={() => onChange(option)}
            className={cn(
              "flex-1 rounded-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap sm:flex-none",
              current === option ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {t(`songEditor.formats.${option}`)}
          </button>
        ))}
      </div>
      {content.trim() ? (
        <p className="text-xs text-muted-foreground" role="status">
          {format === null ? (
            t("songEditor.detected", {
              format: t(`songEditor.formats.${detected.format}`),
              confidence: t(`songEditor.confidence.${detected.confidence}`),
            })
          ) : (
            <>
              {t("songEditor.formatChosen")}{" "}
              <button type="button" className="text-primary hover:underline" onClick={() => onChange(null)}>
                {t("songEditor.detectAgain")}
              </button>
            </>
          )}
        </p>
      ) : null}
    </div>
  );
}

/** The chart text box with its counts and "Paste from clipboard". */
export function ContentTextarea({
  id,
  content,
  format,
  onChange,
  rows,
}: {
  id: string;
  content: string;
  format: SupportedImportFormat | null;
  onChange: (content: string) => void;
  rows: number;
}) {
  const { t } = useTranslation();
  const [clipboardError, setClipboardError] = useState(false);
  const lines = content ? content.replace(/\n$/, "").split("\n").length : 0;
  const placeholderFormat = format ?? "CHORDPRO";

  async function pasteFromClipboard() {
    setClipboardError(false);
    try {
      const text = await navigator.clipboard.readText();
      if (text) onChange(text);
    } catch {
      setClipboardError(true);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{t("songEditor.pasteLabel")}</Label>
        <Button type="button" variant="ghost" size="sm" onClick={() => void pasteFromClipboard()}>
          <ClipboardPaste />
          {t("songEditor.pasteFromClipboard")}
        </Button>
      </div>
      <Textarea
        id={id}
        rows={rows}
        value={content}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t(`songEditor.placeholders.${placeholderFormat}`)}
        className="min-h-40 font-mono text-sm"
        spellCheck={false}
      />
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>{t("songEditor.counts", { characters: content.length, lines })}</span>
        {clipboardError ? (
          <span className="text-destructive" role="alert">
            {t("songEditor.clipboardDenied")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Song Info's "Song content": a source file to read the chart from, the
 * text box, and its format. A PDF is kept, and its text read when it has
 * some (issue #124): chords placed on the syllables printed under them.
 */
export function SongContentCard({
  content,
  format,
  onContentChange,
  onFormatChange,
  sourceFile,
  onSourceFile,
  find,
  incoming,
  incomingKept,
  onFileDetails,
  songKey,
  words,
}: {
  content: string;
  format: SupportedImportFormat | null;
  onContentChange: (content: string) => void;
  onFormatChange: (format: SupportedImportFormat | null) => void;
  sourceFile: SourceFile | null;
  onSourceFile: (file: SourceFile | null) => void;
  /** Find chords at the song providers (issue #157): the song looked for, and what to do with a chart's details. */
  find?: { title: string; artist?: string; language?: string; onDetails?: (chart: ChordContent, match: MetadataMatch | null) => void };
  /** A file shared to Songverse or opened with it (issue #407): read as if dropped here. */
  incoming?: File | null;
  /** It's one of the song's files already: nothing to ask about keeping it. */
  incomingKept?: boolean;
  /** A file's details (its title, artist, key… issue #438): where they go, and the names of the fields they filled. */
  onFileDetails?: (details: SongFileDetails, fileName: string) => string[];
  /** The song's key, when it has one: a chart made from sheet music is written in it. */
  songKey?: string;
  /** The words the song has, when they aren't in the text box: kept when the chart's read from sheet music (issue #750). */
  words?: string;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const sheetMusicOpen = useSheetMusicOpen();
  // A PDF's or a picture's reading (issue #124), or sheet music's: how far it got, and what came of it.
  const [pdfState, setPdfState] = useState<"reading" | "read" | "noText" | "unreadable" | null>(null);
  const [progress, setProgress] = useState<ReadProgress | null>(null);
  const [readBy, setReadBy] = useState<{ ocr: boolean; server: boolean; dropped: number } | null>(null);
  // The fields the last file filled, said under it.
  const [filled, setFilled] = useState<string[]>([]);
  // The chart as sheet music gives it, with the words the song had: which of the two is used is chosen under the file.
  const [sheet, setSheet] = useState<SheetRead | null>(null);
  // What the last file put in the text box: not words of the song's own.
  const fromFile = useRef("");
  const put = (text: string) => {
    fromFile.current = text;
    onContentChange(text);
    onFormatChange(null);
  };
  function putSheet(chart: string) {
    const own = words ?? (content === fromFile.current ? (sheet?.own ?? "") : content);
    const read = sheetRead(chart, own);
    setSheet(read);
    put(read.keepOwn ? chartWithLyrics(chart, own).chart : chart);
  }

  async function take(file: File) {
    setFileError(null);
    setPdfState(null);
    setFilled([]);
    setSheet(null);
    if (file.size > MAX_SOURCE_BYTES) {
      setFileError(t("songEditor.fileTooBig", { size: "10 MB" }));
      return;
    }
    if (isPdf(file) || isChartImage(file)) {
      // A PDF is always kept (under Files); a picture as a text file is, if they want.
      onSourceFile({ file, keep: true });
      setPdfState("reading");
      setProgress(null);
      setReadBy(null);
      let server = false;
      try {
        // On this device first; the server when the device can't.
        const chart = await readChartOnDevice(file, setProgress).catch(() => {
          server = true;
          return readChartOnServer(file, setProgress);
        });
        if (!chart.chart) return setPdfState("noText");
        if (chart.sheetMusic) putSheet(chart.chart);
        else put(chart.chart);
        setReadBy({ ocr: chart.ocr, server, dropped: chart.dropped.length });
        if (onFileDetails) setFilled(onFileDetails(chart.details, file.name));
        setPdfState("read");
      } catch {
        setPdfState("unreadable");
      } finally {
        setProgress(null);
      }
      return;
    }
    if (isSheetMusic(file) && sheetMusicOpen) {
      onSourceFile({ file, keep: true });
      setReadBy(null);
      try {
        const music = readSheetMusic(sheetMusicText(new Uint8Array(await file.arrayBuffer())) ?? "");
        if (!music) return setPdfState("unreadable");
        const { chart, details } = sheetMusicChart(music, songKey || null);
        // The time signature first: the chart's bars are made with it.
        if (onFileDetails) setFilled(onFileDetails(details, file.name));
        if (chart) putSheet(chart);
        setPdfState(chart ? "read" : "noText");
      } catch {
        setPdfState("unreadable");
      }
      return;
    }
    let text: string | null;
    try {
      text = isSheetMusic(file) ? null : decodeSongFile(new Uint8Array(await file.arrayBuffer()));
    } catch {
      setFileError(t("songEditor.fileUnreadable"));
      return;
    }
    // Not text: a ProPresenter 7 ".pro", an image renamed.
    if (text === null) return setFileError(t("songEditor.fileNotText"));
    put(text);
    onSourceFile({ file, keep: true });
    if (onFileDetails) setFilled(onFileDetails(readSongFile(text).details, file.name));
  }

  // Taken once, as a drop would be.
  const took = useRef<File | null>(null);
  useEffect(() => {
    if (!incoming || took.current === incoming) return;
    took.current = incoming;
    void take(incoming);
  });

  return (
    <div className="flex flex-col gap-4">
      {find ? (
        <FindChords
          title={find.title}
          artist={find.artist}
          language={find.language}
          onChart={(chart, match) => {
            onContentChange(chart.content);
            onFormatChange("CHORDPRO");
            onSourceFile(null);
            find.onDetails?.(chart, match);
          }}
        />
      ) : null}
      <div
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center text-sm transition-colors hover:border-primary/60 hover:bg-muted/40",
          dragging ? "border-primary bg-primary/5" : "border-input",
        )}
        // The whole box opens the file picker, not only "browse" (its button and the input handle their own clicks).
        onClick={(event) => {
          if (!(event.target as HTMLElement).closest("button, a, input, label, select")) inputRef.current?.click();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) void take(file);
        }}
      >
        <Upload className="size-5 text-muted-foreground" aria-hidden />
        <p>
          {t("songEditor.dropFile")}{" "}
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => inputRef.current?.click()}>
            {t("songEditor.browse")}
          </button>
        </p>
        <p className="text-xs text-muted-foreground">{t("songEditor.sourceFileHint")}</p>
        {sheetMusicOpen ? <p className="text-xs text-muted-foreground">{t("songEditor.sheetFileHint")}</p> : null}
        <input
          ref={inputRef}
          type="file"
          accept={sheetMusicOpen ? `${SOURCE_FILE_ACCEPT},${SHEET_FILE_ACCEPT}` : SOURCE_FILE_ACCEPT}
          className="sr-only"
          aria-label={t("songEditor.uploadSourceFile")}
          data-testid="source-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void take(file);
          }}
        />
      </div>
      {fileError ? (
        <FieldError>
          {fileError}
        </FieldError>
      ) : null}
      {sourceFile ? (
        <div className="flex flex-col gap-2 rounded-md border p-3 text-sm">
          <div className="flex items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{sourceFile.file.name}</span>
            <span className="text-xs text-muted-foreground">{formatBytes(sourceFile.file.size)}</span>
            <button
              type="button"
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("songEditor.removeSourceFile")}
              onClick={() => onSourceFile(null)}
            >
              <X className="size-4" />
            </button>
          </div>
          {filled.length > 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="file-details-filled" role="status">
              {t("songEditor.fromFile.filled", { fields: filled.join(", ") })}
            </p>
          ) : null}
          {isPdf(sourceFile.file) || isChartImage(sourceFile.file) || isSheetMusic(sourceFile.file) ? (
            <p
              className="text-xs text-muted-foreground"
              data-testid="pdf-state"
              data-state={pdfState ?? "kept"}
              data-ocr={readBy?.ocr ? "true" : undefined}
              data-server={readBy?.server ? "true" : undefined}
              role={pdfState === "noText" || pdfState === "unreadable" ? "status" : undefined}
            >
              {isPdf(sourceFile.file) ? t("songEditor.pdfKept") : null}
              {pdfState === "reading" ? ` ${progress?.ocr ? t("songEditor.pdfRecognising", { page: progress.page, pages: progress.pages }) : t("songEditor.pdfReading")}` : null}
              {pdfState === "read" ? ` ${isSheetMusic(sourceFile.file) ? t("songEditor.sheetRead") : readBy?.ocr ? t("songEditor.pdfReadOcr") : t("songEditor.pdfRead")}` : null}
              {pdfState === "read" && readBy?.dropped ? ` ${t("songEditor.pdfDropped", { count: readBy.dropped })}` : null}
              {pdfState === "noText" ? ` ${t("songEditor.pdfNoText")}` : null}
              {pdfState === "unreadable" ? ` ${t("songEditor.pdfUnreadable")}` : null}
            </p>
          ) : null}
          {isPdf(sourceFile.file) || (incomingKept && sourceFile.file === incoming) ? null : (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={sourceFile.keep} onChange={(event) => onSourceFile({ ...sourceFile, keep: event.target.checked })} />
              {t("songEditor.keepSourceFile")}
            </label>
          )}
        </div>
      ) : null}

      {sourceFile && sheet ? <SheetLyrics key={sheet.id} sheet={sheet} onChart={put} /> : null}
      <ContentTextarea id="song-content" content={content} format={format} onChange={onContentChange} rows={12} />
      <FormatToggle content={content} format={format} onChange={onFormatChange} />
      <p className="text-xs text-muted-foreground">{t("songEditor.contentHint")}</p>
    </div>
  );
}
