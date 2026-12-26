import { ASK_AHEAD_WEEKS } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { usePlanning } from "../host";

/** A team's "Ask people about empty places" (issue #950), for its admins on its calendar: on or off, and from how many weeks before a date. Saved at once. */
export function EmptyPlacesSetting({ teamId }: { teamId: string }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [weeks, setWeeks] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api.getTeamCalendarSettings(teamId).then((settings) => setWeeks(settings.askAheadWeeks ?? null), () => {});
  }, [api, teamId]);
  if (weeks === undefined) return null;
  const save = (askAheadWeeks: number | null) => {
    setBusy(true);
    void api
      .updateTeamCalendarSettings(teamId, { askAheadWeeks })
      .then((settings) => setWeeks(settings.askAheadWeeks ?? null))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex items-start gap-3 border-t pt-4">
      <input id="empty-places" type="checkbox" className="mt-1 size-4" checked={weeks !== null} disabled={busy} onChange={(event) => save(event.target.checked ? ASK_AHEAD_WEEKS.default : null)} data-testid="calendar-empty-places" />
      <div className="flex flex-col gap-0.5">
        <label htmlFor="empty-places" className="text-sm font-medium">
          {t("emptyPlaces.setting")}
        </label>
        <span className="text-xs text-muted-foreground">{t("emptyPlaces.settingHelp")}</span>
        {weeks !== null ? (
          <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {t("emptyPlaces.from")}
            <NativeSelect compact className="w-auto" value={String(weeks)} disabled={busy} onChange={(event) => save(Number(event.target.value))} data-testid="calendar-empty-places-weeks">
              {Array.from({ length: ASK_AHEAD_WEEKS.max }, (_, n) => n + 1).map((count) => (
                <option key={count} value={count}>
                  {t("emptyPlaces.weeksBefore", { count })}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
      </div>
    </div>
  );
}
