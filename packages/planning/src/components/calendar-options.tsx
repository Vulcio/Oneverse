import { DECK_CALENDAR_LIMITS, DECK_CALENDAR_SECONDS, DECK_CALENDAR_WHEN, type DeckCalendar, type DeckCalendarLeftOut } from "@oneverse/core";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { toast } from "@oneverse/ui/components/toast";
import { CalendarsContext } from "../calendars";
import { Check, Field, Whole } from "./option-fields";

/** What a calendar on a slide shows (issue #650), or a screen's template (issue #291): whose events, which, when, and how; and those it leaves out until they're marked "Shown on screens". */
export function CalendarOptions({ calendar, onChange }: { calendar: DeckCalendar; onChange: (calendar: DeckCalendar, field?: string) => void }) {
  const { t } = useTranslation();
  const { sources, leftOut } = useContext(CalendarsContext);
  const change = (next: Partial<DeckCalendar>, field?: string) => onChange(Object.fromEntries(Object.entries({ ...calendar, ...next }).filter(([, value]) => value !== undefined && value !== false)) as DeckCalendar, field);
  const { teamId, organizationId, layout = "list" } = calendar;
  const whose = teamId ? `team:${teamId}` : organizationId ? `organization:${organizationId}` : "";
  const team = sources?.teams.find((one) => one.id === teamId);
  const known = !whose || !!team || (!teamId && !!sources?.organizations.some((one) => one.id === organizationId));
  const week = layout === "week";
  const when = week ? (calendar.when === "next-week" ? "next-week" : "week") : (calendar.when ?? "upcoming");
  const teamsIn = (id: string | null) => sources?.teams.filter((one) => one.organizationId === id) ?? [];
  const alone = sources?.teams.filter((one) => !sources.organizations.some((organization) => organization.id === one.organizationId)) ?? [];

  // The types its events may have: its own, its organisation's, and with the teams under it, theirs.
  const inOrganization = teamId ? (team?.organizationId ?? null) : (organizationId ?? null);
  const types = (sources?.types ?? []).filter((type) => (teamId && type.teamId === teamId) || (inOrganization !== null && (type.organizationId === inOrganization || (calendar.subTeams && type.teamId !== null && teamsIn(inOrganization).some((one) => one.id === type.teamId)))));
  const chosen = new Set(calendar.typeIds ?? []);
  const toggleType = (id: string, on: boolean) => {
    const next = on ? [...chosen, id] : [...chosen].filter((one) => one !== id);
    change({ typeIds: next.length ? next : undefined });
  };
  const missing = known && whose ? leftOut(calendar) : undefined;

  return (
    <div className="flex flex-col gap-2.5" data-testid="calendar-options">
      <Field label={t("slidesApp.calendar.whose")}>
        <NativeSelect
          compact
          value={whose}
          disabled={!sources}
          onChange={(event) => {
            const [kind, id] = event.target.value.split(":");
            change({ teamId: kind === "team" ? id : undefined, organizationId: kind === "organization" ? id : undefined, typeIds: undefined });
          }}
          data-testid="calendar-whose"
        >
          {whose && known ? null : <option value={whose}>{t(!sources ? "common.loading" : whose ? "slidesApp.calendar.notYours" : "slidesApp.calendar.pick")}</option>}
          {sources?.organizations.map((organization) => (
            <optgroup key={organization.id} label={organization.name}>
              <option value={`organization:${organization.id}`}>{t("slidesApp.calendar.organization", { name: organization.name })}</option>
              {teamsIn(organization.id).map((one) => (
                <option key={one.id} value={`team:${one.id}`}>
                  {one.name}
                </option>
              ))}
            </optgroup>
          ))}
          {alone.map((one) => (
            <option key={one.id} value={`team:${one.id}`}>
              {one.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {organizationId && !teamId ? <Check label={t("slidesApp.calendar.withTeams")} checked={!!calendar.subTeams} onChange={(on) => change({ subTeams: on })} testId="calendar-sub-teams" /> : null}
      {team?.hasSubTeams || (teamId && calendar.subTeams) ? <Check label={t("slidesApp.calendar.withSubTeams")} checked={!!calendar.subTeams} onChange={(on) => change({ subTeams: on })} testId="calendar-sub-teams" /> : null}
      <Field label={t("slidesApp.calendar.layout")}>
        <NativeSelect compact value={layout} onChange={(event) => change({ layout: event.target.value === "list" ? undefined : (event.target.value as DeckCalendar["layout"]) })} data-testid="calendar-layout">
          <option value="list">{t("slidesApp.calendar.layouts.list")}</option>
          <option value="week">{t("slidesApp.calendar.layouts.week")}</option>
          <option value="ticker">{t("slidesApp.calendar.layouts.ticker")}</option>
          <option value="one">{t("slidesApp.calendar.layouts.one")}</option>
        </NativeSelect>
      </Field>
      {layout === "list" ? <Check label={t("slidesApp.calendar.byType")} checked={!!calendar.byType} onChange={(on) => change({ byType: on })} testId="calendar-by-type" /> : null}
      {layout === "list" ? <Check label={t("slidesApp.calendar.pictures")} checked={!!calendar.pictures} onChange={(on) => change({ pictures: on })} testId="calendar-pictures" /> : null}
      {layout === "one" ? <Whole label={t("slidesApp.calendar.seconds")} value={calendar.seconds ?? DECK_CALENDAR_SECONDS} min={3} max={DECK_CALENDAR_LIMITS.seconds} onChange={(seconds) => change({ seconds }, "calendar-seconds")} testId="calendar-seconds" /> : null}
      <Field label={t("slidesApp.calendar.when")}>
        <NativeSelect compact value={when} onChange={(event) => change({ when: event.target.value as DeckCalendar["when"] })} data-testid="calendar-when">
          {(week ? (["week", "next-week"] as const) : DECK_CALENDAR_WHEN).map((one) => (
            <option key={one} value={one}>
              {t(`slidesApp.calendar.whens.${one}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {week ? null : (
        <div className="grid grid-cols-2 gap-2">
          {when === "days" ? <Whole label={t("slidesApp.calendar.days")} value={calendar.days ?? 7} min={1} max={DECK_CALENDAR_LIMITS.days} onChange={(days) => change({ days }, "calendar-days")} testId="calendar-days" /> : null}
          <Whole label={t("slidesApp.calendar.count")} value={calendar.count ?? 5} min={1} max={DECK_CALENDAR_LIMITS.count} onChange={(count) => change({ count }, "calendar-count")} testId="calendar-count" />
        </div>
      )}
      {when === "week" || when === "next-week" ? (
        <Field label={t("slidesApp.calendar.weekStart")}>
          <NativeSelect compact value={calendar.weekStart ?? 1} onChange={(event) => change({ weekStart: Number(event.target.value) === 1 ? undefined : (Number(event.target.value) as 0 | 6) })} data-testid="calendar-week-start">
            {([1, 0, 6] as const).map((day) => (
              <option key={day} value={day}>
                {t(`slidesApp.calendar.weekStarts.${day}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {types.length ? (
        <fieldset className="flex flex-col gap-1" data-testid="calendar-types">
          <legend className="mb-1 text-xs text-muted-foreground">{t("slidesApp.calendar.types")}</legend>
          {types.map((type) => {
            const from = type.teamId && type.teamId !== teamId ? sources?.teams.find((one) => one.id === type.teamId)?.name : null;
            return <Check key={type.id} label={from ? `${type.name} (${from})` : type.name} checked={chosen.has(type.id)} onChange={(on) => toggleType(type.id, on)} testId="calendar-type" />;
          })}
          <p className="text-xs text-muted-foreground">{t("slidesApp.calendar.typesHint")}</p>
        </fieldset>
      ) : null}
      <Check label={t("slidesApp.calendar.times")} checked={!calendar.hideTimes} onChange={(on) => change({ hideTimes: !on })} testId="calendar-times" />
      <Check label={t("slidesApp.calendar.places")} checked={!calendar.hidePlaces} onChange={(on) => change({ hidePlaces: !on })} testId="calendar-places" />
      <Check label={t("slidesApp.calendar.teams")} checked={!!calendar.showTeams} onChange={(on) => change({ showTeams: on })} testId="calendar-teams" />
      {missing?.length ? <LeftOut events={missing} /> : null}
      <p className="text-xs text-muted-foreground">{t("slidesApp.calendar.hint")}</p>
    </div>
  );
}

/** The events that would show if they were shown on screens, to turn on from here. */
function LeftOut({ events }: { events: DeckCalendarLeftOut[] }) {
  const { t } = useTranslation();
  const { showEvent } = useContext(CalendarsContext);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border p-2" data-testid="calendar-left-out">
      <p className="text-xs font-medium">{t("slidesApp.calendar.leftOut", { count: events.length })}</p>
      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
        {events.map((event) => (
          <li key={event.eventId} className="flex items-center justify-between gap-2 text-xs" data-event={event.title}>
            <span className="min-w-0">
              <span className="block truncate text-sm">{event.title}</span>
              <span className="block truncate text-muted-foreground">{event.canShow ? event.owner : t("slidesApp.calendar.askOwner", { name: event.owner })}</span>
            </span>
            {event.canShow ? (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                aria-label={t("slidesApp.calendar.showNamed", { name: event.title })}
                disabled={busy !== null}
                onClick={() => {
                  setBusy(event.eventId);
                  showEvent(event)
                    .catch((err: unknown) => toast.error(err instanceof Error ? err.message : String(err)))
                    .finally(() => setBusy(null));
                }}
                data-testid="calendar-show-event"
              >
                {t("slidesApp.calendar.show")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{t("slidesApp.calendar.leftOutHint")}</p>
    </div>
  );
}
