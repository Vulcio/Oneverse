import { SET_RECORDING_DAYS } from "@oneverse/core";
import { Mic } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * How long recordings for the team's sets are kept (issue #728), on its
 * page for its admins: that many days after a set's last date, then the
 * Worker deletes them. The sets themselves are kept.
 */
export function SetRecordingsCard({ days, onSave }: { days: number; onSave: (next: { setRecordingDays: number }) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(String(days));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const number = Math.min(3650, Math.max(1, Math.round(Number(value) || SET_RECORDING_DAYS)));

  return (
    <Card data-testid="set-recordings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Mic className="size-4" aria-hidden />
          {t("setRecordings.cardTitle")}
        </CardTitle>
        <CardDescription>{t("setRecordings.cardDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          {t("setRecordings.keptFor")}
          <Input type="number" min={1} max={3650} value={value} onChange={(event) => setValue(event.target.value)} className="h-8 w-24" data-testid="set-recording-days" />
          {t("setRecordings.daysAfter")}
        </label>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              setSaved(false);
              void onSave({ setRecordingDays: number })
                .then(
                  () => setSaved(true),
                  (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
                )
                .finally(() => setBusy(false));
            }}
            data-testid="set-recordings-save"
          >
            {t("setRecordings.save")}
          </Button>
          {saved ? <span className="text-xs text-muted-foreground">{t("setRecordings.saved")}</span> : null}
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}
