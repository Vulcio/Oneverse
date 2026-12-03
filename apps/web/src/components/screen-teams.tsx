import { addDays, localDate, type MyEventDate, type OrganizationTeam, type ScreenSummary, type UpdateScreenRequest } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { CalendarPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

/** How far ahead one asks for an organisation's screen (issue #623). */
const ASK_WEEKS = 8;

/**
 * An organisation's screen's teams (issue #623), for whoever manages it:
 * the teams that use it, and the team that approves the others' requests.
 */
export function ScreenTeamsFields({ screen, onChange }: { screen: ScreenSummary; onChange: (data: UpdateScreenRequest) => void }) {
  const { t } = useTranslation();
  const [teams, setTeams] = useState<OrganizationTeam[]>([]);
  useEffect(() => {
    void apiClient.getOrganization(screen.owner.id).then((organization) => setTeams(organization.teams), () => setTeams([]));
  }, [screen.owner.id]);
  const allowed = new Set((screen.allowedTeams ?? []).map((team) => team.id));
  const toggle = (id: string, on: boolean) => onChange({ allowedTeamIds: teams.filter((team) => (team.id === id ? on : allowed.has(team.id))).map((team) => team.id) });
  return (
    <>
      <fieldset className="flex flex-col gap-1.5" data-testid="screen-allowed-teams">
        <legend className="text-sm font-medium">{t("screenRequests.allowedTeams")}</legend>
        <p className="text-xs text-muted-foreground">{t("screenRequests.allowedTeamsHint")}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {teams.map((team) => (
            <label key={team.id} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={allowed.has(team.id)} onChange={(event) => toggle(team.id, event.target.checked)} data-testid="screen-allowed-team" data-team={team.name} />
              {team.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`screen-approving-${screen.id}`}>{t("screenRequests.approvingTeam")}</Label>
        <NativeSelect id={`screen-approving-${screen.id}`} value={screen.approvingTeam?.id ?? ""} onChange={(event) => onChange({ approvingTeamId: event.target.value || null })} data-testid="screen-approving-team">
          <option value="">{t("screenRequests.approvingTeamNone")}</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{t("screenRequests.approvingTeamHint")}</p>
      </div>
    </>
  );
}

/**
 * An organisation's screen the viewer's teams don't use (issue #623), on
 * its tile: what they asked for it, and "Ask to use" for one of their
 * teams' dates in the next weeks.
 */
export function ScreenAsk({ screen, onChanged }: { screen: ScreenSummary; onChanged: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState<MyEventDate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const teams = new Set((screen.askAs ?? []).map((team) => team.id));
  const asked = new Set((screen.requests ?? []).filter((one) => one.status !== "DECLINED").map((one) => `${one.eventId}:${one.date}`));
  const day = (date: string) => formatSetDate(date, i18n.language);

  useEffect(() => {
    if (!open) return;
    const today = localDate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
    void apiClient.listMyEventDates(today, addDays(today, ASK_WEEKS * 7)).then(
      (all) => setDates(all.filter((one) => teams.has(one.teamId) && !one.cancelled && !("rehearsalFor" in one && one.rehearsalFor))),
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  }, [open]);

  async function ask(date: MyEventDate) {
    setBusy(`${date.eventId}:${date.date}`);
    setError(null);
    try {
      await apiClient.askForScreen(screen.id, { eventId: date.eventId, date: date.date });
      await onChanged();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-1" data-testid="screen-ask">
      <p className="text-xs text-muted-foreground">{t("screenRequests.notYours")}</p>
      {(screen.requests ?? []).map((one) => (
        <p key={one.id} className="text-xs" data-testid="screen-request" data-status={one.status}>
          {one.status === "DECLINED" && one.note ? t("screenRequests.declinedNote", { date: day(one.date), note: one.note }) : t(`screenRequests.${one.status}`, { date: day(one.date), team: one.teamName })}
        </p>
      ))}
      {teams.size > 0 ? (
        <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => setOpen(true)} data-testid="screen-ask-open">
          <CalendarPlus />
          {t("screenRequests.ask")}
        </Button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="screen-ask-dialog">
          <DialogHeader>
            <DialogTitle>{t("screenRequests.askTitle", { name: screen.name })}</DialogTitle>
            <DialogDescription>{t("screenRequests.askDescription")}</DialogDescription>
          </DialogHeader>
          {dates === null ? null : dates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("screenRequests.askNoDates")}</p>
          ) : (
            <ul className="flex max-h-80 flex-col divide-y overflow-y-auto">
              {dates.map((date) => {
                const key = `${date.eventId}:${date.date}`;
                return (
                  <li key={key} className="flex items-center justify-between gap-2 py-2" data-testid="screen-ask-date" data-event={date.title}>
                    <span className="min-w-0 text-sm">
                      <span className="font-medium">{date.title}</span>
                      <span className="text-muted-foreground"> · {date.teamName}</span>
                    </span>
                    <Button type="button" size="sm" disabled={asked.has(key) || busy !== null} onClick={() => void ask(date)} data-testid="screen-ask-date-button">
                      {t("screenRequests.askFor", { date: day(date.date) })}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {error ? <FieldError>{error}</FieldError> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
