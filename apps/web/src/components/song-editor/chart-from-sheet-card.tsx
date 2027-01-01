import type { Attachment } from "@oneverse/core";
import { ListMusic } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { useSheetMusicOpen } from "#/lib/sheet-view";

/** For a song with sheet music and no chords yet (issue #1045): its chart made from it, or the chords and bars of the words it has (issue #750), looked over before it's taken. */
export function ChartFromSheetCard({ attachments, words, onMake }: { attachments: Attachment[]; words: boolean; onMake: (sheet: Attachment) => void }) {
  const { t } = useTranslation();
  const sheet = attachments.find((file) => file.type === "MUSICXML");
  if (!useSheetMusicOpen() || !sheet) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 p-3" data-testid="chart-from-sheet">
      <span className="flex items-center gap-2 text-sm font-medium">
        <ListMusic className="size-4 text-primary" aria-hidden />
        {words ? t("structuredEditor.sheetNoChords") : t("structuredEditor.sheetNoChart")}
      </span>
      <Button type="button" size="sm" onClick={() => onMake(sheet)} data-testid="chart-from-sheet-make">
        {words ? t("structuredEditor.chordsFromSheet") : t("structuredEditor.chartFromSheet")}
      </Button>
    </div>
  );
}
