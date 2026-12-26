import { EVENT_LEADERS_MAX, EVENT_PEOPLE_MAX, EVENT_TEAM_DEFAULTS, INSTRUMENTS, leadingWaits, partKey, teamsClash, withTeamsClash, type CustomInstrument, type EventPart, type EventTeam, type TeamPosition } from "@oneverse/core";
import type { TFunction } from "i18next";
import { Check, ChevronDown, ChevronUp, Minus, Plus, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { usePlanning } from "../host";

/**
 * A team on an event as its editor holds it (issue #605): its leaders and
 * people, the positions asked of it, its call time (minutes before, blank:
 * none), whether it edits the dates' sets, and the event's teams that clash
 * with it (issue #949).
 */
export type TeamOnEvent = EventTeam & { teamId: string; parts: EventPart[]; call: string; editsSet: boolean; clashesWith: string[] };

/** A team the editor can show: its name and looks, its positions, and whether it plays music (instruments offered). */
export type EventTeamInfo = { id: string; name: string; color?: string | null; avatarUrl?: string | null; positions: readonly TeamPosition[]; usesSongverse?: boolean };

/** A team just added (issue #605): from the type when it names it, else one leader and one person. */
export function newTeamOnEvent(teamId: string, from?: Partial<TeamOnEvent> | null): TeamOnEvent {
  return { ...EVENT_TEAM_DEFAULTS, parts: [], call: "", editsSet: true, clashesWith: [], ...from, teamId };
}

/** The team's numbers as the API takes them. */
export function eventTeamBody(team: EventTeam): EventTeam {
  return { leaders: team.leaders, leadSupervised: team.leadSupervised, joinSupervised: team.joinSupervised, peopleMin: team.peopleMin, peopleMax: team.peopleMax, required: team.required, takesGuests: team.takesGuests };
}

/** A position asked of a team (issue #605): open to its members, who offer for it. `openTo`: the team, or "own" on a team's own type. */
export function teamPartBody(part: EventPart, openTo: string): EventPart {
  const base = part.position ? { position: part.position, count: part.count } : part.part ? { part: part.part, count: part.count } : { name: part.name!, count: part.count };
  // One open to other teams already (made before issue #605) stays so.
  return { ...base, ...(part.required && { required: true }), openTo: part.openTo?.length ? part.openTo : [openTo] };
}

/**
 * The teams an event needs (issue #605), one line each: closed, a summary
 * that reads like a sentence ("1 leader ✓ · 5–8 people · Drums, Bass");
 * open (one at a time), its leaders and whether an admin confirms them, the
 * people it needs at least and at most, the positions asked of it, and its
 * options. Used by team events, organisations' events and event types.
 */
export function EventTeamsSection({
  teams,
  onChange,
  infoOf,
  addable = [],
  removable = true,
  showEditsSet,
  showCall = true,
  customInstruments,
  partLabel,
  hint,
}: {
  teams: TeamOnEvent[];
  onChange: (teams: TeamOnEvent[]) => void;
  infoOf: (teamId: string) => EventTeamInfo | undefined;
  /** Teams that can be added; none, no "Add a team". */
  addable?: readonly EventTeamInfo[];
  removable?: boolean;
  showEditsSet: boolean;
  showCall?: boolean;
  customInstruments: readonly CustomInstrument[];
  partLabel: (part: EventPart) => string;
  hint?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(teams.length === 1 ? teams[0]!.teamId : null);
  const choices = addable.filter((one) => !teams.some((team) => team.teamId === one.id));
  const change = (teamId: string, changes: Partial<TeamOnEvent>) => onChange(teams.map((team) => (team.teamId === teamId ? { ...team, ...changes } : team)));

  return (
    <div className="col-span-2 flex flex-col gap-2" data-testid="event-teams">
      <div>
        <Label>{t("eventTeams.title")}</Label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <ul className="flex flex-col divide-y rounded-md border">
        {teams.map((team) => (
          <TeamLine
            key={team.teamId}
            team={team}
            info={infoOf(team.teamId)}
            open={open === team.teamId}
            onToggle={() => setOpen(open === team.teamId ? null : team.teamId)}
            onChange={(changes) => change(team.teamId, changes)}
            onRemove={removable ? () => onChange(teams.filter((one) => one.teamId !== team.teamId).map((one) => ({ ...one, clashesWith: one.clashesWith.filter((id) => id !== team.teamId) }))) : null}
            others={teams.filter((one) => one.teamId !== team.teamId).map((one) => ({ id: one.teamId, name: infoOf(one.teamId)?.name ?? "?", clash: teamsClash(team, one) }))}
            onClash={(other, clash) => onChange(withTeamsClash(teams, team.teamId, other, clash))}
            showEditsSet={showEditsSet}
            showCall={showCall}
            customInstruments={customInstruments}
            partLabel={partLabel}
          />
        ))}
        {teams.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">{t("eventTeams.none")}</li> : null}
      </ul>
      {choices.length > 0 ? (
        <NativeSelect
          value=""
          aria-label={t("eventTeams.add")}
          onChange={(e) => {
            const id = e.target.value;
            if (!id) return;
            onChange([...teams, newTeamOnEvent(id, { editsSet: infoOf(id)?.usesSongverse !== false })]);
            setOpen(id);
          }}
          data-testid="event-team-add"
        >
          <option value="">{t("eventTeams.add")}</option>
          {choices.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </NativeSelect>
      ) : null}
    </div>
  );
}

/** "1 leader ✓ · 5–8 people · Drums, Bass ×2": a team on an event at a glance (✓: an admin confirms its leaders). */
export function useTeamSummary(partLabel: (part: EventPart) => string, showEditsSet: boolean) {
  const { t } = useTranslation();
  return (team: Pick<TeamOnEvent, keyof EventTeam | "parts" | "editsSet">) => {
    const bits = [team.leaders === 0 ? t("eventTeams.noLeaders") : `${t("eventTeams.leadersCount", { count: team.leaders })}${leadingWaits(team) ? " ✓" : ""}`];
    const people = peopleText(team, t);
    if (people) bits.push(people);
    if (team.joinSupervised) bits.push(t("eventTeams.joinWaits"));
    if (team.parts.length > 0) bits.push(team.parts.map((part) => (part.count > 1 ? `${partLabel(part)} ×${part.count}` : partLabel(part))).join(", "));
    if (team.takesGuests) bits.push(t("eventTeams.guestsToo"));
    if (showEditsSet && team.editsSet && team.leaders > 0) bits.push(t("eventTeams.editsSet"));
    return bits.join(" · ");
  };
}

/** The people a team needs, in words: "5–8 people", "5+ people", "up to 8 people"; empty when neither is said. */
export function peopleText(team: Pick<EventTeam, "peopleMin" | "peopleMax">, t: TFunction): string {
  const min = team.peopleMin ?? 0;
  if (team.peopleMax !== null && min > 0 && min !== team.peopleMax) return t("eventTeams.peopleRange", { min, max: team.peopleMax });
  if (team.peopleMax !== null && min === team.peopleMax) return t("eventTeams.peopleCount", { count: min });
  if (team.peopleMax !== null) return t("eventTeams.peopleUpTo", { count: team.peopleMax });
  if (min > 0) return t("eventTeams.peopleAtLeast", { count: min });
  return "";
}

function TeamLine({
  team,
  info,
  open,
  onToggle,
  onChange,
  onRemove,
  others,
  onClash,
  showEditsSet,
  showCall,
  customInstruments,
  partLabel,
}: {
  team: TeamOnEvent;
  info: EventTeamInfo | undefined;
  open: boolean;
  onToggle: () => void;
  onChange: (changes: Partial<TeamOnEvent>) => void;
  onRemove: (() => void) | null;
  /** The event's other teams, and whether each clashes with this one (issue #949). */
  others: { id: string; name: string; clash: boolean }[];
  onClash: (teamId: string, clash: boolean) => void;
  showEditsSet: boolean;
  showCall: boolean;
  customInstruments: readonly CustomInstrument[];
  partLabel: (part: EventPart) => string;
}) {
  const { t } = useTranslation();
  const summary = useTeamSummary(partLabel, showEditsSet);
  const name = info?.name ?? "?";
  const clashing = others.filter((other) => other.clash).map((other) => other.name);
  const id = `event-team-${team.teamId}`;
  // People includes its leaders: the min follows them up.
  const setLeaders = (leaders: number) => onChange({ leaders, ...(team.peopleMin !== null && team.peopleMin < leaders ? { peopleMin: leaders } : {}), ...(team.peopleMax !== null && team.peopleMax < leaders ? { peopleMax: leaders } : {}) });

  return (
    <li data-testid="event-team" data-team={name}>
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left" aria-expanded={open} onClick={onToggle} data-testid="event-team-toggle">
        <EntityAvatar name={name} color={info?.color ?? null} avatarUrl={info?.avatarUrl ?? null} size={20} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2 text-sm font-medium">
            <span className="truncate">{name}</span>
            {team.required ? (
              <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                {t("eventTeams.required")}
              </Badge>
            ) : null}
          </span>
          {!open ? (
            <span className="truncate text-xs text-muted-foreground" data-testid="event-team-summary">
              {[summary(team), ...(clashing.length > 0 ? [t("eventTeams.clashesSummary", { teams: clashing.join(", ") })] : [])].join(" · ")}
            </span>
          ) : null}
        </span>
        {open ? <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
      </button>
      {open ? (
        <div className="flex flex-col gap-3 px-3 pb-3">
          <div className="grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted-foreground">{t("eventTeams.leaders")}</span>
            <div className="flex flex-wrap items-center gap-3">
              <Stepper value={team.leaders} min={0} max={EVENT_LEADERS_MAX} label={t("eventTeams.leaders")} onChange={(value) => setLeaders(value ?? 0)} testId="event-team-leaders" />
              <label className={cn("flex items-center gap-1.5 text-sm", team.leaders === 0 && "opacity-50")}>
                <input type="checkbox" className="size-4" disabled={team.leaders === 0 || team.joinSupervised} checked={leadingWaits(team) && team.leaders > 0} onChange={(e) => onChange({ leadSupervised: e.target.checked })} data-testid="event-team-supervised" />
                {t("eventTeams.supervised")}
              </label>
            </div>
            <span className="text-sm text-muted-foreground">{t("eventTeams.people")}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Stepper value={team.peopleMin} min={team.leaders} max={team.peopleMax ?? EVENT_PEOPLE_MAX} label={t("eventTeams.peopleMin")} empty onChange={(peopleMin) => onChange({ peopleMin })} testId="event-team-people-min" />
              <span className="text-sm text-muted-foreground">{t("eventTeams.to")}</span>
              <Stepper value={team.peopleMax} min={Math.max(team.leaders, team.peopleMin ?? 0, 1)} max={EVENT_PEOPLE_MAX} label={t("eventTeams.peopleMax")} empty onChange={(peopleMax) => onChange({ peopleMax })} testId="event-team-people-max" />
            </div>
            <span className="col-start-2 -mt-1 text-xs text-muted-foreground">{t("eventTeams.peopleHint")}</span>
            {/* Joining waits (issue #788); leading then waits for an admin too, so Supervised is ticked with it. */}
            <div className="col-start-2 flex flex-col gap-0.5">
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" className="size-4" checked={team.joinSupervised} onChange={(e) => onChange({ joinSupervised: e.target.checked })} data-testid="event-team-join-supervised" />
                {t("eventTeams.joinSupervised")}
              </label>
              {team.joinSupervised ? <span className="text-xs text-muted-foreground">{t("eventTeams.joinSupervisedHint")}</span> : null}
            </div>
          </div>
          <PositionsField team={team} info={info} customInstruments={customInstruments} partLabel={partLabel} onChange={(parts) => onChange({ parts })} />
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className="size-4" checked={team.required} onChange={(e) => onChange({ required: e.target.checked })} data-testid="event-team-required" />
              {t("eventTeams.required")}
            </label>
            {showEditsSet ? (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-4" checked={team.editsSet} onChange={(e) => onChange({ editsSet: e.target.checked })} data-testid="event-team-edits-set" />
                {t("eventTeams.leadersEditSet")}
              </label>
            ) : null}
            <label className={cn("flex items-center gap-1.5", team.leaders === 0 && "opacity-50")}>
              <input type="checkbox" className="size-4" disabled={team.leaders === 0} checked={team.takesGuests && team.leaders > 0} onChange={(e) => onChange({ takesGuests: e.target.checked })} data-testid="event-team-guests" />
              {t("eventTeams.takesGuests")}
            </label>
          </div>
          {/* Teams one person can't serve in as well that day (issue #949). */}
          {others.length > 0 ? (
            <div className="flex flex-col gap-1.5" role="group" aria-label={t("eventTeams.clashesWith")} data-testid="event-team-clashes">
              <span className="text-sm text-muted-foreground">{t("eventTeams.clashesWith")}</span>
              <div className="flex flex-wrap gap-1.5">
                {others.map((other) => (
                  <button
                    key={other.id}
                    type="button"
                    aria-pressed={other.clash}
                    onClick={() => onClash(other.id, !other.clash)}
                    className={cn("flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors [&_svg]:size-3", other.clash ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}
                    data-clash-team={other.name}
                  >
                    {other.clash ? <Check aria-hidden /> : null}
                    {other.name}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">{t("eventTeams.clashesHint")}</span>
            </div>
          ) : null}
          {showCall ? (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-call`} className="text-xs font-normal text-muted-foreground">
                {t("teamCalendar.callMinutes")}
              </Label>
              <Input id={`${id}-call`} type="number" min={1} max={480} className="h-8 w-20" value={team.call} placeholder="—" onChange={(e) => onChange({ call: e.target.value })} data-testid="event-team-call" />
            </div>
          ) : null}
          {onRemove ? (
            <div>
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onRemove} data-testid="event-team-remove">
                {t("eventTeams.remove")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** − 5 +: a small number, from `min` to `max`; `empty`, it can also be left unsaid (−  below its min). */
export function Stepper({ value, min, max, label, onChange, empty = false, testId }: { value: number | null; min: number; max: number; label: string; onChange: (value: number | null) => void; empty?: boolean; testId?: string }) {
  const down = () => {
    if (value === null) return;
    if (value <= min) {
      if (empty) onChange(null);
      return;
    }
    onChange(value - 1);
  };
  const up = () => onChange(value === null ? Math.max(min, 1) : Math.min(max, value + 1));
  return (
    <span className="inline-flex items-center rounded-md border" data-testid={testId}>
      <button type="button" className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-40" aria-label={`${label} −`} disabled={value === null || (!empty && value <= min)} onClick={down}>
        <Minus className="size-3.5" />
      </button>
      <span className="min-w-7 text-center text-sm tabular-nums" aria-label={label} data-testid={testId ? `${testId}-value` : undefined}>
        {value ?? "—"}
      </span>
      <button type="button" className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-40" aria-label={`${label} +`} disabled={value !== null && value >= max} onClick={up}>
        <Plus className="size-3.5" />
      </button>
    </span>
  );
}

/**
 * The positions asked of a team (issue #605), as chips with how many: a
 * team that plays music asks for instruments too; any team for its own
 * positions, and its admins make a new one here.
 */
function PositionsField({ team, info, customInstruments, partLabel, onChange }: { team: TeamOnEvent; info: EventTeamInfo | undefined; customInstruments: readonly CustomInstrument[]; partLabel: (part: EventPart) => string; onChange: (parts: EventPart[]) => void }) {
  const { t } = useTranslation();
  const { api } = usePlanning();
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<TeamPosition[]>([]);
  const positions = [...(info?.positions ?? []), ...made.filter((one) => !info?.positions.some((known) => known.id === one.id))];
  const taken = new Set(team.parts.map((part) => partKey(part)));
  const add = (part: EventPart) => !taken.has(partKey(part)) && onChange([...team.parts, part]);
  const count = (index: number, by: number) => onChange(team.parts.flatMap((part, at) => (at !== index ? [part] : part.count + by < 1 ? [] : [{ ...part, count: Math.min(20, part.count + by) }])));
  const music = info?.usesSongverse !== false;
  const instruments = music ? [...INSTRUMENTS, ...customInstruments.map((one) => one.id)].filter((key) => !taken.has(key)) : [];
  const newPosition = async (name: string) => {
    setError(null);
    try {
      const position = await api.createTeamPosition(team.teamId, name);
      setMade((list) => [...list, position]);
      add({ position: position.id, name: position.name, count: 1 });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-1.5" data-testid="event-team-positions">
      <span className="text-sm text-muted-foreground">{t("eventTeams.positions")}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {team.parts.map((part, index) => (
          <span key={partKey(part)} className="inline-flex items-center gap-0.5 rounded-full border bg-muted/50 py-0.5 pr-1 pl-2.5 text-xs" data-part={partKey(part)}>
            {partLabel(part)}
            {part.count > 1 ? <span className="tabular-nums text-muted-foreground">×{part.count}</span> : null}
            <button type="button" className="ml-1 rounded-full p-0.5 text-muted-foreground hover:text-foreground" aria-label={`${partLabel(part)} +`} onClick={() => count(index, 1)}>
              <Plus className="size-3" />
            </button>
            <button type="button" className="rounded-full p-0.5 text-muted-foreground hover:text-foreground" aria-label={part.count > 1 ? `${partLabel(part)} −` : t("teamCalendar.partRemove", { part: partLabel(part) })} onClick={() => count(index, -1)}>
              {part.count > 1 ? <Minus className="size-3" /> : <X className="size-3" />}
            </button>
          </span>
        ))}
        {naming === null ? (
          <NativeSelect
            compact
            value=""
            aria-label={t("eventTeams.askFor")}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "__new") setNaming("");
              else if (value.startsWith("position:")) {
                const position = positions.find((one) => `position:${one.id}` === value);
                add({ position: value.slice(9), name: position?.name, count: 1 });
              } else if (value) add({ part: value, count: 1 });
            }}
            data-testid="event-team-ask"
          >
            <option value="">{t("eventTeams.askFor")}</option>
            {positions.some((one) => !taken.has(`position:${one.id}`)) ? (
              <optgroup label={t("teamCalendar.partPositions")}>
                {positions
                  .filter((one) => !taken.has(`position:${one.id}`))
                  .map((one) => (
                    <option key={one.id} value={`position:${one.id}`}>
                      {one.name}
                    </option>
                  ))}
              </optgroup>
            ) : null}
            {instruments.length > 0 ? (
              <optgroup label={t("teamCalendar.partInstruments")}>
                {instruments.map((key) => (
                  <option key={key} value={key}>
                    {partLabel({ part: key, count: 1 })}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <option value="__new">{t("eventTeams.newPosition")}</option>
          </NativeSelect>
        ) : (
          <span className="flex items-center gap-1.5">
            <Input
              autoFocus
              className="h-8 w-40"
              value={naming}
              maxLength={60}
              placeholder={t("eventTeams.newPositionPlaceholder")}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (naming.trim()) void newPosition(naming.trim());
                  setNaming(null);
                } else if (e.key === "Escape") setNaming(null);
              }}
              data-testid="event-team-new-position"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!naming.trim()}
              onClick={() => {
                void newPosition(naming.trim());
                setNaming(null);
              }}
              data-testid="event-team-new-position-add"
            >
              {t("teamCalendar.partAdd")}
            </Button>
          </span>
        )}
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
