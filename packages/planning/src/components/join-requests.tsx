import type { EventJoinRequest, EventPart } from "@oneverse/core";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { usePlanning } from "../host";
import { partOf } from "./lineup";

/**
 * Who asked to join a date and waits (issue #788), for the team's admins and
 * the date's leaders: what each would play, confirmed or declined here. The
 * API lists them only to those who may answer.
 */
export function JoinRequests({ teamId, eventId, date, parts, asking = [], partLabel, act }: { teamId: string; eventId: string; date: string; parts: EventPart[]; asking?: readonly EventJoinRequest[]; partLabel: (part: EventPart) => string; act: (work: () => Promise<unknown>) => Promise<void> }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  if (asking.length === 0) return null;
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void act(work).finally(() => setBusy(false));
  };
  return (
    <section className="flex flex-col gap-1.5 rounded-md border p-2.5" data-testid="join-requests">
      <h3 className="text-xs font-medium text-amber-600 dark:text-amber-500">{t("eventTeams.askedToJoin")}</h3>
      <ul className="flex flex-col gap-1.5">
        {asking.map((one) => {
          const wants = [...(one.leading ? [t("eventTeams.askedToLead")] : []), ...one.parts.map((key) => partLabel(partOf(parts, key)))].join(", ");
          return (
            <li key={one.userId} className="flex flex-wrap items-center gap-2 text-sm" data-asking={one.userId}>
              <EntityAvatar name={one.displayName} color={null} avatarUrl={one.avatarUrl} size={20} />
              <span className="font-medium">{one.displayName}</span>
              {wants ? <span className="text-xs text-muted-foreground">{wants}</span> : null}
              <span className="ml-auto flex gap-2">
                <Button size="sm" className="h-7" disabled={busy} aria-label={t("eventTeams.confirmJoinOf", { name: one.displayName })} onClick={() => run(() => api.confirmTeamEventJoin(teamId, eventId, date, one.userId))} data-testid="join-confirm">
                  <Check />
                  {t("eventTeams.confirmJoin")}
                </Button>
                <Button size="sm" variant="outline" className="h-7" disabled={busy} aria-label={t("eventTeams.declineJoinOf", { name: one.displayName })} onClick={() => run(() => api.declineTeamEventJoin(teamId, eventId, date, one.userId))} data-testid="join-decline">
                  <X />
                  {t("eventTeams.declineJoin")}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
