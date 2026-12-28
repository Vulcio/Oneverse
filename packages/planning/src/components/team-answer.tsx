import { LEAD, leadingWaits, partKey, type EventPart, type MyEventDate } from "@oneverse/core";
import { Check, CircleHelp, Plane, Plus, Star, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { cn } from "@oneverse/ui/lib/utils";
import { HostLink, usePlanning } from "../host";
import { AnswerNote } from "./event-answer";
import { partOf } from "./lineup";

/** What a team's line needs of a date: one's answer, its line-up and parts, what one may take and wish for, and the team. */
export type TeamAnswerDate = Pick<MyEventDate, "teamId" | "teamName" | "teamColor" | "teamAvatarUrl" | "eventId" | "date" | "myAnswer" | "lineup" | "parts" | "wishOptions" | "volunteerOptions" | "team" | "isAdmin" | "clash">;

/** Where someone stands with a team on a date (issue #605): leading (or asked to), joined (or asked to, issue #788), if needed, can't, or not yet. */
type Standing = "LEAD" | "LEAD_ASKED" | "JOINED" | "JOIN_ASKED" | "IF_NEEDED" | "UNAVAILABLE" | null;

const SUMMARY_COLOR: Record<NonNullable<Standing>, string> = {
  LEAD: "text-violet-600 dark:text-violet-300",
  LEAD_ASKED: "text-violet-600 dark:text-violet-300",
  JOINED: "text-emerald-600 dark:text-emerald-300",
  JOIN_ASKED: "text-amber-600 dark:text-amber-400",
  IF_NEEDED: "text-amber-600 dark:text-amber-400",
  UNAVAILABLE: "text-muted-foreground",
};

function standingOf(date: TeamAnswerDate): Standing {
  const lead = date.lineup.find((place) => place.mine && place.partKey === LEAD && place.status !== "DECLINED");
  if (lead) return lead.status === "PENDING" && lead.volunteered ? "LEAD_ASKED" : "LEAD";
  if (date.myAnswer.away && !date.myAnswer.answer) return null;
  if (date.myAnswer.answer === "AVAILABLE") return date.myAnswer.waiting ? "JOIN_ASKED" : "JOINED";
  return date.myAnswer.answer;
}

/**
 * One's answer for a date, a line per team (issue #605, "Option A"): Lead
 * (when a leading place is free; "Ask to lead" when an admin confirms),
 * Join (with a position, or none: the leader places them; "Ask to join" when
 * it waits to be confirmed, issue #788), If needed and
 * Can't. A team with all its people offers If needed and Can't. Answered,
 * a team folds to one line with Change.
 */
export function TeamAnswerLines<D extends TeamAnswerDate>({ dates, partLabel, act, below }: { dates: readonly D[]; partLabel: (part: EventPart) => string; act: (work: () => Promise<unknown>) => Promise<void>; below?: (date: D) => ReactNode }) {
  return (
    // A block per team, no lines between: a line reads as another date (issue #1040).
    <div className="flex flex-col gap-3 pt-1" data-testid="team-answers">
      {dates.map((date) => {
        const named = dates.length > 1 || !!date.team?.leaders;
        return (
          // The team's line-up under its own line, so who leads what reads with the team it's for.
          <div key={date.teamId} className="flex flex-col gap-1">
            <TeamAnswerLine date={date} partLabel={partLabel} act={act} named={named} />
            {below ? <div className={cn("empty:hidden", named && "pl-[26px]")}>{below(date)}</div> : null}
          </div>
        );
      })}
    </div>
  );
}

function TeamAnswerLine({ date, partLabel, act, named }: { date: TeamAnswerDate; partLabel: (part: EventPart) => string; act: (work: () => Promise<unknown>) => Promise<void>; named: boolean }) {
  const { api, links } = usePlanning();
  const { t } = useTranslation();
  const [changing, setChanging] = useState(false);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const team = date.team;
  const standing = standingOf(date);
  const mine = date.lineup.filter((place) => place.mine && place.status !== "DECLINED");
  const myPositions = mine.filter((place) => place.partKey !== LEAD);
  const wished = (date.wishOptions ?? []).filter((part) => (date.myAnswer.wishes ?? []).includes(partKey(part)));
  const leadOpen = (date.volunteerOptions ?? []).includes(LEAD);
  // Full: only those on it already join; the others can be there if needed.
  const full = !!team?.full && standing !== "JOINED" && standing !== "JOIN_ASKED" && standing !== "LEAD" && standing !== "LEAD_ASKED";
  // On a team that clashes with this one that day (issue #949): it isn't offered, and says why.
  const clash = date.clash ?? null;
  const joined = standing === "JOINED" || standing === "JOIN_ASKED";
  // Whoever runs the team, or is on its line-up already, joins without asking.
  const joinLabel = team?.joinSupervised && !date.isAdmin && standing !== "JOINED" && mine.every((place) => place.volunteered && place.status === "PENDING") ? t("eventTeams.askToJoin") : t("eventTeams.join");
  const ids = { teamId: date.teamId, eventId: date.eventId, date: date.date };
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void act(work).finally(() => setBusy(false));
  };
  const answer = (value: "AVAILABLE" | "IF_NEEDED" | "UNAVAILABLE", wishes?: string[]) => api.answerTeamEventDate(date.teamId, date.eventId, date.date, { answer: value, ...(wishes && { wishes }) });
  const clear = () => api.clearTeamEventDateAnswer(date.teamId, date.eventId, date.date);
  const done = () => {
    setChanging(false);
    setJoining(false);
    setLeaving(false);
  };

  const lead = () =>
    run(async () => {
      const own = mine.find((place) => place.partKey === LEAD);
      // Pressed again: no longer leading (one's own offer) - and, with no
      // other place, no longer answered, as taking it answered yes - else lead.
      if (own?.volunteered) {
        await api.giveUpOpenPlace(own.id);
        if (myPositions.length === 0) await clear();
      }
      else if (!own) await api.takeOpenPlace({ ...ids, part: LEAD });
      done();
    });
  const ifNeeded = () => run(async () => (standing === "IF_NEEDED" ? clear() : answer("IF_NEEDED")).then(done));
  const cant = () => {
    // On its line-up: they're asked first, as they leave their places.
    if (standing !== "UNAVAILABLE" && mine.length > 0 && !leaving) return setLeaving(true);
    run(async () => (standing === "UNAVAILABLE" ? clear() : answer("UNAVAILABLE")).then(done));
  };

  // How many are on it: "1 more needed" short of the least, else "3 of 5 people" against a most, else "3 people".
  const short = team ? Math.max(0, (team.peopleMin ?? 0) - team.on) : 0;
  // A team that leads with nobody leading yet says so first (Option A of the walkthrough's mockup).
  const needsLeader = !!team?.leaders && !date.lineup.some((place) => place.partKey === LEAD && place.status !== "DECLINED");
  const count = !team ? null : needsLeader ? t("eventTeams.needsLeader") : short > 0 ? t("eventTeams.peopleShort", { count: short }) : team.peopleMax ? t("eventTeams.peopleOnOf", { on: team.on, count: team.peopleMax }) : team.on > 0 ? t("eventTeams.peopleCount", { count: team.on }) : null;
  const folded = standing !== null && !changing && !joining;
  const summary = standing === "LEAD" ? t("eventTeams.youLead") : standing === "LEAD_ASKED" ? t("eventTeams.leadAsked") : standing === "JOIN_ASKED" ? t("eventTeams.joinAsked") : standing === "JOINED" ? ((positions) => (positions ? t("eventTeams.youreInAs", { positions }) : t("eventTeams.youreIn")))([...myPositions.map((place) => partLabel(partOf(date.parts, place.partKey))), ...wished.map(partLabel)].join(", ")) : standing === "IF_NEEDED" ? t("teamCalendar.answerIfNeeded") : standing === "UNAVAILABLE" ? t("eventTeams.cant") : "";

  return (
    <div className="flex flex-col gap-1.5" data-testid="team-answer" data-team={date.teamName} data-standing={standing ?? "NONE"} data-away={date.myAnswer.away ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {named ? (
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
            {/* The team, to its page: the date's header doesn't list the teams again. */}
            <HostLink href={links.team(date.teamId)} className="flex min-w-0 items-center gap-1.5 hover:underline" data-testid="event-date-team">
              <EntityAvatar name={date.teamName} color={date.teamColor} avatarUrl={date.teamAvatarUrl} size={18} />
              <span className="truncate">{date.teamName}</span>
            </HostLink>
            {count ? (
              <span className={cn("text-xs font-normal text-muted-foreground", team?.full && "text-foreground", (needsLeader || short > 0) && "font-medium text-amber-600 dark:text-amber-500")} data-testid="team-answer-count">
                {team?.full ? t("eventTeams.full") : count}
              </span>
            ) : null}
          </span>
        ) : null}
        {/* Answered: the answer sits at the line's end, the team's name and count at its start. */}
        {folded && named ? <span className="flex-1" aria-hidden /> : null}
        {folded ? (
          <span className="flex flex-wrap items-center gap-2">
            {/* The answer in its colour, as on its button: lead violet, in green, if needed amber. */}
            <span className={cn("text-sm font-medium", SUMMARY_COLOR[standing ?? "UNAVAILABLE"])} data-testid="team-answer-summary">
              {summary}
            </span>
            {date.myAnswer.answer ? <AnswerNote value={date.myAnswer} onSave={(note) => act(() => api.answerTeamEventDate(date.teamId, date.eventId, date.date, { answer: date.myAnswer.answer!, note }))} /> : null}
            <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setChanging(true)} data-testid="team-answer-change">
              {t("eventTeams.change")}
            </button>
          </span>
        ) : (
          <div className="flex w-full @lg:w-auto" role="group" aria-label={t("eventTeams.answerFor", { team: date.teamName })}>
            {[
              ...(leadOpen || standing === "LEAD" || standing === "LEAD_ASKED"
                ? [{ key: "lead", label: team && leadingWaits(team) && !date.isAdmin && standing !== "LEAD" ? t("eventTeams.askToLead") : t("eventTeams.lead"), icon: Star, pressed: standing === "LEAD" || standing === "LEAD_ASKED", on: "border-violet-600 bg-violet-600 text-white", onClick: lead }]
                : []),
              ...(!full && clash === null ? [{ key: "join", label: joinLabel, icon: Plus, pressed: joined, on: "border-emerald-600 bg-emerald-600 text-white", onClick: () => (joined ? run(() => clear().then(done)) : setJoining(true)) }] : []),
              { key: "if-needed", label: full ? t("eventTeams.backup") : t("teamCalendar.answerIfNeeded"), icon: CircleHelp, pressed: standing === "IF_NEEDED", on: "border-amber-500 bg-amber-500 text-white", onClick: ifNeeded },
              { key: "cant", label: leaving ? t("eventTeams.cantSure") : t("eventTeams.cant"), icon: X, pressed: standing === "UNAVAILABLE", on: "border-rose-600 bg-rose-600 text-white", onClick: cant },
            ].map(({ key, label, icon: Icon, pressed, on, onClick }, index, all) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={pressed}
                onClick={onClick}
                className={cn(
                  "flex h-7 min-w-0 flex-auto items-center justify-center gap-1 border px-1 text-xs whitespace-nowrap transition-colors disabled:opacity-50 @lg:flex-none @lg:px-2 [&_svg]:size-3.5",
                  // Four on a small phone: their words whole, without the icons.
                  all.length > 3 && "@max-sm:[&_svg]:hidden",
                  index === 0 && "rounded-l-md",
                  index === all.length - 1 && "rounded-r-md",
                  index > 0 && "-ml-px",
                  pressed ? on : "bg-background hover:bg-muted",
                  key === "cant" && leaving && "border-rose-600 text-rose-600",
                )}
                data-testid={`team-answer-${key}`}
              >
                <Icon />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {/* Days away (issue #235): not available unless they answer the date themselves. */}
      {date.myAnswer.away ? (
        <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="answer-away">
          <Plane className="size-3" aria-hidden />
          {t("teamCalendar.away")}
        </span>
      ) : null}
      {clash !== null && !folded ? (
        <p className="text-xs text-muted-foreground" data-testid="team-answer-clash">
          {t("eventTeams.youClash", { team: clash, other: date.teamName })}
        </p>
      ) : null}
      {joining ? <JoinPicker date={date} label={joinLabel} partLabel={partLabel} busy={busy} onCancel={() => setJoining(false)} onJoin={(positions, extras) => run(async () => {
        // Joined first (an extra they play is a wish), then offered for the positions asked.
        await answer("AVAILABLE", extras);
        for (const part of positions) await api.takeOpenPlace({ ...ids, part });
        done();
      })} /> : null}
      {leaving ? <p className="text-xs text-muted-foreground" data-testid="team-answer-leaving">{t("eventTeams.cantLeaves", { places: mine.map((place) => (place.partKey === LEAD ? t("eventTeams.leading") : partLabel(partOf(date.parts, place.partKey)))).join(", ") })}</p> : null}
    </div>
  );
}

/**
 * Join's position (issue #605), optional: the positions asked that they
 * cover and are free, then what else they play ("extra", kept as a wish
 * the leaders see). None ticked: the leader places them.
 */
function JoinPicker({ date, label: action, partLabel, busy, onJoin, onCancel }: { date: TeamAnswerDate; label: string; partLabel: (part: EventPart) => string; busy: boolean; onJoin: (positions: string[], extras: string[]) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const asked = (date.volunteerOptions ?? []).filter((key) => key !== LEAD);
  const asks = new Set(date.parts.map((part) => partKey(part)));
  const extras = (date.wishOptions ?? []).filter((part) => !asks.has(partKey(part)));
  const taken = date.parts.filter((part) => part.part !== LEAD && !asked.includes(partKey(part)));
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (key: string) => setPicked(picked.includes(key) ? picked.filter((one) => one !== key) : [...picked, key]);
  const chip = (key: string, label: string, note: string | null, disabled = false) => {
    const on = picked.includes(key);
    return (
      <button
        key={key}
        type="button"
        disabled={disabled || busy}
        aria-pressed={on}
        onClick={() => toggle(key)}
        className={cn("flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors disabled:opacity-50 [&_svg]:size-3", on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}
        data-join-part={key}
      >
        {on ? <Check /> : null}
        {label}
        {note ? <span className={cn("text-[10px]", on ? "text-primary-foreground/80" : "text-muted-foreground")}>· {note}</span> : null}
      </button>
    );
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-2.5" data-testid="team-join">
      <span className="text-xs font-medium">{t("eventTeams.yourPosition")}</span>
      <div className="flex flex-wrap gap-1.5">
        {asked.map((key) => chip(key, partLabel(partOf(date.parts, key)), t("eventTeams.free")))}
        {/* Asked, but filled or not theirs: shown, not offered. */}
        {taken.map((part) => chip(partKey(part), partLabel(part), t("eventTeams.taken"), true))}
        {extras.map((part) => chip(partKey(part), partLabel(part), t("eventTeams.extra")))}
      </div>
      <p className="text-xs text-muted-foreground">{t("eventTeams.joinHint")}</p>
      <div className="flex gap-2">
        <Button size="sm" className="h-7" disabled={busy} onClick={() => onJoin(picked.filter((key) => asked.includes(key)), picked.filter((key) => !asked.includes(key)))} data-testid="team-join-confirm">
          {action}
        </Button>
        <Button size="sm" variant="ghost" className="h-7" disabled={busy} onClick={onCancel}>
          {t("teamCalendar.cancel")}
        </Button>
      </div>
    </div>
  );
}
