import type { Attachment, SheetConversions } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { ListMusic, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { apiClient } from "#/lib/api-client";
import { useSheetMusicOpen } from "#/lib/sheet-view";

const ASKED_AGAIN_AFTER_MS = 5000;
const working = (status: string) => status === "QUEUED" || status === "SUBMITTED";

/**
 * The song's PDFs being made into sheet music (issue #1062), looked at again
 * while one is, and the song's files with them when one is done.
 */
export function useSheetConversions(songVersionId: string, hasPdf: boolean) {
  const router = useRouter();
  const enabled = useSheetMusicOpen() && hasPdf;
  const [state, setState] = useState<SheetConversions | null>(null);
  const waiting = useRef(false);

  function show(next: SheetConversions) {
    const still = next.conversions.some(({ status }) => working(status));
    if (waiting.current && !still) void router.invalidate();
    waiting.current = still;
    setState(next);
  }

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const ask = () =>
      apiClient.listSheetConversions(songVersionId).then(
        (next) => !stale && show(next),
        // Offline, or an older API: asked again while one is under way.
        () => !stale && setState((before) => before && { ...before }),
      );
    if (!state) void ask();
    const timer = waiting.current ? setTimeout(() => void ask(), ASKED_AGAIN_AFTER_MS) : undefined;
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [songVersionId, enabled, state]);

  return { state: enabled ? state : null, make: async (attachmentId: string) => show(await apiClient.makeSheetMusic(songVersionId, attachmentId)) };
}

/** The version of the converter that made the newest sheet of this PDF: they go by its name. Null: it has none. */
function sheetVersion(pdf: Attachment, files: readonly Attachment[]): number | null {
  const base = pdf.filename.replace(/\.pdf$/i, "").toLowerCase();
  const versions = files.flatMap((file) => {
    const name = file.filename.replace(/\.(musicxml|mxl|xml)$/i, "").toLowerCase();
    return file.sheetReport && (name === base || name.startsWith(`${base} (`)) ? [Number(file.sheetReport.converterVersion) || 0] : [];
  });
  return versions.length ? Math.max(...versions) : null;
}

/** Under a PDF: made into sheet music, how that's going, or offered again when the converter has improved. */
export function SheetConversionLine({ attachment, files, conversions }: { attachment: Attachment; files: readonly Attachment[]; conversions: ReturnType<typeof useSheetConversions> }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { state, make } = conversions;
  if (!state) return null;
  const last = state.conversions.find(({ sourceAttachmentId }) => sourceAttachmentId === attachment.id);
  if (last && working(last.status)) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status" data-testid="sheet-conversion">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        {t(last.status === "QUEUED" ? "sheetConversion.queued" : "sheetConversion.converting")}
      </p>
    );
  }
  const made = sheetVersion(attachment, files);
  const failed = last?.status === "FAILED";
  const newer = made !== null && Number(state.converterVersion) > made;
  if (!attachment.canChange || !state.converterVersion || (made !== null && !newer && !failed)) return null;

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await make(attachment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 text-xs" data-testid="sheet-conversion">
      {failed ? <FieldError>{t("sheetConversion.failed", { why: last.error ?? "" })}</FieldError> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void start()} data-testid="make-sheet-music">
          <ListMusic />
          {t(failed ? "sheetConversion.retry" : newer ? "sheetConversion.again" : "sheetConversion.make")}
        </Button>
        <span className="text-muted-foreground">{t(newer ? "sheetConversion.newer" : "sheetConversion.hint")}</span>
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
