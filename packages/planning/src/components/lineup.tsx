import { coversPart, isEventOnlyPart, isMembersOnlyPart, LEAD, partKey, TECH_ROLES, type CustomInstrument, type DateOthers, type EventPart, type LineupPlace, type MemberEventAnswer, type Person } from "@oneverse/core";
import { AlertTriangle, ArrowLeftRight, Check, Clock, HandHelping, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { SpeakerLinkButton } from "./speaker-files";
import { SwitchDialog, SwitchOffer } from "./place-switch";
import { ClashWarning, useClashWarning } from "./clash-warning";
import { usePlanning } from "../host";
import { useInstrumentLabel } from "../instruments";
import { cn } from "@oneverse/ui/lib/utils";
import { FieldError } from "@oneverse/ui/components/field";
import { groupText } from "@oneverse/ui/lib/texts";

/** A part's name (issue #235, phase 7): its instrument or role in the reader's language, or the team's own name for it. */
export function usePartLabel(customInstruments: readonly CustomInstrument[], groups?: readonly { id: string; name: string }[], teams?: readonly { id: string; name: string }[]): (part: EventPart) => string {
  const { t, i18n } = useTranslation();
  const instrumentLabel = useInstrumentLabel(customInstruments);
  const name = (part: EventPart) => {
    if (!part.part) return part.name ?? "";
    // A team's leading place (issue #605): named after the team where it's known.
    // "Worship · leads" (issue #627), so it reads as the leader's place.
    if (part.part === LEAD) {
      const team = [...(teams ?? []), ...(groups ?? [])].find((group) => group.id === part.openTo?.[0])?.name;
      return team ? t("eventTeams.leadsPlace", { team }) : t("eventTeams.leading");
    }
    // Host and Speaker (issues #520, #523) are named with the roles; an event's role by its high-level name (issue #549: Music).
    if (isEventOnlyPart(part.part) || (TECH_ROLES as readonly string[]).includes(part.part)) return i18n.exists(`roles.eventRole.${part.part}`) ? groupText(t, "roles.eventRole", part.part) : groupText(t, "roles.techRole", part.part);
    return instrumentLabel(part.part);
  };
  return (part) => {
    // A role filled by a group (issue #549): "Music · Worship".
    const by = groups && part.openTo?.length && part.part !== LEAD ? part.openTo.map((id) => groups.find((group) => group.id === id)?.name).filter(Boolean) : [];
    return by.length > 0 ? `${name(part)} · ${by.join(", ")}` : name(part);
  };
}

/** A line-up place's part, found among the date's parts by its key. */
export function partOf(parts: EventPart[], key: string): EventPart {
  return parts.find((part) => partKey(part) === key) ?? (key.startsWith("name:") ? { name: key.slice(5), count: 1 } : { part: key, count: 1 });
}

const STATUS_ICON = { PENDING: Clock, ACCEPTED: Check, DECLINED: X } as const;

/**
 * Who's on which part for a date (issue #235, phase 7), for everyone, then
 * who joined without one and who can if needed (issue #1079); and one's own
 * place, to accept or decline.
 */
export function LineupLine({
  teamId,
  eventId,
  date,
  parts,
  lineup,
  partLabel,
  onChanged,
  missing = [],
  volunteerOptions = [],
  inTeam = false,
  answered = false,
  others,
}: {
  teamId: string;
  eventId: string;
  date: string;
  parts: EventPart[];
  lineup: LineupPlace[];
  partLabel: (part: EventPart) => string;
  onChanged: () => Promise<void>;
  /** The required parts its line-up doesn't fill yet (issue #528). */
  missing?: readonly string[];
  /** The open places one may take (issue #528), by part key. */
  volunteerOptions?: readonly string[];
  /** Shown under the team's own answer line (issue #605), which already says where one is: one's places keep only their actions, and the others are listed. */
  inTeam?: boolean;
  /** Joined on the team's line, which lists one's positions: they aren't said again here. */
  answered?: boolean;
  /** Who else is there (issue #1079): joined without a place, or if needed. */
  others?: DateOthers;
}) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  // The place one's asking a replacement for, with its note being written.
  const [asking, setAsking] = useState<{ id: string; note: string } | null>(null);
  // The place one's offering to one person (issue #950).
  const [switching, setSwitching] = useState<LineupPlace | null>(null);
  // Under the team's line, what that line says already isn't said again: one's lead, and one's positions once joined (listed as "You").
  const saidAbove = (place: LineupPlace) => inTeam && place.mine && (place.partKey === LEAD || answered) && !(place.status === "PENDING" && !place.volunteered);
  const shown = lineup.filter((place) => place.status !== "DECLINED" && !(inTeam && place.mine && !(answered && place.partKey !== LEAD)));
  const mine = lineup.filter((place) => place.mine);
  const offeredToMe = lineup.filter((place) => place.switch?.toMe);
  const takeable = lineup.filter((place) => place.canTake && !place.switch?.toMe);
  // One's own answer is on the team's line already.
  const without = [
    { key: "JOINED", label: t("eventTeams.joined"), people: others?.joined ?? [] },
    { key: "IF_NEEDED", label: t("teamCalendar.answerIfNeeded"), people: others?.ifNeeded ?? [] },
  ].map((one) => ({ ...one, people: one.people.filter((person) => !(inTeam && person.mine)) })).filter((one) => one.people.length > 0);
  if (lineup.length === 0 && without.length === 0 && missing.length === 0 && volunteerOptions.length === 0) return null;
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work()
      .then(onChanged)
      .finally(() => setBusy(false));
  };
  const answer = (place: LineupPlace, status: "ACCEPTED" | "DECLINED") => run(() => api.respondTeamEventPart(teamId, eventId, date, place.id, { status }));
  // One's place: what it is (unless the team's line says it), and what one can do with it.
  const actionClass = cn("text-xs text-muted-foreground underline-offset-2 hover:underline", inTeam && "underline hover:text-foreground");
  const placeRow = (place: LineupPlace) => (
      <div key={place.id} className={cn("flex flex-wrap items-center gap-2", inTeam && saidAbove(place) ? "text-xs" : "text-sm")} data-my-place={place.status}>
        {/* Asked by an admin, it needs saying; else the team's line says it already. */}
        {!saidAbove(place) ? <span className="font-medium">{place.partKey === LEAD ? t("eventTeams.youLead") : t("teamCalendar.youreOn", { part: partLabel(partOf(parts, place.partKey)) })}</span> : null}
        {place.volunteered && place.status === "PENDING" ? (
          // An offer that waits for an admin (issue #559): taken back, it's open again.
          <>
            <Badge variant="outline" data-testid="lineup-offer-waiting">{t("teamCalendar.offerWaiting")}</Badge>
            <button type="button" className={actionClass} disabled={busy} onClick={() => run(() => api.giveUpOpenPlace(place.id))} data-testid="lineup-give-up">
              {t("teamCalendar.giveUp")}
            </button>
          </>
        ) : place.status === "PENDING" ? (
          <>
            <Button size="sm" className="h-7" disabled={busy} onClick={() => answer(place, "ACCEPTED")} data-testid="lineup-accept">
              <Check />
              {t("teamCalendar.accept")}
            </Button>
            <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => answer(place, "DECLINED")} data-testid="lineup-decline">
              <X />
              {t("teamCalendar.decline")}
            </Button>
          </>
        ) : place.volunteered && place.status === "ACCEPTED" ? (
          // A place one took oneself (issue #528): given up, it's open again.
          <button type="button" className={actionClass} disabled={busy} onClick={() => run(() => api.giveUpOpenPlace(place.id))} data-testid="lineup-give-up">
            {t("teamCalendar.giveUp")}
          </button>
        ) : (
          <>
            <Badge variant={place.status === "ACCEPTED" ? "muted" : "outline"}>{place.status === "ACCEPTED" ? t("teamCalendar.accepted") : t("teamCalendar.declined")}</Badge>
            <button
              type="button"
              className={actionClass}
              disabled={busy}
              onClick={() => answer(place, place.status === "ACCEPTED" ? "DECLINED" : "ACCEPTED")}
              data-testid="lineup-change"
            >
              {place.status === "ACCEPTED" ? t("teamCalendar.decline") : t("teamCalendar.accept")}
            </button>
          </>
        )}
        {/* A swap (issue #235, phase 7): asking those who play the part to take one's place. */}
        {place.status !== "DECLINED" ? (
          place.swap ? (
            <>
              <Badge variant="warning" data-testid="lineup-swap-asked">
                <ArrowLeftRight />
                {t("teamCalendar.swapAsked")}
              </Badge>
              <button type="button" className={actionClass} disabled={busy} onClick={() => run(() => api.cancelTeamEventSwap(teamId, eventId, date, place.id))} data-testid="lineup-swap-cancel">
                {t("teamCalendar.swapCancel")}
              </button>
            </>
          ) : asking?.id === place.id ? (
            <span className="flex basis-full flex-wrap items-center gap-2">
              <Input
                autoFocus
                className="h-7 max-w-xs text-xs"
                value={asking.note}
                maxLength={300}
                placeholder={t("teamCalendar.swapNote")}
                onChange={(event) => setAsking({ id: place.id, note: event.target.value })}
                data-testid="lineup-swap-note"
              />
              <Button
                size="sm"
                className="h-7"
                disabled={busy}
                onClick={() => {
                  const note = asking.note.trim();
                  setAsking(null);
                  run(() => api.requestTeamEventSwap(teamId, eventId, date, place.id, note ? { note } : {}));
                }}
                data-testid="lineup-swap-send"
              >
                {t("teamCalendar.swapSend")}
              </Button>
              <button type="button" className={actionClass} onClick={() => setAsking(null)}>
                {t("teamCalendar.swapCancel")}
              </button>
            </span>
          ) : place.switch ? (
            // Offered to one person (issue #950): only the two of them see it.
            <>
              <Badge variant="outline" data-testid="lineup-switch-offered">
                <ArrowLeftRight />
                {t("placeSwitch.offered", { name: place.switch.to.displayName })}
              </Badge>
              <button type="button" className={actionClass} disabled={busy} onClick={() => run(() => api.cancelTeamEventSwitch(teamId, eventId, date, place.id))} data-testid="lineup-switch-cancel">
                {t("teamCalendar.swapCancel")}
              </button>
            </>
          ) : (
            <>
              {/* An offer an admin hasn't confirmed isn't one's to give yet. */}
              {!(place.volunteered && place.status === "PENDING") ? (
                <button type="button" className={actionClass} disabled={busy} onClick={() => setSwitching(place)} data-testid="lineup-switch">
                  {t("placeSwitch.ask")}
                </button>
              ) : null}
              <button type="button" className={actionClass} disabled={busy} onClick={() => setAsking({ id: place.id, note: "" })} data-testid="lineup-swap-ask">
                {t("teamCalendar.swapAsk")}
              </button>
            </>
          )
        ) : null}
      </div>
  );
  return (
    <div className="flex flex-col gap-1.5" data-testid="lineup-line">
      {missing.length > 0 ? (
        <div>
          <Badge variant="warning" data-testid="lineup-missing">
            <AlertTriangle />
            {t("teamCalendar.missingParts", { parts: missing.map((key) => partLabel(partOf(parts, key))).join(", ") })}
          </Badge>
        </div>
      ) : null}
      {/* Open places (issue #528): one puts oneself on them. */}
      {volunteerOptions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {volunteerOptions.map((key) => (
            <Button key={key} size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => run(() => api.takeOpenPlace({ teamId, eventId, date, part: key }))} data-testid="lineup-volunteer" data-part={key}>
              <HandHelping />
              {t("teamCalendar.volunteer", { part: partLabel(partOf(parts, key)) })}
            </Button>
          ))}
        </div>
      ) : null}
      {mine.filter((place) => !(inTeam && saidAbove(place))).map(placeRow)}
      {offeredToMe.map((place) => (
        <SwitchOffer key={place.id} of={{ teamId, eventId, date }} place={place} part={partLabel(partOf(parts, place.partKey))} onAnswered={onChanged} />
      ))}
      {switching ? <SwitchDialog of={{ teamId, eventId, date }} place={switching} partLabel={partLabel} onClose={() => setSwitching(null)} onSent={onChanged} /> : null}
      {takeable.map((place) => (
        <div key={place.id} className="flex flex-wrap items-center gap-2 text-sm" data-swap-offered={place.id}>
          <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => run(() => api.takeTeamEventSwap(teamId, eventId, date, place.id))} data-testid="lineup-swap-take">
            <ArrowLeftRight />
            {t("teamCalendar.swapTake", { part: partLabel(partOf(parts, place.partKey)), name: place.displayName })}
          </Button>
          {place.swap?.note ? <span className="text-xs text-muted-foreground italic">"{place.swap.note}"</span> : null}
        </div>
      ))}
      {shown.length > 0 || without.length > 0 || (inTeam && mine.some(saidAbove)) ? (
        // Under the team's line: who's on it, then what one can do with one's own place, at the row's end.
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-label={t("teamCalendar.lineup")}>
          {shown.length === 0 && without.length === 0 ? <span>{t("eventTeams.nobodyElse")}</span> : null}
          {parts
            .map((part) => ({ part, people: shown.filter((place) => place.partKey === partKey(part)) }))
            .filter(({ people }) => people.length > 0)
            .map(({ part, people }) => (
              <span key={partKey(part)} data-lineup-part={partKey(part)}>
                {/* The team's leader: "Leader Elodie", not the place's name. */}
                <span className="font-medium text-foreground">{part.part === LEAD ? t("eventTeams.leader") : partLabel(part)}</span> {people.map((place) => (inTeam && place.mine ? t("eventTeams.you") : place.displayName) + (place.volunteered && place.status === "PENDING" ? ` (${t("eventTeams.asked")})` : "")).join(", ")}
              </span>
            ))}
          {without.map(({ key, label, people }) => (
            <span key={key} data-others={key}>
              <span className="font-medium text-foreground">{label}</span> {people.map((person) => person.displayName).join(", ")}
            </span>
          ))}
          {inTeam && mine.some(saidAbove) ? (
            <>
              <span className="flex-1" aria-hidden />
              {mine.filter(saidAbove).map(placeRow)}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const ANSWER_ORDER = ["AVAILABLE", "IF_NEEDED", null, "UNAVAILABLE"] as const;

/**
 * A date's line-up, for the team's admins (issue #235, phase 7): each part
 * with the people on it - asked, accepted, declined, and what clashes - to
 * take off; and someone to add, those who play it first, by their answer.
 */
export function LineupDialog({
  teamId,
  eventId,
  date,
  title,
  parts,
  lineup,
  partLabel,
  takesGuests = false,
  onChanged,
  onClose,
}: {
  teamId: string;
  eventId: string;
  date: string;
  title: string;
  parts: EventPart[];
  lineup: LineupPlace[];
  partLabel: (part: EventPart) => string;
  /** The team takes someone from outside to lead it (issue #605: a guest speaker). */
  takesGuests?: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [members, setMembers] = useState<MemberEventAnswer[]>([]);
  // The admin's People (#79), to schedule as guests (issue #235, phase 7).
  const [people, setPeople] = useState<Person[]>([]);
  // The part someone without an account is being added to, their name, and (a speaker, issue #523) their email.
  const [naming, setNaming] = useState<{ part: string; name: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Asking is the default; an admin may put someone on at once (issue #627).
  const [withoutAsking, setWithoutAsking] = useState(false);
  useEffect(() => {
    void api.listTeamEventDateAnswers(teamId, eventId, date).then(setMembers);
    void api.getPeople().then((overview) => setPeople(overview.people), () => {});
  }, [teamId, eventId, date]);
  const memberIds = new Set(members.map((member) => member.userId));

  const run = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const clash = useClashWarning();
  const clashWord = (team: string | undefined) => (team ? t("eventTeams.onTeam", { team }) : t("eventTeams.onClashingTeam"));
  const answerWord = (member: MemberEventAnswer) =>
    member.clash !== undefined ? clashWord(member.clash) : member.away ? t("teamCalendar.conflictAway") : member.waiting ? t("eventTeams.askedToJoin") : member.answer === "AVAILABLE" ? t("teamCalendar.answerSignedUp") : member.answer === "IF_NEEDED" ? t("teamCalendar.answerIfNeeded") : member.answer === "UNAVAILABLE" ? t("teamCalendar.answerUnavailable") : "–";
  const conflictWord = { AWAY: t("teamCalendar.conflictAway"), UNAVAILABLE: t("teamCalendar.conflictUnavailable"), ELSEWHERE: t("teamCalendar.conflictElsewhere") } as const;
  // On a clashing team as well (issue #949): as the line-up says it, or the answers (a date's own page).
  const conflictsOf = (place: LineupPlace) => {
    const team = place.clash ?? (place.status === "DECLINED" ? undefined : members.find((member) => member.userId === place.userId)?.clash);
    const others = place.conflicts.filter((conflict) => conflict !== "CLASH").map((conflict) => ({ conflict: conflict as string, word: conflictWord[conflict as keyof typeof conflictWord] }));
    return team === undefined ? others : [...others, { conflict: "CLASH", word: clashWord(team) }];
  };
  // Only members lead, unless the team takes guests (issue #605).
  const membersOnly = (key: string) => isMembersOnlyPart(key) && !(key === LEAD && takesGuests);
  // Who joined with no place yet, and who'd come if needed (issue #605): the leaders place them.
  const placedIds = new Set(lineup.filter((place) => place.status !== "DECLINED").map((place) => place.userId));
  const unplaced = members.filter((member) => !member.away && member.answer === "AVAILABLE" && !member.waiting && !placedIds.has(member.userId));
  const backups = members.filter((member) => !member.away && member.answer === "IF_NEEDED" && !placedIds.has(member.userId));
  const wishText = (member: MemberEventAnswer) => (member.wishes ?? []).map((key) => partLabel(partOf(parts, key))).join(", ");
  const statusWord = { PENDING: t("teamCalendar.lineupPending"), ACCEPTED: t("teamCalendar.lineupAccepted"), DECLINED: t("teamCalendar.lineupDeclined") } as const;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl" data-testid="lineup-dialog">
        <DialogHeader>
          <DialogTitle>{t("teamCalendar.lineup")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{title}</p>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">{t("teamCalendar.lineupDescription")}</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={withoutAsking} onChange={(event) => setWithoutAsking(event.target.checked)} data-testid="lineup-without-asking" />
          {t("teamCalendar.placeWithoutAsking")}
        </label>
        <ul className="flex max-h-[60vh] flex-col divide-y overflow-y-auto">
          {parts.map((part) => {
            const key = partKey(part);
            const placed = lineup.filter((place) => place.partKey === key);
            const on = new Set(placed.map((place) => place.userId));
            const order = (member: MemberEventAnswer) => ANSWER_ORDER.indexOf(member.away ? "UNAVAILABLE" : member.answer);
            const candidates = members.filter((member) => !on.has(member.userId)).sort((a, b) => order(a) - order(b) || a.displayName.localeCompare(b.displayName));
            const covering = candidates.filter((member) => coversPart(member, part));
            const others = part.part || part.position ? candidates.filter((member) => !coversPart(member, part)) : [];
            const filled = placed.filter((place) => place.status !== "DECLINED").length;
            return (
              <li key={key} className="flex flex-col gap-1.5 py-2.5" data-lineup-part={key}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-medium">{partLabel(part)}</span>
                  <span className={cn("text-xs tabular-nums", filled < part.count ? "text-warning" : "text-muted-foreground")}>
                    {filled}/{part.count}
                  </span>
                </div>
                {placed.length === 0 ? <p className="text-xs text-muted-foreground">{t("teamCalendar.lineupNobody")}</p> : null}
                {placed.map((place) => {
                  const Icon = STATUS_ICON[place.status];
                  return (
                    <div key={place.id} className={cn("flex flex-wrap items-center gap-2 text-sm", place.status === "DECLINED" && "text-muted-foreground line-through")} data-place={place.userId} data-status={place.status}>
                      <Icon className="size-3.5" aria-label={statusWord[place.status]} />
                      <span>{place.displayName}</span>
                      {place.guestEmail ? (
                        <a className="text-xs text-muted-foreground hover:underline" href={`mailto:${place.guestEmail}`} data-testid="lineup-guest-email">
                          {place.guestEmail}
                        </a>
                      ) : null}
                      {place.guestEmail ? <SpeakerLinkButton teamId={teamId} eventId={eventId} date={date} place={place} onSent={onChanged} /> : null}
                      {place.guest ? (
                        <Badge variant="outline" data-guest={place.guest}>
                          {place.guest === "external" ? t("teamCalendar.externalBadge") : t("teamCalendar.guestBadge")}
                        </Badge>
                      ) : null}
                      {place.guest !== "external" ? <span className="text-xs text-muted-foreground">{statusWord[place.status]}</span> : null}
                      {conflictsOf(place).map(({ conflict, word }) => (
                        <Badge key={conflict} variant="warning" data-conflict={conflict}>
                          <AlertTriangle />
                          {word}
                        </Badge>
                      ))}
                      {place.swap ? (
                        <Badge variant="warning" data-testid="lineup-swap-asked">
                          <ArrowLeftRight />
                          {t("teamCalendar.swapAsked")}
                        </Badge>
                      ) : null}
                      {place.note ? <span className="text-xs text-muted-foreground italic">"{place.note}"</span> : null}
                      {place.volunteered && place.status === "PENDING" ? (
                        // An offer that waits for an admin (issue #559): confirmed here, declined with the cross.
                        <Button size="sm" variant="outline" className="h-7" onClick={() => void run(() => api.confirmTeamEventOffer(teamId, eventId, date, place.id))} data-testid="lineup-confirm-offer">
                          <Check />
                          {t("teamCalendar.confirmOffer")}
                        </Button>
                      ) : null}
                      <button
                        type="button"
                        className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label={t("teamCalendar.lineupRemove", { name: place.displayName, part: partLabel(part) })}
                        onClick={() => void run(() => api.unassignTeamEventPart(teamId, eventId, date, place.id))}
                        data-testid="lineup-remove"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  );
                })}
                {naming?.part === key ? (
                  <div className="flex max-w-md flex-wrap gap-2">
                    <Input
                      autoFocus
                      className="h-8 w-40 text-xs"
                      value={naming.name}
                      maxLength={80}
                      placeholder={t("teamCalendar.lineupOutsideName")}
                      onChange={(event) => setNaming({ ...naming, name: event.target.value })}
                      data-testid="lineup-outside-name"
                    />
                    {/* Someone without an account comes with an email, to reach them (issues #523, #520). */}
                    <Input
                        type="email"
                        className="h-8 w-48 text-xs"
                        value={naming.email}
                        maxLength={320}
                        placeholder={t("teamCalendar.lineupOutsideEmail")}
                        onChange={(event) => setNaming({ ...naming, email: event.target.value })}
                        data-testid="lineup-outside-email"
                      />
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={!naming.name.trim() || !/^\S+@\S+\.\S+$/.test(naming.email.trim())}
                      onClick={() => {
                        const guestName = naming.name.trim();
                        const guestEmail = naming.email.trim();
                        setNaming(null);
                        void run(() => api.assignTeamEventPart(teamId, eventId, date, { guestName, guestEmail, part: key }));
                      }}
                      data-testid="lineup-outside-add"
                    >
                      {t("teamCalendar.partAdd")}
                    </Button>
                  </div>
                ) : null}
                <NativeSelect
                  value=""
                  aria-label={`${partLabel(part)} - ${t("teamCalendar.lineupAdd")}`}
                  className="h-8 max-w-xs text-xs"
                  onChange={(event) => {
                    const userId = event.target.value;
                    if (userId === "__outside") setNaming({ part: key, name: "", email: "" });
                    else if (userId) {
                      const name = members.find((member) => member.userId === userId)?.displayName ?? people.find((person) => person.id === userId)?.displayName ?? "";
                      void run(() => clash.put(key, name, (anyway) => api.assignTeamEventPart(teamId, eventId, date, { userId, part: key, ...(withoutAsking && { accepted: true }), ...anyway })));
                    }
                  }}
                  data-testid="lineup-add"
                >
                  <option value="">{t("teamCalendar.lineupAdd")}</option>
                  <optgroup label={part.part ? t("teamCalendar.candidatesCover") : t("teamCalendar.candidatesOthers")}>
                    {covering.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.displayName} · {answerWord(member)}
                      </option>
                    ))}
                  </optgroup>
                  {others.length > 0 ? (
                    <optgroup label={t("teamCalendar.candidatesOthers")}>
                      {others.map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.displayName} · {answerWord(member)}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {/* Hosting is never a guest's (issue #520). */}
                  {!membersOnly(key) && people.some((person) => !memberIds.has(person.id) && !on.has(person.id)) ? (
                    <optgroup label={t("teamCalendar.lineupPeople")}>
                      {people
                        .filter((person) => !memberIds.has(person.id) && !on.has(person.id))
                        .map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.displayName}
                          </option>
                        ))}
                    </optgroup>
                  ) : null}
                  {!membersOnly(key) ? <option value="__outside">{t("teamCalendar.lineupOutside")}</option> : null}
                </NativeSelect>
                {clash.refused?.at === key ? <ClashWarning refused={clash.refused} onAnyway={(work) => void run(work)} onCancel={clash.clear} /> : null}
              </li>
            );
          })}
        </ul>
        {unplaced.length > 0 || backups.length > 0 ? (
          <div className="flex flex-col gap-1.5 border-t pt-2.5 text-sm" data-testid="lineup-unplaced">
            {unplaced.length > 0 ? (
              <p>
                <span className="font-medium">{t("eventTeams.noPositionYet")}</span>{" "}
                {unplaced.map((member, index) => (
                  <span key={member.userId} data-unplaced={member.userId}>
                    {index > 0 ? ", " : ""}
                    {member.displayName}
                    {wishText(member) ? <span className="text-xs text-muted-foreground"> ({wishText(member)})</span> : null}
                  </span>
                ))}
              </p>
            ) : null}
            {backups.length > 0 ? (
              <p className="text-muted-foreground">
                <span className="font-medium">{t("teamCalendar.answerIfNeeded")}:</span> {backups.map((member) => member.displayName).join(", ")}
              </p>
            ) : null}
          </div>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("teamCalendar.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
