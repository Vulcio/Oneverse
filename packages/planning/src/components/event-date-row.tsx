import { partKey, wherePlace, type AvailabilityAnswer, type EventPart, type MyEventAnswer, type MyEventDate } from "@oneverse/core";
import { MapPin, Repeat } from "lucide-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { SeriesChip } from "./series";
import { cn } from "@oneverse/ui/lib/utils";
import { HostLink, usePlanning } from "../host";
import { EventAnswer } from "./event-answer";
import { JoinRequests } from "./join-requests";
import { LineupLine } from "./lineup";
import { TeamAnswerLines } from "./team-answer";

/**
 * One's dates, each shown once: a group's part of an organisation's event is
 * one row for the date with all one's groups in it, not one per group. Keeps
 * the order they came in (by start), each group at its first date's place.
 */
export function groupEventDates(dates: readonly MyEventDate[]): MyEventDate[][] {
  const groups = new Map<string, MyEventDate[]>();
  for (const date of dates) {
    // A rehearsal stays its own row; so does a date without an organisation's event.
    const key = date.organizationEventId && !date.rehearsalFor ? `${date.organizationEventId}/${date.date}` : `${date.eventId}/${date.date}`;
    const group = groups.get(key);
    if (group) group.push(date);
    else groups.set(key, [date]);
  }
  return [...groups.values()];
}

/** The key of a row of `groupEventDates()`. */
export const eventDatesKey = (dates: readonly MyEventDate[]) => `${dates[0]!.eventId}-${dates[0]!.date}`;

/**
 * The answer one row shows for its groups' dates: theirs when every group has
 * the same, else none yet (answering sets them all). The parts one wished for,
 * all of them.
 */
function sharedAnswer(answering: readonly MyEventDate[]): MyEventAnswer {
  const [first, ...others] = answering;
  const wishes = [...new Set(answering.flatMap((date) => date.myAnswer.wishes ?? []))];
  const same = others.every((date) => date.myAnswer.answer === first!.myAnswer.answer && (date.myAnswer.note ?? null) === (first!.myAnswer.note ?? null));
  if (same) return { ...first!.myAnswer, wishes };
  return { answer: null, away: answering.every((date) => date.myAnswer.away), note: null, byAdmin: false, wishes };
}

/**
 * One's dates, each a box of its own (issue #1040): which day an answer is for
 * shows at a glance. Give it `EventDateRow`s.
 */
export function EventDateList({ className, ...props }: ComponentProps<"ul">) {
  return <ul className={cn("flex flex-col gap-3", className)} {...props} />;
}

/**
 * One date of one's calendar (issue #575), the same on My calendar and
 * Oneverse's home: its day and time, its title (to its page), team and
 * place, one's answer, its line-up and its set. `act` runs a change and
 * reads the dates again. `dates` are one date of an event: one, or for an
 * organisation's event the parts of each of one's groups (groupEventDates()),
 * shown once with the groups side by side, answered once for all of them.
 */
export function EventDateRow({ dates, partLabel, act, withDay = true }: { dates: readonly MyEventDate[]; partLabel: (part: EventPart) => string; act: (work: () => Promise<unknown>) => Promise<void>; /** Off under a heading that names the day (the month's day panel). */ withDay?: boolean }) {
  const { api, links, sets } = usePlanning();
  const { t, i18n } = useTranslation();
  const date = dates[0]!;
  const dayFormat = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short" });
  const timeFormat = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit", timeZone: date.timeZone });
  // A guest on another team's line-up answers for their place, not the date; a rehearsal follows its event's line-up.
  const answering = date.cancelled || date.rehearsalFor ? [] : dates.filter((one) => !one.guest);
  const wishOptions = [...new Map(answering.flatMap((one) => one.wishOptions ?? []).map((part) => [partKey(part), part])).values()];
  const answerAll = (answer: AvailabilityAnswer, note?: string | null, wishes?: string[]) =>
    act(() =>
      Promise.all(
        answering.map((one) => {
          // Each group gets the wishes among its own parts.
          const own = wishes?.filter((wish) => one.wishOptions?.some((part) => partKey(part) === wish));
          return api.answerTeamEventDate(one.teamId, one.eventId, one.date, { answer, ...(note !== undefined && { note }), ...(own !== undefined && { wishes: own }) });
        }),
      ),
    );
  // Teams answered a line each (issue #605) show their line-up under it.
  const underTeams = new Set(answering.some((one) => one.team) ? answering.map((one) => one.teamId) : []);
  const lineupOf = (one: MyEventDate, inTeam: boolean) => (
    <LineupLine key={one.teamId} teamId={one.teamId} eventId={one.eventId} date={one.date} parts={one.parts} lineup={one.lineup} others={one.others} partLabel={partLabel} missing={one.missing} volunteerOptions={one.team && !one.guest ? [] : one.volunteerOptions} inTeam={inTeam} answered={one.myAnswer.answer === "AVAILABLE" && !one.myAnswer.waiting} onChanged={() => act(async () => {})} />
  );
  // An organisation's date has one set for all its groups (issue #578); the one with the most in it, should they differ.
  const set = date.cancelled ? null : dates.filter((one) => one.setlistId).sort((a, b) => b.songCount - a.songCount)[0];
  return (
    <li
      // Narrow (a phone, the month's day panel): one column - the date and its set on one line, the rest under them.
      // Wide: the date, its title and place, its set; the teams under the title, to the row's end.
      className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 rounded-xl border bg-card p-3 @lg:p-4 @lg:grid-cols-[7rem_minmax(0,1fr)_auto]", date.cancelled && "text-muted-foreground")}
      data-event-date={date.date}
      data-event-id={date.eventId}
      data-teams={dates.length}
    >
      <div className="text-sm tabular-nums">
        {withDay ? <div className="text-base font-semibold">{dayFormat.format(new Date(`${date.date}T12:00:00Z`))}</div> : null}
        <div className={cn(withDay ? "text-xs text-muted-foreground" : "font-medium")}>{timeFormat.format(new Date(date.startsAt))}</div>
        {date.callAt ? (
          <div className="text-xs text-muted-foreground" data-testid="calendar-call">
            {t("teamCalendar.callAt", { time: timeFormat.format(new Date(date.callAt)) })}
          </div>
        ) : null}
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-1 @lg:col-span-1 @lg:col-start-2 @lg:row-start-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <HostLink href={links.eventDate(date.eventId, date.date)} className={cn("text-base font-semibold hover:underline", date.cancelled && "line-through")} data-testid="event-date-link">
            {date.title}
          </HostLink>
          {date.repeats ? <Repeat className="size-3.5 text-muted-foreground" aria-label={t("teamCalendar.repeats")} /> : null}
          {date.series ? <SeriesChip series={date.series} /> : null}
          {date.rehearsalFor ? <Badge variant="muted" data-testid="calendar-rehearsal">{t("teamCalendar.rehearsalBadge")}</Badge> : null}
          {date.movedFrom ? <Badge variant="outline" data-testid="calendar-date-moved">{t("teamCalendar.movedFrom", { date: dayFormat.format(new Date(`${date.movedFrom}T12:00:00Z`)) })}</Badge> : null}
          {date.cancelled ? <Badge variant="outline">{t("teamCalendar.cancelled")}</Badge> : null}
        </div>
        {date.rehearsalFor ? (
          <span className="text-xs text-muted-foreground" data-testid="calendar-rehearsal-of">
            {t("teamCalendar.rehearsalOf", { title: date.rehearsalFor.title, date: dayFormat.format(new Date(`${date.rehearsalFor.date}T12:00:00Z`)) })}
          </span>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground empty:hidden">
          {/* A team whose line names it isn't listed here again. */}
          {dates.filter((one) => !(underTeams.has(one.teamId) && (answering.length > 1 || !!one.team?.leaders))).map((one) => (
            <HostLink key={one.teamId} href={links.team(one.teamId)} className="flex items-center gap-1.5 hover:text-foreground" data-testid="event-date-team">
              <EntityAvatar name={one.teamName} color={one.teamColor} avatarUrl={one.teamAvatarUrl} size={16} />
              {one.teamName}
            </HostLink>
          ))}
          {wherePlace(date.place, date.rooms) ? (
            <span className="flex items-center gap-1">
              <MapPin className="size-3" aria-hidden />
              {wherePlace(date.place, date.rooms)}
            </span>
          ) : null}
        </div>
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-1 empty:hidden @lg:col-start-2">
        {/* A line per team (issue #605): Lead, Join, If needed, Can't. */}
        {answering.some((one) => one.team) ? (
          <div>
            <TeamAnswerLines dates={answering} partLabel={partLabel} act={act} below={(one) => lineupOf(one, true)} />
          </div>
        ) : answering.length > 0 ? (
          <div>
            <EventAnswer
              value={sharedAnswer(answering)}
              labels
              label={t("teamCalendar.yourAnswer")}
              onAnswer={answerAll}
              wishOptions={wishOptions}
              partLabel={partLabel}
              onClear={() => act(() => Promise.all(answering.map((one) => api.clearTeamEventDateAnswer(one.teamId, one.eventId, one.date))))}
            />
          </div>
        ) : null}
        {/* Who asked to join (issue #788), for those who confirm them. */}
        {!date.cancelled ? dates.map((one) => <JoinRequests key={one.teamId} teamId={one.teamId} eventId={one.eventId} date={one.date} parts={one.parts} asking={one.asking} partLabel={partLabel} act={act} />) : null}
        {/* Each group's line-up, where it has one or places to take: under its team's line, or here. */}
        {!date.cancelled && !date.rehearsalFor ? dates.filter((one) => !underTeams.has(one.teamId)).map((one) => lineupOf(one, false)) : null}
      </div>
      {set?.setlistId && sets ? (
        <Button variant="outline" size="sm" className="col-start-2 row-start-1 @lg:col-start-3" render={<HostLink href={sets.href(set.setlistId)} />} data-testid="event-date-open-set">
          {t("teamCalendar.openSet")}
          <span className="text-muted-foreground">· {t("teamCalendar.setItems", { count: set.songCount })}</span>
        </Button>
      ) : null}
    </li>
  );
}
