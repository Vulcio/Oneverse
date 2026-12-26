import { ENTITY_COLOR_HEX, ENTITY_COLORS, EVENT_TYPE_SUGGESTIONS, needsFromParts, OWN_TEAM, partsForTeam, type CreateTeamEventTypeRequest, type UpdateTeamEventTypeRequest, type CustomInstrument, type EntityColor, type EventPart, type TeamEventType, type TeamPosition, type UsualSegment } from "@oneverse/core";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { usePlanning } from "../host";
import { LocationField, useLocations } from "./locations";
import { resourceChoices, ResourcesField, useResources } from "./resources";
import { DEFAULT_START, useOpenToTeams } from "./team-calendar";
import { PictureField, type ChosenPicture } from "./event-picture";
import { eventTeamBody, EventTeamsSection, newTeamOnEvent, teamPartBody, type EventTeamInfo, type TeamOnEvent } from "./event-teams";
import { DurationField } from "./duration-field";
import { UsualSegmentsField } from "./set-segments";
import { groupText } from "@oneverse/ui/lib/texts";

/**
 * Whose event types: a team's own, or (issue #528) an organisation's, which
 * all its groups pick from - `teams`, its groups, for the places it opens.
 */
export type EventTypesOwner = { teamId: string } | { organizationId: string; teams: readonly EventTeamInfo[] };

/** The API calls for the owner's types. */
function typesApi(api: ReturnType<typeof usePlanning>["api"], owner: EventTypesOwner) {
  return "teamId" in owner
    ? {
        create: (body: CreateTeamEventTypeRequest) => api.createTeamEventType(owner.teamId, body),
        update: (id: string, body: UpdateTeamEventTypeRequest) => api.updateTeamEventType(owner.teamId, id, body),
        remove: (id: string) => api.deleteTeamEventType(owner.teamId, id),
      }
    : {
        create: (body: CreateTeamEventTypeRequest) => api.createOrganizationEventType(owner.organizationId, body),
        update: (id: string, body: UpdateTeamEventTypeRequest) => api.updateOrganizationEventType(owner.organizationId, id, body),
        remove: (id: string) => api.deleteOrganizationEventType(owner.organizationId, id),
      };
}

/**
 * Event types (issue #523), for a team's admins - or an organisation's
 * (issue #528), whose types all its groups pick from: what each asks for and
 * whether its dates get a set. With none yet, the suggestions (a service with
 * its host and music leader; a worship night; a meeting without a set)
 * are a click away. A team sees its organisation's types too, kept by the
 * organisation's admins.
 */
export function EventTypesDialog({
  owner,
  types,
  makesSets,
  positions,
  customInstruments,
  partLabel,
  onChanged,
  onClose,
  inline = false,
}: {
  owner: EventTypesOwner;
  types: TeamEventType[];
  /** In the Calendar section (issue #551): on the page, not in a dialog; a type opens in one to change it. */
  inline?: boolean;
  /** The team keeps sets: whether a type gets them is asked. */
  makesSets: boolean;
  positions: readonly TeamPosition[];
  customInstruments: readonly CustomInstrument[];
  partLabel: (part: EventPart) => string;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const calls = typesApi(api, owner);
  const [editing, setEditing] = useState<TeamEventType | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The suggestions the team hasn't added yet (by name), sets-only ones left out for a group that only plans.
  const suggestions = EVENT_TYPE_SUGGESTIONS.filter((one) => makesSets || !one.withSet)
    .map((suggestion) => ({ suggestion, name: groupText(t, "teamCalendar.typeSuggestion", suggestion.key) }))
    .filter(({ name }) => !types.some((type) => type.name.toLowerCase() === name.toLowerCase()));

  const run = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const editor = editing ? (
      <EventTypeDialog
        owner={owner}
        type={editing === "new" ? null : editing}
        makesSets={makesSets}
        positions={positions}
        customInstruments={customInstruments}
        partLabel={partLabel}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await onChanged();
        }}
      />
  ) : null;
  if (editor && !inline) return editor;

  const list = (
      <>
        {suggestions.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{types.length === 0 ? t("teamCalendar.eventTypesNone") : t("teamCalendar.eventTypesMore")}</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map(({ suggestion, name }) => (
                <Button
                  key={suggestion.key}
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void run(() =>
                      calls.create({
                        name,
                        startTime: suggestion.startTime,
                        durationMinutes: suggestion.durationMinutes,
                        // An organisation's keep "the group the event is in"; a team's, the team.
                        parts: "teamId" in owner ? partsForTeam(suggestion.parts, owner.teamId) : [...suggestion.parts],
                        // Its team's leaders and people (issue #605); an organisation's picks its groups itself.
                        ...("teamId" in owner ? { teams: suggestion.teams.map((team) => ({ ...team })) } : {}),
                        withSet: suggestion.withSet,
                      }),
                    )
                  }
                  data-testid={`event-type-suggest-${suggestion.key}`}
                >
                  <Plus />
                  {t("teamCalendar.eventTypeAdd", { name })}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {types.length > 0 ? (
          <ul className="flex flex-col divide-y" aria-label={t("teamCalendar.eventTypes")}>
            {types.map((type) => (
              <li key={type.id} className="flex items-start gap-2 py-2" data-event-type={type.name}>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {type.color ? <span className="size-2.5 shrink-0 rounded-full" style={{ background: ENTITY_COLOR_HEX[type.color] }} data-color={type.color} aria-hidden /> : null}
                    <span className="text-sm font-medium">{type.name}</span>
                    {makesSets && !type.withSet ? <Badge variant="muted" data-testid="event-type-no-set">{t("teamCalendar.eventTypeNoSet")}</Badge> : null}
                    {"teamId" in owner && type.organizationId ? (
                      <Badge variant="outline" data-testid="event-type-organization">
                        {type.organizationName}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {/* The team's leaders (issue #605), then the positions it asks for. */}
                    {[
                      "teamId" in owner && type.teams?.[0] ? (type.teams[0].leaders > 0 ? t("eventTeams.leadersCount", { count: type.teams[0].leaders }) : t("eventTeams.noLeaders")) : null,
                      type.parts.length > 0 ? type.parts.map((part) => `${partLabel(part)}${part.count > 1 ? ` ×${part.count}` : ""}`).join(", ") : "teamId" in owner && type.teams?.[0] ? null : t("teamCalendar.eventTypeNoParts"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {type.eventCount > 0 ? ` · ${t("teamCalendar.eventTypeEvents", { count: type.eventCount })}` : ""}
                  </span>
                </div>
                {/* An organisation's type, in a group: its admins keep it, not the group's. */}
                {"teamId" in owner && type.organizationId ? null : (
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={t("teamCalendar.eventTypeEdit", { name: type.name })}
                    title={t("teamCalendar.eventTypeEdit", { name: type.name })}
                    onClick={() => setEditing(type)}
                    data-testid="event-type-edit"
                  >
                    <Pencil className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </>
  );
  const newButton = (
    <Button variant="outline" onClick={() => setEditing("new")} data-testid="event-type-new">
      <Plus />
      {t("teamCalendar.eventTypeNew")}
    </Button>
  );

  if (inline) {
    return (
      <Card data-testid="event-types">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="text-sm">{t("teamCalendar.eventTypes")}</CardTitle>
            <CardDescription>{t("teamCalendar.eventTypesDescription")}</CardDescription>
          </div>
          {newButton}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{list}</CardContent>
        {editor}
      </Card>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="event-types-dialog">
        <DialogHeader>
          <DialogTitle>{t("teamCalendar.eventTypes")}</DialogTitle>
          <DialogDescription>{t("teamCalendar.eventTypesDescription")}</DialogDescription>
        </DialogHeader>
        {list}
        <DialogFooter className="flex flex-wrap items-center gap-2 sm:justify-between">
          {newButton}
          <Button variant="ghost" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A type made or changed: its name, usual timing, parts and whether its dates get a set. */
function EventTypeDialog({
  owner,
  type,
  makesSets,
  positions,
  customInstruments,
  partLabel,
  onClose,
  onSaved,
}: {
  owner: EventTypesOwner;
  type: TeamEventType | null;
  makesSets: boolean;
  positions: readonly TeamPosition[];
  customInstruments: readonly CustomInstrument[];
  partLabel: (part: EventPart) => string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const calls = typesApi(api, owner);
  // A team's own type needs the team ("own"); an organisation's, its groups (issue #605).
  const teamTeams = useOpenToTeams("teamId" in owner ? owner.teamId : null);
  const [name, setName] = useState(type?.name ?? "");
  const [startTime, setStartTime] = useState(type?.startTime ?? DEFAULT_START);
  const [duration, setDuration] = useState(String(type?.durationMinutes ?? 90));
  const [call, setCall] = useState(type?.callMinutes ? String(type.callMinutes) : "");
  // The teams it needs (issue #605), each with its leaders, people and positions; a group edits the sets when the type names it (none named: those that use Songverse).
  const editsOf = (teamId: string) => ("organizationId" in owner ? ((type?.editingTeamIds ?? []).length > 0 ? type!.editingTeamIds!.includes(teamId) : owner.teams.find((one) => one.id === teamId)?.usesSongverse !== false) : true);
  const [teams, setTeams] = useState<TeamOnEvent[]>(() => {
    const parts = type?.parts ?? [];
    if ("teamId" in owner) {
      const own = type?.teams?.find((one) => one.teamId === OWN_TEAM);
      return [newTeamOnEvent(OWN_TEAM, { ...(own ? eventTeamBody(own) : type ? { leaders: 0, peopleMin: null } : {}), parts })];
    }
    return needsFromParts(parts, type?.teams ?? []).map(({ teamId, parts: asked, ...numbers }) => newTeamOnEvent(teamId, { ...numbers, parts: asked, editsSet: editsOf(teamId) }));
  });
  const [withSet, setWithSet] = useState(type?.withSet ?? true);
  const [onScreens, setOnScreens] = useState(type?.onScreens ?? false);
  // Their colour there (issue #291); "": none.
  const [color, setColor] = useState<EntityColor | "">(type?.color ?? "");
  // Their picture when they have none (issue #947), sent once the type is saved; undefined: as it was.
  const [picture, setPicture] = useState<ChosenPicture | null | undefined>(undefined);
  // A type just made whose picture couldn't be sent: saved again, it's that one.
  const [made, setMade] = useState<string | null>(null);
  // The segments its dates' sets start with (issue #887).
  const [segments, setSegments] = useState<UsualSegment[]>(type?.segments ?? []);
  // Where its events usually are (issue #559): one of the owner's locations.
  const locations = useLocations("teamId" in owner ? { teamId: owner.teamId } : { organizationId: owner.organizationId });
  const resources = useResources("teamId" in owner ? { teamId: owner.teamId } : { organizationId: owner.organizationId });
  const [locationId, setLocationId] = useState(type?.locationId ?? "");
  // Its usual rooms (issue #563).
  const [roomIds, setRoomIds] = useState<string[]>(type?.roomIds ?? []);
  // Its usual resources (issue #564).
  const [resourceUses, setResourceUses] = useState(resourceChoices(type?.resources));
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const body = { name, startTime: startTime || null, durationMinutes: duration ? Number(duration) : null, callMinutes: call ? Number(call) : null, parts: teams.flatMap((team) => team.parts.map((part) => teamPartBody(part, team.teamId === OWN_TEAM && "teamId" in owner ? owner.teamId : team.teamId))), teams: teams.map((team) => ({ teamId: team.teamId, ...eventTeamBody(team), ...("organizationId" in owner && { clashesWith: team.clashesWith }) })), withSet, onScreens, color: color || null, segments, ...("organizationId" in owner ? { editingTeamIds: teams.filter((team) => team.editsSet).map((team) => team.teamId) } : {}), ...(locationId ? { locationId, roomIds } : type?.locationId ? { locationId: null } : {}), resources: resourceUses };
    try {
      const typeId = type?.id ?? made;
      const saved = typeId ? await calls.update(typeId, body) : await calls.create(body);
      setMade(saved.id);
      if (picture !== undefined) await api.setEventTypePicture(saved.id, picture?.picture ?? null);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="event-type-dialog">
        <DialogHeader>
          <DialogTitle>{type ? t("teamCalendar.eventTypeEdit", { name: type.name }) : t("teamCalendar.eventTypeNew")}</DialogTitle>
          {type && type.eventCount > 0 ? <DialogDescription>{t("teamCalendar.eventTypeSavedHint")}</DialogDescription> : null}
        </DialogHeader>
        <form
          id="event-type-form"
          className="grid grid-cols-2 gap-3"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            void save();
          }}
        >
          <div className="col-span-2 flex flex-col gap-1.5">
            <Label htmlFor="event-type-name">{t("teamCalendar.eventTypeName")}</Label>
            <Input id="event-type-name" value={name} maxLength={120} required placeholder={t("teamCalendar.eventTypeNamePlaceholder")} onChange={(e) => setName(e.target.value)} data-testid="event-type-name" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-type-time">{t("teamCalendar.startTime")}</Label>
            <Input id="event-type-time" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </div>
          <DurationField id="event-type-duration" value={duration} onChange={setDuration} startTime={startTime} />
          <div className="col-span-2 flex flex-col gap-1.5">
            <Label htmlFor="event-type-call">{t("teamCalendar.callMinutes")}</Label>
            <Input id="event-type-call" type="number" min={1} max={480} value={call} placeholder="—" onChange={(e) => setCall(e.target.value)} />
          </div>
          <LocationField id="event-type-location" locations={locations} value={locationId} place="" rooms={roomIds} onRooms={setRoomIds} onChange={(change) => setLocationId(change.locationId)} />
          <ResourcesField resources={resources} value={resourceUses} onChange={setResourceUses} />
          {makesSets ? <WithSetField id="event-type-with-set" checked={withSet} onChange={setWithSet} /> : null}
          {makesSets && withSet ? <UsualSegmentsField value={segments} teams={"teamId" in owner ? teamTeams : owner.teams} onChange={setSegments} /> : null}
          <OnScreensField id="event-type-on-screens" checked={onScreens} onChange={setOnScreens} />
          <div className="col-span-2 flex flex-col gap-1.5">
            <Label htmlFor="event-type-color">{t("teamCalendar.typeColor")}</Label>
            <div className="flex items-center gap-2">
              <span className="size-5 shrink-0 rounded-full border" style={color ? { background: ENTITY_COLOR_HEX[color], borderColor: "transparent" } : undefined} aria-hidden />
              <NativeSelect id="event-type-color" value={color} onChange={(e) => setColor(e.target.value as EntityColor | "")} data-testid="event-type-color">
                <option value="">{t("teamCalendar.typeColorNone")}</option>
                {ENTITY_COLORS.map((key) => (
                  <option key={key} value={key}>
                    {t(`appearance.colors.${key}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <p className="text-xs text-muted-foreground">{t("teamCalendar.typeColorHint")}</p>
          </div>
          <div className="col-span-2 flex flex-col gap-1.5">
            <p className="text-sm font-medium">{t("teamCalendar.picture.title")}</p>
            <PictureField api={api} shown={picture === undefined ? (type?.picture?.small ?? null) : (picture?.shown ?? null)} busy={busy} {...("teamId" in owner ? { teamId: owner.teamId } : { organizationId: owner.organizationId })} onChoose={setPicture} onRemove={() => setPicture(null)} />
            <p className="text-xs text-muted-foreground">{t("teamCalendar.picture.typeHint")}</p>
          </div>
          {/* The teams it needs (issue #605), as an event's. */}
          <EventTeamsSection
            teams={teams}
            onChange={setTeams}
            infoOf={(teamId) => ("teamId" in owner ? { id: teamId, name: teamTeams.find((one) => one.id === owner.teamId)?.name ?? "", positions } : owner.teams.find((one) => one.id === teamId))}
            addable={"organizationId" in owner ? owner.teams : []}
            removable={"organizationId" in owner}
            showEditsSet={makesSets && withSet && "organizationId" in owner}
            showCall={false}
            customInstruments={customInstruments}
            partLabel={partLabel}
          />
        </form>
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter className="flex flex-wrap items-center gap-2 sm:justify-between">
          {type ? (
            <div className="flex flex-col gap-1">
              <ConfirmButton
                label={t("teamCalendar.eventTypeDelete")}
                confirmLabel={t("teamCalendar.eventTypeConfirmDelete")}
                busyLabel={t("teamCalendar.deleting")}
                cancelLabel={t("teamCalendar.cancel")}
                busy={deleting}
                onConfirm={async () => {
                  setDeleting(true);
                  await calls.remove(type.id);
                  await onSaved();
                }}
              />
              {type.eventCount > 0 ? <span className="text-xs text-muted-foreground">{t("teamCalendar.eventTypeDeleteHint")}</span> : null}
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("teamCalendar.cancel")}
            </Button>
            <Button type="submit" form="event-type-form" disabled={busy} data-testid="event-type-save">
              {busy ? t("teamCalendar.saving") : t("teamCalendar.eventTypeSave")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Whether an event's or a type's dates get a set (issue #523). */
export function WithSetField({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="col-span-2 flex flex-col gap-1">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">
        <input id={id} type="checkbox" className="size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={id} />
        {t("teamCalendar.withSet")}
      </label>
      <p className="text-xs text-muted-foreground">{t("teamCalendar.withSetHint")}</p>
    </div>
  );
}

/** Whether a calendar on a slide (issue #650) or a screen (issue #291) may show an event, or a type's events from now on. */
export function OnScreensField({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="col-span-2 flex flex-col gap-1">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">
        <input id={id} type="checkbox" className="size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={id} />
        {t("teamCalendar.onScreens")}
      </label>
      <p className="text-xs text-muted-foreground">{t("teamCalendar.onScreensHint")}</p>
    </div>
  );
}
