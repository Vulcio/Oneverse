import { chartWithLyrics, hasLyrics } from "@oneverse/core";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";

/** A chart read from sheet music, and the words the song had before. */
export interface SheetRead {
  id: number;
  chart: string;
  /** Empty when it had none. */
  own: string;
  /** The song's words are kept to start with: not when most of them aren't on this sheet. */
  keepOwn: boolean;
}

let reads = 0;
export function sheetRead(chart: string, own: string): SheetRead {
  const words = hasLyrics(own) ? own : "";
  const { onSheet, notOnSheet } = chartWithLyrics(chart, words);
  return { id: ++reads, chart, own: words, keepOwn: words !== "" && onSheet >= notOnSheet.length };
}

/**
 * The words of a chart read from sheet music (issue #750): the song's own
 * kept, or its lyrics pasted when it has none, with only the chords and the
 * bars of the sheet - and the lines the two don't share, before it's taken.
 */
export function SheetLyrics({ sheet, onChart }: { sheet: SheetRead; onChart: (chart: string) => void }) {
  const { t } = useTranslation();
  const [lyrics, setLyrics] = useState(sheet.keepOwn ? sheet.own : "");
  const result = useMemo(() => (hasLyrics(lyrics) ? chartWithLyrics(sheet.chart, lyrics) : null), [sheet, lyrics]);
  const use = (text: string) => {
    setLyrics(text);
    onChart(hasLyrics(text) ? chartWithLyrics(sheet.chart, text).chart : sheet.chart);
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3 text-sm" data-testid="sheet-lyrics">
      {sheet.own ? (
        <>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={lyrics !== ""} onChange={(event) => use(event.target.checked ? sheet.own : "")} data-testid="sheet-lyrics-keep" />
            {t("songEditor.sheetLyrics.keep")}
          </label>
          <p className="text-xs text-muted-foreground">{t("songEditor.sheetLyrics.keepHint")}</p>
        </>
      ) : (
        <>
          <Label htmlFor="sheet-lyrics">{t("songEditor.sheetLyrics.paste")}</Label>
          <Textarea id="sheet-lyrics" rows={4} value={lyrics} onChange={(event) => use(event.target.value)} className="max-h-60" spellCheck={false} />
          <p className="text-xs text-muted-foreground">{t("songEditor.sheetLyrics.pasteHint")}</p>
        </>
      )}
      {result ? (
        <div className="flex flex-col gap-2 text-xs" role="status" data-testid="sheet-lyrics-result">
          {result.notOnSheet.length === 0 ? <p className="text-muted-foreground">{t("songEditor.sheetLyrics.allFound")}</p> : null}
          <Lines label={t("songEditor.sheetLyrics.notOnSheet", { count: result.notOnSheet.length })} lines={result.notOnSheet} />
          <Lines label={t("songEditor.sheetLyrics.notInLyrics", { count: result.notInLyrics.length })} lines={result.notInLyrics} />
        </div>
      ) : null}
    </div>
  );
}

function Lines({ label, lines }: { label: string; lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div>
      <p className="font-medium">{label}</p>
      <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-muted-foreground">
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
