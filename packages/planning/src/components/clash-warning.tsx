import { teamsClashError } from "@oneverse/core";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";

type Refused = { at: string; name: string; team: string; again: () => Promise<unknown> };

/**
 * An admin putting someone on a date while they're on a team that clashes
 * with it that day (issue #949): refused at first, then warned, and done all
 * the same when they say so. `put` runs `work` and keeps the refusal, `at`
 * the place on the page it was asked from; any other error is the caller's.
 */
export function useClashWarning() {
  const [refused, setRefused] = useState<Refused | null>(null);
  const put = async (at: string, name: string, work: (anyway: { anyway?: true }) => Promise<unknown>) => {
    setRefused(null);
    try {
      await work({});
    } catch (err) {
      const team = teamsClashError(err);
      if (team === null) throw err;
      setRefused({ at, name, team, again: () => work({ anyway: true }) });
    }
  };
  return { refused, put, clear: () => setRefused(null) };
}

/** What clashes, in words, with Put them on anyway. */
export function ClashWarning({ refused, onAnyway, onCancel }: { refused: Refused; onAnyway: (work: () => Promise<unknown>) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-warning/50 bg-warning/10 p-2.5 text-sm" data-testid="clash-warning">
      <span className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
        {refused.team ? t("eventTeams.clashOf", { name: refused.name, team: refused.team }) : t("eventTeams.clashOfHidden", { name: refused.name })}
      </span>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-7"
          onClick={() => {
            onCancel();
            onAnyway(refused.again);
          }}
          data-testid="clash-anyway"
        >
          {t("eventTeams.clashAnyway")}
        </Button>
        <Button size="sm" variant="ghost" className="h-7" onClick={onCancel}>
          {t("teamCalendar.cancel")}
        </Button>
      </div>
    </div>
  );
}
