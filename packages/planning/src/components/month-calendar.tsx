import { addDays, entityColor, localDate, type CustomInstrument, type EntityColor, type MyEventDate, type OrganizationEventDate, type TeamEventDateSummary } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { Check, ChevronLeft, ChevronRight, CircleHelp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { FieldError } from "@oneverse/ui/components/field";
import { calendarLocale, useWeekStart } from "@oneverse/ui/lib/dates";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { cn } from "@oneverse/ui/lib/utils";
import { EventDateRow, eventDatesKey, groupEventDates } from "./event-date-row";
import { usePartLabel } from "./lineup";
import { HostLink, usePlanning } from "../host";

/**
 * What a date says of one's answer on the month (issue #632): on its line-up
 * (or a guest on another's), Available, If needed, Can't make it, waiting for
 * an answer, or nothing - a date not asked of one, a cancelled one.
 */
export type MonthMark = "on" | "yes" | "maybe" | "no" | "ask" | null;

/** One date on the month: its day, start time, title, colour and mark. */
export interface MonthItem {
  key: string;
  date: string;
  time: string;
  title: string;
  color: string;
  mark: MonthMark;
  cancelled: boolean;
}

/** The entity colours as CSS, the 600 shades the avatars use (issue #161). */
const COLOR: Record<EntityColor, string> = {
  red: "#dc2626",
  orange: "#ea580c",
  amber: "#d97706",
  lime: "#65a30d",
  green: "#16a34a",
  teal: "#0d9488",
  sky: "#0284c7",
  blue: "#2563eb",
  violet: "#7c3aed",
  pink: "#db2777",
};

/** A team's or an organisation's colour: the chosen one, else one from its name. */
export const entityHex = (color: string | null | undefined, name: string) => COLOR[entityColor(color, name)];

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Today, on this device: "YYYY-MM-DD". */
const todayHere = () => localDate(new Date(), browserZone());

/** The days the month shows, whole weeks from `weekStartsOn` (0 Sunday … 6 Saturday). */
export function monthDays(month: string, weekStartsOn: number): string[] {
  const first = `${month}-01`;
  const weekday = new Date(`${first}T12:00:00Z`).getUTCDay();
  const start = addDays(first, -((weekday - weekStartsOn + 7) % 7));
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const days: string[] = [];
  for (let day = start; day <= last || days.length % 7 !== 0; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The month before or after: "YYYY-MM". */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The month the address or the page asked for, else this one. */
export const monthOrNow = (month: string | undefined) => (month && /^\d{4}-\d{2}$/.test(month) ? month : todayHere().slice(0, 7));

function useWeekStartsOn(): number {
  const { i18n } = useTranslation();
  const chosen = useWeekStart();
  return chosen ?? calendarLocale(i18n.language).options?.weekStartsOn ?? 1;
}

const MARK_ICON = { on: Check, yes: Check, maybe: CircleHelp, no: X, ask: CircleHelp } as const;

function Mark({ mark }: { mark: MonthMark }) {
  const { t } = useTranslation();
  if (!mark) return null;
  const Icon = MARK_ICON[mark];
  return (
    <Icon
      className={cn("size-3 shrink-0", mark === "on" || mark === "yes" ? "text-green-600 dark:text-green-400" : mark === "no" ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}
      aria-label={t(`monthCalendar.mark.${mark}`)}
      data-mark={mark}
    />
  );
}

/**
 * A month of dates (issue #632): on a computer a grid of the weeks, each date
 * a chip in its team's colour with one's answer on it; on a phone a small
 * month with a dot per date. A day picked shows `children` (its dates) beside
 * the month, or under it. `tools` go under the title (filters).
 */
export function MonthGrid({
  month,
  onMonth,
  items,
  selected,
  onSelect,
  tools,
  children,
}: {
  month: string;
  onMonth: (month: string) => void;
  items: readonly MonthItem[];
  selected: string;
  onSelect: (date: string) => void;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const weekStartsOn = useWeekStartsOn();
  const days = useMemo(() => monthDays(month, weekStartsOn), [month, weekStartsOn]);
  const today = todayHere();
  const byDay = useMemo(() => {
    const map = new Map<string, MonthItem[]>();
    for (const item of items) map.set(item.date, [...(map.get(item.date) ?? []), item]);
    for (const list of map.values()) list.sort((a, b) => a.time.localeCompare(b.time));
    return map;
  }, [items]);
  const title = new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
  const dayName = (day: string, style: "short" | "narrow") => new Intl.DateTimeFormat(i18n.language, { weekday: style, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const go = (next: string) => {
    onMonth(next);
    onSelect(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  // What waits for an answer from today in this month: a bar picks the first.
  const waiting = items.filter((item) => item.mark === "ask" && item.date >= today && item.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="flex flex-col gap-3" data-testid="month-calendar" data-month={month}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-semibold capitalize" data-testid="month-title">
          {title}
        </h2>
        <Button variant="outline" size="icon" className="size-8" onClick={() => go(shiftMonth(month, -1))} aria-label={t("monthCalendar.previous")} data-testid="month-previous">
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="icon" className="size-8" onClick={() => go(shiftMonth(month, 1))} aria-label={t("monthCalendar.next")} data-testid="month-next">
          <ChevronRight />
        </Button>
        <Button variant="outline" size="sm" onClick={() => go(today.slice(0, 7))} data-testid="month-today">
          {t("monthCalendar.today")}
        </Button>
      </div>
      {waiting.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm" data-testid="month-waiting">
          <CircleHelp className="size-4 text-muted-foreground" aria-hidden />
          <span>{t("monthCalendar.waiting", { count: waiting.length })}</span>
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => onSelect(waiting[0]!.date)} data-testid="month-answer-first">
            {t("monthCalendar.answerFirst")}
          </Button>
        </div>
      ) : null}
      {tools}
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        {/* A computer: the weeks, a chip per date. */}
        <div className="hidden overflow-hidden rounded-lg border @2xl:block">
          <div className="grid grid-cols-7 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
            {days.slice(0, 7).map((day) => (
              <div key={day} className="px-2 py-1.5 capitalize">
                {dayName(day, "short")}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day, index) => {
              const list = byDay.get(day) ?? [];
              const outside = !day.startsWith(month);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => onSelect(day)}
                  aria-pressed={day === selected}
                  aria-label={new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`))}
                  className={cn(
                    "flex min-h-24 min-w-0 flex-col gap-0.5 border-b p-1 text-left align-top hover:bg-accent/50 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring",
                    index % 7 !== 6 && "border-r",
                    index >= days.length - 7 && "border-b-0",
                    outside && "bg-muted/30 text-muted-foreground",
                    day === selected && "outline-2 -outline-offset-2 outline-foreground",
                  )}
                  data-day={day}
                  data-count={list.length}
                >
                  <span className={cn("grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums", day === today && "bg-foreground text-background")}>{Number(day.slice(8))}</span>
                  {list.slice(0, 3).map((item) => (
                    <span
                      key={item.key}
                      className={cn(
                        "flex min-w-0 items-center gap-1 rounded-sm border-l-[3px] px-1 py-px text-xs",
                        item.mark === "ask" ? "border border-dashed" : "bg-[color-mix(in_oklab,var(--chip)_14%,transparent)]",
                        (item.cancelled || item.mark === "no") && "opacity-60",
                      )}
                      style={{ "--chip": item.color, borderColor: item.color } as CSSProperties}
                      data-testid="month-chip"
                      data-mark={item.mark ?? ""}
                    >
                      <Mark mark={item.mark} />
                      <span className="shrink-0 text-muted-foreground tabular-nums">{item.time}</span>
                      <span className={cn("truncate", (item.cancelled || item.mark === "no") && "line-through")}>{item.title}</span>
                    </span>
                  ))}
                  {list.length > 3 ? <span className="px-1 text-xs text-muted-foreground">{t("monthCalendar.more", { count: list.length - 3 })}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
        {/* A phone: the month small, a dot per date, hollow while it waits for an answer. */}
        <div className="grid grid-cols-7 gap-y-1 text-center @2xl:hidden">
          {days.slice(0, 7).map((day) => (
            <div key={day} className="py-1 text-xs text-muted-foreground capitalize">
              {dayName(day, "narrow")}
            </div>
          ))}
          {days.map((day) => {
            const list = byDay.get(day) ?? [];
            return (
              <button
                key={day}
                type="button"
                onClick={() => onSelect(day)}
                aria-pressed={day === selected}
                className={cn("flex h-12 flex-col items-center gap-1 rounded-lg pt-1 text-sm tabular-nums", !day.startsWith(month) && "text-muted-foreground/60", day === selected && "bg-accent font-semibold")}
                data-day={day}
                data-count={list.length}
              >
                <span className={cn("grid size-7 place-items-center rounded-full", day === today && "bg-foreground text-background")}>{Number(day.slice(8))}</span>
                <span className="flex gap-0.5">
                  {list.slice(0, 4).map((item) => (
                    <span key={item.key} className="size-1.5 rounded-full" style={item.mark === "ask" ? { boxShadow: `inset 0 0 0 1.5px ${item.color}` } : { background: item.color }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <section className="flex min-w-0 flex-col gap-2" data-testid="month-day" data-day={selected}>
          <h3 className="font-semibold capitalize">{new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${selected}T12:00:00Z`))}</h3>
          {children}
        </section>
      </div>
    </div>
  );
}

/** The teams hidden from one's month, on this device. */
const hiddenTeams = createDeviceStore<string[]>("oneverse.monthHiddenTeams", {
  fallback: [],
  parse: (raw) => {
    try {
      const value: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
    } catch {
      return [];
    }
  },
  format: (ids) => (ids.length ? JSON.stringify(ids) : null),
});

/** One's answer for a row of one's dates (groupEventDates()), as a mark. */
export function myMark(dates: readonly MyEventDate[]): MonthMark {
  const date = dates[0]!;
  if (date.cancelled) return null;
  // Asked to join, not confirmed yet (issue #788): not on it, and nothing left to answer.
  if (dates.some((one) => one.myAnswer.waiting)) return "maybe";
  if (dates.some((one) => one.guest || one.lineup.some((place) => place.mine && place.status !== "DECLINED"))) return "on";
  if (date.rehearsalFor) return null;
  const answers = dates.filter((one) => !one.guest).map((one) => one.myAnswer.answer ?? (one.myAnswer.away ? "UNAVAILABLE" : null));
  if (answers.includes("AVAILABLE")) return "yes";
  if (answers.includes("IF_NEEDED")) return "maybe";
  if (answers.length > 0 && answers.every((answer) => answer === "UNAVAILABLE")) return "no";
  return "ask";
}

const timeIn = (language: string, instant: string, timeZone: string) => new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(instant));

/** The days the month shows, as the range the API takes: from its first to the day after its last. */
const rangeOf = (days: readonly string[]) => [days[0]!, addDays(days[days.length - 1]!, 1)] as const;

/**
 * One's own month (issue #632): every date of one's teams, answered from the
 * day picked with My calendar's rows. Oneverse's Calendar, Plan's for "me".
 */
export function MyMonthCalendar({ month, onMonth }: { month: string; onMonth: (month: string) => void }) {
  const { api, songverseTeamsOnly, planTeamsOnly } = usePlanning();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const weekStartsOn = useWeekStartsOn();
  const today = todayHere();
  const [selected, setSelected] = useState(() => (today.startsWith(month) ? today : `${month}-01`));
  const [groups, setGroups] = useState<MyEventDate[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hidden = hiddenTeams.use();
  const teams = useMemo(() => [...new Map((groups ?? []).flat().map((one) => [one.teamId, { id: one.teamId, name: one.teamName, color: entityHex(one.teamColor, one.teamName) }])).values()].sort((a, b) => a.name.localeCompare(b.name)), [groups]);
  const [customInstruments, setCustomInstruments] = useState<CustomInstrument[]>([]);
  useEffect(() => {
    void api.listCustomInstruments().then(setCustomInstruments, () => {});
  }, []);
  const partLabel = usePartLabel(customInstruments, undefined, teams);

  const load = useCallback(async () => {
    const [from, to] = rangeOf(monthDays(month, weekStartsOn));
    const [found, shownTeams] = await Promise.all([
      api.listMyEventDates(from, to),
      // As My calendar (issue #551, #622): Songverse's teams in Songverse, Plan's in Plan.
      songverseTeamsOnly ? api.listTeams() : planTeamsOnly ? api.listTeams(true).then((list) => list.filter((team) => team.usesPlan !== false)) : null,
    ]);
    const shown = shownTeams ? new Set(shownTeams.map((team) => team.id)) : null;
    setGroups(groupEventDates(found.filter((date) => !shown || shown.has(date.teamId))));
  }, [month, weekStartsOn]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load]);
  const act = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await load();
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const visible = (groups ?? []).filter((group) => !group.every((one) => hidden.includes(one.teamId)));
  const items = visible.map(
    (group): MonthItem => ({
      key: eventDatesKey(group),
      date: group[0]!.date,
      time: timeIn(i18n.language, group[0]!.startsAt, group[0]!.timeZone),
      title: group[0]!.title,
      color: entityHex(group[0]!.teamColor, group[0]!.teamName),
      mark: myMark(group),
      cancelled: group[0]!.cancelled,
    }),
  );
  const onDay = visible.filter((group) => group[0]!.date === selected).sort((a, b) => a[0]!.startsAt.localeCompare(b[0]!.startsAt));

  return (
    <>
      {error ? <FieldError>{error}</FieldError> : null}
      <MonthGrid
        month={month}
        onMonth={onMonth}
        items={items}
        selected={selected}
        onSelect={setSelected}
        tools={
          teams.length > 1 ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("monthCalendar.teamsShown")}>
              {teams.map((team) => {
                const on = !hidden.includes(team.id);
                return (
                  <button
                    key={team.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => hiddenTeams.set(on ? [...hidden, team.id] : hidden.filter((id) => id !== team.id))}
                    className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", !on && "text-muted-foreground line-through opacity-70")}
                    data-testid="month-team-filter"
                  >
                    <span className="size-2 rounded-full" style={{ background: team.color }} />
                    {team.name}
                  </button>
                );
              })}
            </div>
          ) : null
        }
      >
        {groups === null ? null : onDay.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("monthCalendar.nothing")}</p>
        ) : (
          // Its own container: the rows lay out for the panel's width, not the page's.
          <ul className="@container flex flex-col divide-y rounded-lg border px-3 py-3">
            {onDay.map((group) => (
              <EventDateRow key={eventDatesKey(group)} dates={group} partLabel={partLabel} act={act} withDay={false} />
            ))}
          </ul>
        )}
      </MonthGrid>
    </>
  );
}

/** A plain list of a day's dates on a team's or an organisation's month: time, title to its page, place. */
function DayList({ dates }: { dates: { key: string; href: string; time: string; title: string; place: string | null; cancelled: boolean; teams: { id: string; name: string; color: string | null; avatarUrl: string | null }[] }[] }) {
  const { t } = useTranslation();
  if (dates.length === 0) return <p className="text-sm text-muted-foreground">{t("monthCalendar.nothing")}</p>;
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {dates.map((date) => (
        <li key={date.key} className={cn("flex flex-col gap-1 px-3 py-2", date.cancelled && "text-muted-foreground")}>
          <div className="flex items-baseline justify-between gap-2">
            <HostLink href={date.href} className={cn("text-sm font-medium hover:underline", date.cancelled && "line-through")} data-testid="month-day-link">
              {date.title}
            </HostLink>
            <span className="text-xs text-muted-foreground tabular-nums">{date.time}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {date.teams.map((team) => (
              <span key={team.id} className="flex items-center gap-1">
                <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={14} />
                {team.name}
              </span>
            ))}
            {date.place ? <span>{date.place}</span> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A team's month (issue #632) in Plan's Calendar: its dates, each to its page. */
export function TeamMonthCalendar({ team, month, onMonth }: { team: { id: string; name: string; color: string | null; avatarUrl?: string | null }; month: string; onMonth: (month: string) => void }) {
  const { api, links } = usePlanning();
  const { i18n } = useTranslation();
  const weekStartsOn = useWeekStartsOn();
  const today = todayHere();
  const [selected, setSelected] = useState(() => (today.startsWith(month) ? today : `${month}-01`));
  const [dates, setDates] = useState<TeamEventDateSummary[]>([]);
  useEffect(() => {
    const [from, to] = rangeOf(monthDays(month, weekStartsOn));
    void api.listTeamEventDates(team.id, from, to).then(setDates, () => setDates([]));
  }, [team.id, month, weekStartsOn]);
  const color = entityHex(team.color, team.name);
  const time = (date: TeamEventDateSummary) => timeIn(i18n.language, date.startsAt, date.timeZone);
  return (
    <MonthGrid
      month={month}
      onMonth={onMonth}
      items={dates.map((date) => ({ key: `${date.eventId}/${date.date}`, date: date.date, time: time(date), title: date.title, color, mark: null, cancelled: date.cancelled }))}
      selected={selected}
      onSelect={setSelected}
    >
      <DayList
        dates={dates
          .filter((date) => date.date === selected)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((date) => ({ key: `${date.eventId}/${date.date}`, href: links.eventDate(date.eventId, date.date), time: time(date), title: date.title, place: date.place, cancelled: date.cancelled, teams: [] }))}
      />
    </MonthGrid>
  );
}

/** An organisation's month (issue #632) in Plan's Calendar: its events, in the colour of the first group each needs. */
export function OrganizationMonthCalendar({ organization, month, onMonth }: { organization: { id: string; name: string }; month: string; onMonth: (month: string) => void }) {
  const { api, links } = usePlanning();
  const { i18n } = useTranslation();
  const weekStartsOn = useWeekStartsOn();
  const today = todayHere();
  const [selected, setSelected] = useState(() => (today.startsWith(month) ? today : `${month}-01`));
  const [dates, setDates] = useState<OrganizationEventDate[]>([]);
  useEffect(() => {
    const [from, to] = rangeOf(monthDays(month, weekStartsOn));
    void api.listOrganizationEventDates(organization.id, from, to).then(setDates, () => setDates([]));
  }, [organization.id, month, weekStartsOn]);
  const time = (date: OrganizationEventDate) => timeIn(i18n.language, date.startsAt, date.timeZone);
  const colorOf = (date: OrganizationEventDate) => (date.groups[0] ? entityHex(date.groups[0].color, date.groups[0].teamName) : entityHex(null, organization.name));
  // A date's page is a group's: the first one's own part, else the first's.
  const href = (date: OrganizationEventDate) => {
    const group = date.groups.find((one) => one.mine) ?? date.groups[0];
    return group ? links.eventDate(group.teamEventId, date.date) : links.organizationEvents(organization.id);
  };
  return (
    <MonthGrid
      month={month}
      onMonth={onMonth}
      items={dates.map((date) => ({ key: `${date.eventId}/${date.date}`, date: date.date, time: time(date), title: date.title, color: colorOf(date), mark: null, cancelled: date.cancelled }))}
      selected={selected}
      onSelect={setSelected}
    >
      <DayList
        dates={dates
          .filter((date) => date.date === selected)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((date) => ({
            key: `${date.eventId}/${date.date}`,
            href: href(date),
            time: time(date),
            title: date.title,
            place: date.place,
            cancelled: date.cancelled,
            teams: date.groups.map((group) => ({ id: group.teamId, name: group.teamName, color: group.color, avatarUrl: group.avatarUrl })),
          }))}
      />
    </MonthGrid>
  );
}
