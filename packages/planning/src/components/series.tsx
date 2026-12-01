import { ENTITY_COLORS, type EntityColor, type EventDateSeries, type EventSeriesList, type EventSeriesSummary, type SeriesTag } from "@oneverse/core";
import { Layers } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Textarea } from "@oneverse/ui/components/textarea";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { HostLink, usePlanning } from "../host";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A date's series (issue #612), as calendars show it: its colour or picture, its name, and the date's own part of it. */
export function SeriesChip({ series, size = "sm" }: { series: Pick<SeriesTag, "id" | "name" | "color" | "avatarUrl"> & { part?: string | null }; size?: "sm" | "md" }) {
  const { links } = usePlanning();
  return (
    <HostLink
      href={links.series(series.id)}
      className={
        size === "md"
          ? "inline-flex max-w-full items-center gap-2 rounded-full border bg-muted/50 py-1 pr-3 pl-1 text-sm font-medium hover:bg-muted"
          : "inline-flex max-w-full items-center gap-1.5 rounded-full border bg-muted/50 py-0.5 pr-2 pl-0.5 text-xs hover:bg-muted"
      }
      data-testid="series-chip"
      data-series-id={series.id}
    >
      <EntityAvatar name={series.name} color={series.color} avatarUrl={series.avatarUrl} size={size === "md" ? 22 : 16} className="rounded-full" />
      <span className="truncate">{series.name}</span>
      {series.part ? <span className="truncate font-normal text-muted-foreground">· {series.part}</span> : null}
    </HostLink>
  );
}

/** When a series runs: from its first event to its last. */
function useSpan() {
  const { t, i18n } = useTranslation();
  return (series: Pick<EventSeriesSummary, "firstDate" | "lastDate" | "dateCount">) => {
    const parts = [] as string[];
    if (series.firstDate && series.lastDate) {
      parts.push(series.firstDate === series.lastDate ? formatSetDate(series.firstDate, i18n.language) : `${formatSetDate(series.firstDate, i18n.language)} – ${formatSetDate(series.lastDate, i18n.language)}`);
    }
    parts.push(t("series.events", { count: series.dateCount }));
    return parts.join(" · ");
  };
}

/** A new series' name, description and colour; also how an admin makes one asked for. */
function SeriesFields({ idPrefix, name, setName, description, setDescription, color, setColor }: { idPrefix: string; name: string; setName: (value: string) => void; description: string; setDescription: (value: string) => void; color?: EntityColor | ""; setColor?: (value: EntityColor | "") => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>{t("series.name")}</Label>
        <Input id={`${idPrefix}-name`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t("series.namePlaceholder")} data-testid={`${idPrefix}-name`} required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-description`}>{t("series.description")}</Label>
        <Textarea id={`${idPrefix}-description`} value={description} maxLength={1000} rows={3} onChange={(e) => setDescription(e.target.value)} data-testid={`${idPrefix}-description`} />
      </div>
      {setColor ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-color`}>{t("appearance.color")}</Label>
          <NativeSelect id={`${idPrefix}-color`} value={color ?? ""} onChange={(e) => setColor(e.target.value as EntityColor | "")}>
            <option value="">{t("appearance.colorFromName")}</option>
            {ENTITY_COLORS.map((key) => (
              <option key={key} value={key}>
                {t(`appearance.colors.${key}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : null}
    </>
  );
}

/**
 * An organisation's or a team's series (issue #612): each to its page; for
 * its admins, a new one, and the ones people asked for, to make (as they
 * are, or changed) or decline. A team's list shows its organisation's too.
 */
export function SeriesCard({ owner }: { owner: { organizationId: string } | { teamId: string } }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const span = useSpan();
  const [list, setList] = useState<EventSeriesList | null>(null);
  const [showOver, setShowOver] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ownerKey = "organizationId" in owner ? owner.organizationId : owner.teamId;
  const load = useCallback(async () => {
    setList("organizationId" in owner ? await api.listOrganizationSeries(owner.organizationId) : await api.listTeamSeries(owner.teamId));
  }, [ownerKey]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(errorText(err)));
  }, [load]);
  if (!list) return error ? <FieldError>{error}</FieldError> : null;
  if (!list.canManage && list.series.length === 0) return null;
  const shown = list.series.filter((one) => showOver || !one.over);
  const overCount = list.series.filter((one) => one.over).length;

  return (
    <Card id="series" className="scroll-mt-20" data-testid="series-card">
      <CardHeader className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{t("series.title")}</CardTitle>
          <CardDescription>{t("series.cardDescription")}</CardDescription>
        </div>
        {list.canManage ? (
          <Button size="sm" onClick={() => setCreating(true)} data-testid="series-new">
            {t("series.new")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {shown.length === 0 ? <p className="text-sm text-muted-foreground">{t("series.none")}</p> : null}
        {shown.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2" data-testid="series-list">
            {shown.map((series) => (
              <li key={series.id}>
                <SeriesLink series={series} detail={span(series)} badge={"teamId" in owner && series.organizationId ? series.ownerName : null} />
              </li>
            ))}
          </ul>
        ) : null}
        {overCount > 0 ? (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowOver(!showOver)} data-testid="series-show-over">
            {showOver ? t("series.hideOver") : t("series.showOver", { count: overCount })}
          </Button>
        ) : null}
        {list.requests.length > 0 ? (
          <div className="flex flex-col gap-2" data-testid="series-requests">
            <h3 className="text-sm font-medium">{t("series.requestsTitle")}</h3>
            {list.requests.map((request) => (
              <SeriesRequestRow key={request.id} request={request} onDone={load} />
            ))}
          </div>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
      {creating ? (
        <NewSeriesDialog
          onClose={() => setCreating(false)}
          onCreate={async (data) => {
            await ("organizationId" in owner ? api.createOrganizationSeries(owner.organizationId, data) : api.createTeamSeries(owner.teamId, data));
            setCreating(false);
            await load();
          }}
        />
      ) : null}
    </Card>
  );
}

function SeriesLink({ series, detail, badge }: { series: EventSeriesSummary; detail: string; badge: string | null }) {
  const { links } = usePlanning();
  return (
    <HostLink href={links.series(series.id)} className="flex items-center gap-3 rounded-lg border p-3 hover:bg-muted/50" data-testid="series-row" data-series-id={series.id}>
      <EntityAvatar name={series.name} color={series.color} avatarUrl={series.avatarUrl} size={40} />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{series.name}</span>
          {badge ? <Badge variant="muted">{badge}</Badge> : null}
        </span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </HostLink>
  );
}

function NewSeriesDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (data: { name: string; description: string | null; color: EntityColor | null }) => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<EntityColor | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="series-new-dialog">
        <DialogHeader>
          <DialogTitle>{t("series.new")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{t("series.newHint")}</p>
        </DialogHeader>
        <form
          id="series-new-form"
          className="flex flex-col gap-4"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            setBusy(true);
            setError(null);
            onCreate({ name: name.trim(), description: description.trim() || null, color: color || null })
              .catch((err: unknown) => setError(errorText(err)))
              .finally(() => setBusy(false));
          }}
        >
          <SeriesFields idPrefix="series-new" name={name} setName={setName} description={description} setDescription={setDescription} color={color} setColor={setColor} />
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
          <Button type="submit" form="series-new-form" disabled={busy || !name.trim()} data-testid="series-new-save">
            {t("series.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A series asked for, for the admins: made as asked, changed first, or declined. */
function SeriesRequestRow({ request, onDone }: { request: EventSeriesList["requests"][number]; onDone: () => Promise<void> }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(request.name);
  const [description, setDescription] = useState(request.description ?? "");
  const [color, setColor] = useState<EntityColor | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = (accept: boolean, changed = false) => {
    setBusy(true);
    setError(null);
    api
      .decideSeriesRequest(request.id, accept ? { accept, ...(changed && { name: name.trim(), description: description.trim() || null, color: color || null }) } : { accept })
      .then(onDone)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3" data-testid="series-request">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{request.name}</span>
        <span className="text-sm text-muted-foreground">{t("series.requestedFor", { by: request.requestedBy, event: request.eventTitle, date: formatSetDate(request.date, i18n.language) })}</span>
        {request.description ? <span className="text-sm whitespace-pre-line">{request.description}</span> : null}
      </div>
      {editing ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            decide(true, true);
          }}
        >
          <SeriesFields idPrefix={`series-request-${request.id}`} name={name} setName={setName} description={description} setDescription={setDescription} color={color} setColor={setColor} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy || !name.trim()} data-testid="series-request-create-changed">
              {t("series.create")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t("teamCalendar.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => decide(true)} data-testid="series-request-create">
            {t("series.createIt")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)} data-testid="series-request-change">
            {t("series.changeThenCreate")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(false)} data-testid="series-request-decline">
            {t("series.decline")}
          </Button>
        </div>
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

/**
 * A date's series on its page (issue #612): the series it's in, and for its
 * admins and set leaders a way to choose it (or take it out), with the date's
 * own part of it. Anyone who sees the date can ask for a new series.
 */
export function DateSeries({ eventId, date, onChanged }: { eventId: string; date: string; onChanged?: () => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [state, setState] = useState<EventDateSeries | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setState(await api.getDateSeries(eventId, date)), [eventId, date]);
  useEffect(() => {
    void load().catch(() => setState(null));
  }, [load]);
  if (!state) return null;
  const changed = async () => {
    await load();
    onChanged?.();
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="event-date-series-theme">
      {state.series ? <SeriesChip series={state.series} size="md" /> : null}
      {state.canSet ? (
        <Button variant="outline" size="sm" onClick={() => setChoosing(true)} data-testid="event-date-series-choose">
          <Layers />
          {state.series ? t("series.change") : t("series.pick")}
        </Button>
      ) : null}
      {state.asked.map((one) => (
        <span key={one.id} className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="event-date-series-asked">
          {t("series.askedFor", { name: one.name })}
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void api
                .withdrawSeriesRequest(one.id)
                .then(load)
                .catch((err: unknown) => setError(errorText(err)))
            }
          >
            {t("series.takeBack")}
          </Button>
        </span>
      ))}
      {!state.canSet && state.canAsk && state.asked.length === 0 ? (
        <Button variant="ghost" size="sm" onClick={() => setAsking(true)} data-testid="event-date-series-ask">
          <Layers />
          {t("series.ask")}
        </Button>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
      {choosing ? (
        <ChooseSeriesDialog
          state={state}
          onClose={() => setChoosing(false)}
          onAsk={() => {
            setChoosing(false);
            setAsking(true);
          }}
          onSave={async (seriesId, part) => {
            setState(await api.setDateSeries(eventId, date, { seriesId, part }));
            setChoosing(false);
            onChanged?.();
          }}
        />
      ) : null}
      {asking ? (
        <AskSeriesDialog
          askedOf={state.askedOf}
          onClose={() => setAsking(false)}
          onAsk={async (data) => {
            await api.requestSeries(eventId, date, data);
            setAsking(false);
            await changed();
          }}
        />
      ) : null}
    </div>
  );
}

function ChooseSeriesDialog({ state, onClose, onSave, onAsk }: { state: EventDateSeries; onClose: () => void; onSave: (seriesId: string | null, part: string | null) => Promise<void>; onAsk: () => void }) {
  const { t } = useTranslation();
  const [seriesId, setSeriesId] = useState(state.series?.id ?? "");
  const [part, setPart] = useState(state.series?.part ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = (id: string | null) => {
    setBusy(true);
    setError(null);
    onSave(id, id ? part.trim() || null : null)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="series-choose-dialog">
        <DialogHeader>
          <DialogTitle>{t("series.pickTitle")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{t("series.pickHint")}</p>
        </DialogHeader>
        <form
          id="series-choose-form"
          className="flex flex-col gap-4"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            save(seriesId || null);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="series-choose">{t("series.title")}</Label>
            <NativeSelect id="series-choose" value={seriesId} onChange={(e) => setSeriesId(e.target.value)} data-testid="series-choose">
              <option value="">{t("series.noSeries")}</option>
              {state.options.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                  {one.teamId ? ` (${one.ownerName})` : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
          {seriesId ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="series-part">{t("series.part")}</Label>
              <Input id="series-part" value={part} maxLength={80} onChange={(e) => setPart(e.target.value)} placeholder={t("series.partPlaceholder")} data-testid="series-part" />
            </div>
          ) : null}
          <Button type="button" variant="link" className="self-start px-0" onClick={onAsk} data-testid="series-choose-ask">
            {t("series.askInstead")}
          </Button>
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
          <Button type="submit" form="series-choose-form" disabled={busy} data-testid="series-choose-save">
            {t("series.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AskSeriesDialog({ askedOf, onClose, onAsk }: { askedOf: EventDateSeries["askedOf"]; onClose: () => void; onAsk: (data: { name: string; description: string | null }) => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="series-ask-dialog">
        <DialogHeader>
          <DialogTitle>{t("series.askTitle")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{askedOf === "organization" ? t("series.askHintOrganization") : t("series.askHintTeam")}</p>
        </DialogHeader>
        <form
          id="series-ask-form"
          className="flex flex-col gap-4"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            setBusy(true);
            setError(null);
            onAsk({ name: name.trim(), description: description.trim() || null })
              .catch((err: unknown) => setError(errorText(err)))
              .finally(() => setBusy(false));
          }}
        >
          <SeriesFields idPrefix="series-ask" name={name} setName={setName} description={description} setDescription={setDescription} />
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
          <Button type="submit" form="series-ask-form" disabled={busy || !name.trim()} data-testid="series-ask-send">
            {t("series.askSend")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The series a one-off event is in (issue #612), picked in its editor: its
 * team's own and its organisation's. `current` is read for an event that
 * exists; saving calls `apply` with the event's id and date once it's saved.
 */
export function useEventSeriesField(owner: { teamId: string } | { organizationId: string }, current: { eventId: string; date: string } | null) {
  const { api } = usePlanning();
  const [options, setOptions] = useState<EventSeriesSummary[]>([]);
  const [initial, setInitial] = useState<string>("");
  const [seriesId, setSeriesId] = useState<string>("");
  const ownerKey = "teamId" in owner ? owner.teamId : owner.organizationId;
  useEffect(() => {
    void ("teamId" in owner ? api.listTeamSeries(owner.teamId) : api.listOrganizationSeries(owner.organizationId)).then((list) => setOptions(list.series.filter((one) => !one.over)), () => {});
    if (current)
      void api.getDateSeries(current.eventId, current.date).then(
        (state) => {
          setInitial(state.series?.id ?? "");
          setSeriesId(state.series?.id ?? "");
        },
        () => {},
      );
  }, [ownerKey, current?.eventId, current?.date]);
  return {
    options,
    seriesId,
    setSeriesId,
    /** After the event is saved: its date put in the series picked, or taken out. */
    apply: async (eventId: string, date: string) => {
      if (seriesId === initial) return;
      await api.setDateSeries(eventId, date, { seriesId: seriesId || null });
    },
  };
}

export function EventSeriesField({ field, id = "event-series" }: { field: ReturnType<typeof useEventSeriesField>; id?: string }) {
  const { t } = useTranslation();
  if (field.options.length === 0 && !field.seriesId) return null;
  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <Label htmlFor={id}>{t("series.title")}</Label>
      <NativeSelect id={id} value={field.seriesId} onChange={(e) => field.setSeriesId(e.target.value)} data-testid={id}>
        <option value="">{t("series.noSeries")}</option>
        {field.options.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name}
          </option>
        ))}
      </NativeSelect>
      <p className="text-xs text-muted-foreground">{t("series.fieldHint")}</p>
    </div>
  );
}
