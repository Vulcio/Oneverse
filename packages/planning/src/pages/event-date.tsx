import { ApiError, wherePlace, type CustomInstrument, type MyEventDateDetail } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { CalendarDays, Clock, MapPin, Pencil, Repeat } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { FieldError } from "@oneverse/ui/components/field";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { TeamAnswerLines } from "../components/team-answer";
import { DatePicture } from "../components/event-picture";
import { EventAnswer } from "../components/event-answer";
import { JoinRequests } from "../components/join-requests";
import { LineupDialog, LineupLine, usePartLabel } from "../components/lineup";
import { RegistrationCard } from "../components/registration-card";
import { RehearsalsCard } from "../components/rehearsals";
import { DateScreensCard } from "../components/screen-requests";
import { DateSeries } from "../components/series";
import { SpeakerFilesCard } from "../components/speaker-files";
import { SetAvailabilityCard } from "../components/set-availability";
import { editEventHref } from "../edit-link";
import { HostLink, usePlanning } from "../host";

/**
 * One event date's page (issue #575), at /events/:eventId/:date in Plan,
 * Songverse and Oneverse's home, where notifications about a date lead:
 * when and where, one's answer, its line-up, its rehearsals and its set -
 * with who can play for those who edit the set, and the line-up's tools for
 * the team's admins. Changing the event stays on its calendar, a link away
 * (issue #599).
 */
export function EventDatePage({ eventId, date: day }: { eventId: string; date: string }) {
  const { api, links, sets } = usePlanning();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [date, setDate] = useState<MyEventDateDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingLineup, setEditingLineup] = useState(false);
  // Fetched again after a change, so the set's card reads its answers again too.
  const [revision, setRevision] = useState(0);
  const [customInstruments, setCustomInstruments] = useState<CustomInstrument[]>([]);
  // Each team's leading place, named after it (issue #605).
  const teams = useMemo(() => (date ? [{ id: date.teamId, name: date.teamName }] : []), [date]);
  const partLabel = usePartLabel(customInstruments, undefined, teams);
  useEffect(() => {
    void api.listCustomInstruments().then(setCustomInstruments, () => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setDate(await api.getMyEventDate(eventId, day));
      setMissing(false);
      setRevision((value) => value + 1);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) setMissing(true);
      else throw err;
    }
  }, [eventId, day]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load]);

  const act = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await load();
      // The sidebar lists the sets of dates one signed up for.
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (missing) {
    return (
      <Card data-testid="event-date-missing">
        <CardContent className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{t("teamCalendar.datePageNotFound")}</p>
          <Button variant="outline" size="sm" render={<HostLink href={links.home} />}>
            {t("teamCalendar.datePageBack")}
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!date) return error ? <FieldError>{error}</FieldError> : null;

  const longDay = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const shortDay = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit", timeZone: date.timeZone });
  // A date over several days (a weekend, issue #593) says the day it ends on.
  const endDay = new Intl.DateTimeFormat("en-CA", { timeZone: date.timeZone }).format(new Date(date.endsAt));
  const severalDays = endDay !== date.date;
  const dayAndTime = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: date.timeZone });
  const noon = (value: string) => new Date(`${value}T12:00:00Z`);
  const open = !date.cancelled;
  const event = date.event;
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "long", timeZone: "UTC" });

  return (
    <div className="flex flex-col gap-6" data-testid="event-date-page" data-event-id={date.eventId} data-event-date={date.date}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Wide enough for its title: the buttons go under it rather than squeeze it. */}
          <div className="flex min-w-0 grow basis-64 flex-wrap items-center gap-2">
          <h1 className={date.cancelled ? "text-2xl font-semibold line-through" : "text-2xl font-semibold"} data-testid="event-date-title">
            {date.title}
          </h1>
          {date.repeats ? <Repeat className="size-4 text-muted-foreground" aria-label={t("teamCalendar.repeats")} /> : null}
          {date.rehearsalFor ? <Badge variant="muted">{t("teamCalendar.rehearsalBadge")}</Badge> : null}
          {date.movedFrom ? <Badge variant="outline" data-testid="event-date-moved">{t("teamCalendar.movedFrom", { date: shortDay.format(noon(date.movedFrom)) })}</Badge> : null}
          {date.cancelled ? <Badge variant="outline" data-testid="event-date-cancelled">{t("teamCalendar.cancelled")}</Badge> : null}
          </div>
          {/* Its set, and for the team's admins its calendar, where the event is changed. */}
          <div className="flex flex-wrap items-center gap-2">
            {date.isAdmin ? (
              <Button variant="ghost" size="sm" render={<HostLink href={links.team(date.teamId)} />} data-testid="event-date-team-calendar">
                {t("teamCalendar.datePageTeamCalendar", { team: date.teamName })}
              </Button>
            ) : null}
            {/* The event it comes from (issue #599): its editor, on the calendar where it's changed. */}
            {event?.canEdit ? (
              <Button variant="outline" size="sm" render={<HostLink href={editEventHref(links, { id: event.id, teamId: date.teamId, organizationId: event.organization?.id ?? null })} />} data-testid="event-date-edit-event">
                <Pencil />
                {event.repeat ? t("teamCalendar.editSeries") : t("teamCalendar.editEvent")}
              </Button>
            ) : null}
            {open && sets && date.setlistId ? (
              <Button render={<HostLink href={sets.href(date.setlistId)} />} data-testid="event-date-open-set">
                {t("teamCalendar.openSet")}
                <span className="opacity-70">· {t("teamCalendar.setItems", { count: date.songCount })}</span>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5" data-testid="event-date-when">
            <CalendarDays className="size-4" aria-hidden />
            {longDay.format(noon(date.date))}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="size-4" aria-hidden />
            {time.format(new Date(date.startsAt))} – {(severalDays ? dayAndTime : time).format(new Date(date.endsAt))}
            {date.callAt ? <span data-testid="calendar-call">· {t("teamCalendar.callAt", { time: time.format(new Date(date.callAt)) })}</span> : null}
          </span>
          {/* How it repeats (issue #599), as the calendar's Events say it. */}
          {event?.repeat ? (
            <span className="flex items-center gap-1.5" data-testid="event-date-series">
              <Repeat className="size-4" aria-hidden />
              {[
                t("teamCalendar.everyNWeeks", { count: event.repeat.everyWeeks }),
                t("teamCalendar.seriesOn", { weekday: weekday.format(noon(event.firstDate)), time: event.startTime }),
                t("teamCalendar.seriesFrom", { date: formatSetDate(event.firstDate, i18n.language) }),
                event.repeat.until ? t("teamCalendar.seriesUntil", { date: formatSetDate(event.repeat.until, i18n.language) }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              {event.organization ? <span>· {event.organization.name}</span> : null}
            </span>
          ) : null}
          {wherePlace(date.place, date.rooms) ? (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden />
              {wherePlace(date.place, date.rooms)}
            </span>
          ) : null}
          <HostLink href={links.team(date.teamId)} className="flex items-center gap-1.5 hover:text-foreground">
            <EntityAvatar name={date.teamName} color={date.teamColor} avatarUrl={date.teamAvatarUrl} size={18} />
            {date.teamName}
          </HostLink>
        </div>
        {date.rehearsalFor ? (
          <HostLink href={links.eventDate(date.rehearsalFor.eventId, date.rehearsalFor.date)} className="text-sm text-primary hover:underline" data-testid="event-date-rehearsal-for">
            {t("teamCalendar.datePageRehearsalFor", { title: `${date.rehearsalFor.title}, ${shortDay.format(noon(date.rehearsalFor.date))}` })}
          </HostLink>
        ) : null}
        {/* Its series (issue #612): a theme it shares with other events. */}
        {!date.rehearsalFor ? <DatePicture eventId={date.eventId} date={date.date} /> : null}
        {!date.rehearsalFor ? <DateSeries eventId={date.eventId} date={date.date} /> : null}
        {date.note ? <p className="text-sm whitespace-pre-line">{date.note}</p> : null}
      </div>
      {error ? <FieldError>{error}</FieldError> : null}

      {/* All the width (issue #855): one's answer, who's on, and the rest beside them where there's something. */}
      <div className="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] @4xl:has-[>:last-child:empty]:grid-cols-1">
      <div className="grid min-w-0 grid-cols-1 items-start gap-6 @7xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] @7xl:has-[>:only-child]:grid-cols-1 empty:hidden">
        {open && !date.guest && !date.rehearsalFor ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("teamCalendar.yourAnswer")}</CardTitle>
            </CardHeader>
            <CardContent>
{date.team ? (
                <TeamAnswerLines dates={[date]} partLabel={partLabel} act={act} />
              ) : (
                            <EventAnswer
                value={date.myAnswer}
                labels
                label={t("teamCalendar.yourAnswer")}
                onAnswer={(answer, note, wishes) => act(() => api.answerTeamEventDate(date.teamId, date.eventId, date.date, { answer, ...(note !== undefined && { note }), ...(wishes !== undefined && { wishes }) }))}
                wishOptions={date.wishOptions}
                partLabel={partLabel}
                onClear={() => act(() => api.clearTeamEventDateAnswer(date.teamId, date.eventId, date.date))}
              />
              )}
            </CardContent>
          </Card>
        ) : null}
        {open && !date.rehearsalFor ? (
          <Card data-testid="event-date-lineup">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t("teamCalendar.lineup")}</CardTitle>
              {date.isAdmin ? (
                <Button variant="outline" size="sm" onClick={() => setEditingLineup(true)} data-testid="event-date-edit-lineup">
                  {t("teamCalendar.datePageEditLineup")}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <JoinRequests teamId={date.teamId} eventId={date.eventId} date={date.date} parts={date.parts} asking={date.asking} partLabel={partLabel} act={act} />
              {date.lineup.length === 0 && !date.others?.joined.length && !date.others?.ifNeeded.length && (date.missing ?? []).length === 0 && (date.volunteerOptions ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("teamCalendar.lineupNobody")}</p>
              ) : (
                <LineupLine teamId={date.teamId} eventId={date.eventId} date={date.date} parts={date.parts} lineup={date.lineup} others={date.others} partLabel={partLabel} missing={date.missing} volunteerOptions={date.team && !date.guest ? [] : date.volunteerOptions} onChanged={() => act(async () => {})} />
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-6 empty:hidden">
        {/* What its speakers sent (issue #526); nothing shows until they do. */}
        {!date.rehearsalFor ? <SpeakerFilesCard of={{ eventId: date.eventId, date: date.date }} refreshKey={revision} /> : null}
        {/* Registration (issue #593): its managers set it up and see who registered; members get the link. */}
        {open && !date.rehearsalFor ? <RegistrationCard teamEventId={date.eventId} date={date.date} title={date.title} /> : null}
        {/* The organisation's screens (issue #623): ask to use one on this date. */}
        {open && !date.rehearsalFor && !date.guest ? <DateScreensCard eventId={date.eventId} date={date.date} teamName={date.teamName} /> : null}
        {/* Its rehearsals (issue #635): planned by its leaders; on a rehearsal's page, those of the date it's for. */}
        {date.rehearsalFor ? (
          <RehearsalsCard eventId={date.rehearsalFor.eventId} date={date.rehearsalFor.date} refreshKey={revision} />
        ) : !date.cancelled ? (
          <RehearsalsCard eventId={date.eventId} date={date.date} refreshKey={revision} />
        ) : null}
        {/* Who can play, for those who edit the set (it shows nothing to others). */}
        {open && date.setlistId ? <SetAvailabilityCard setlistId={date.setlistId} refreshKey={revision} /> : null}
      </div>
      </div>
      {editingLineup ? (
        <LineupDialog
          teamId={date.teamId}
          eventId={date.eventId}
          date={date.date}
          title={`${date.title}, ${shortDay.format(noon(date.date))}`}
          parts={date.parts}
          lineup={date.lineup}
          takesGuests={!!date.team?.takesGuests}
          partLabel={partLabel}
          onChanged={load}
          onClose={() => setEditingLineup(false)}
        />
      ) : null}
    </div>
  );
}
