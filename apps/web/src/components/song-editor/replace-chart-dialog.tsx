import type { Attachment, SongFileDetails, SupportedImportFormat } from "@oneverse/core";
import { FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { downloadOnce } from "#/lib/song-files";
import { useSheetMusicOpen } from "#/lib/sheet-view";
import { isSheetMusic } from "./attachment-types";
import { SongContentCard, type SourceFile } from "./song-content";

/** A song's files a chart can be read from (issue #124): its PDFs, its pictures (photos, scans) and its sheet music. */
const readableFiles = (attachments: Attachment[], sheets: boolean) =>
  attachments.filter((file) => (sheets && file.type === "MUSICXML") || file.type === "PDF" || file.mimeType === "application/pdf" || /^image\/(?:png|jpe?g|webp|gif|bmp)$/.test(file.mimeType));

/**
 * A song's chart replaced from a file or pasted text (issue #254), from the
 * Editor: what Song info's Song content card does for a new song. The
 * chart read in keeps the IDs it can (songDocumentFromText), so linked
 * copies, arrangements and cue points follow what stays the same.
 */
export function ReplaceChartDialog({
  open,
  onOpenChange,
  onReplace,
  song,
  songVersionId,
  attachments = [],
  readFirst,
  songKey,
  words,
  fillDetails,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReplace: (content: string, format: SupportedImportFormat | null, file: SourceFile | null) => void;
  /** The song, for Find chords (issue #157). */
  song?: { title: string; artist?: string; language?: string };
  /** The song's own files (a PDF uploaded earlier, issue #124): read from one without uploading it again. */
  songVersionId?: string;
  attachments?: Attachment[];
  /** The one to read as it opens (issue #1045): the song's sheet music, when it has no chart. */
  readFirst?: Attachment | null;
  songKey?: string;
  /** The words the song has: kept when the chart's read from sheet music (issue #750). */
  words?: string;
  /** What sheet music says of the song (its tempo, its time signature…): fills what the song doesn't say, and names the fields. `now` when the chart's taken, else only their names. */
  fillDetails?: (details: SongFileDetails, now: boolean) => string[];
}) {
  const { t } = useTranslation();
  const [content, setContent] = useState("");
  const [format, setFormat] = useState<SupportedImportFormat | null>(null);
  const [file, setFile] = useState<SourceFile | null>(null);
  // One of the song's files, read as if dropped here; already kept, so never kept again.
  const [incoming, setIncoming] = useState<File | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  // What the sheet music read says of the song, given with the chart.
  const [details, setDetails] = useState<SongFileDetails | null>(null);
  const sheetMusicOpen = useSheetMusicOpen();
  const readable = songVersionId ? readableFiles(attachments, sheetMusicOpen) : [];
  async function readSongFile(attachment: Attachment) {
    if (!songVersionId) return;
    setFetching(attachment.id);
    setFetchFailed(false);
    try {
      const blob = await downloadOnce(songVersionId, attachment);
      setIncoming(new File([blob], attachment.filename, { type: attachment.mimeType }));
    } catch {
      setFetchFailed(true);
    } finally {
      setFetching(null);
    }
  }
  const started = useRef(false);
  useEffect(() => {
    if (open && readFirst && !started.current) void readSongFile(readFirst);
    started.current = open;
  });
  const close = (next: boolean) => {
    if (!next) {
      setContent("");
      setFormat(null);
      setFile(null);
      setIncoming(null);
      setDetails(null);
      setFetchFailed(false);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" data-testid="replace-chart">
        <DialogHeader>
          <DialogTitle>{t("structuredEditor.replaceTitle")}</DialogTitle>
          <DialogDescription>{t("structuredEditor.replaceDescription")}</DialogDescription>
        </DialogHeader>
        {readable.length ? (
          <div className="flex flex-col gap-2" data-testid="replace-chart-song-files">
            <p className="text-sm text-muted-foreground">{t("structuredEditor.replaceFromSongFiles")}</p>
            <div className="flex flex-wrap gap-2">
              {readable.map((attachment) => (
                <Button key={attachment.id} type="button" variant="outline" size="sm" disabled={fetching !== null} onClick={() => void readSongFile(attachment)}>
                  <FileText aria-hidden />
                  <span className="max-w-56 truncate">{attachment.filename}</span>
                </Button>
              ))}
            </div>
            {fetchFailed ? <p className="text-sm text-destructive">{t("structuredEditor.replaceSongFileFailed")}</p> : null}
          </div>
        ) : null}
        <SongContentCard
          content={content}
          format={format}
          onContentChange={setContent}
          onFormatChange={setFormat}
          sourceFile={file}
          onSourceFile={(next) => {
            setFile(next);
            if (next?.file !== file?.file) setDetails(null);
          }}
          find={song}
          incoming={incoming}
          incomingKept
          songKey={songKey}
          words={words}
          onFileDetails={(found, name) => {
            if (!fillDetails || !isSheetMusic(new File([], name))) return [];
            setDetails(found);
            return fillDetails(found, false);
          }}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            {t("songEditor.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!content.trim()}
            onClick={() => {
              // Its time signature first: the chart's bars are made with it.
              if (details) fillDetails?.(details, true);
              // A file of the song's own is under Files already: not uploaded again.
              onReplace(content, format, file && file.file === incoming ? null : file);
              close(false);
            }}
            data-testid="replace-chart-confirm"
          >
            {t("structuredEditor.replaceConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
