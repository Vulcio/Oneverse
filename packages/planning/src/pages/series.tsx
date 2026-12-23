import { ApiError, type EventSeriesCandidate, type EventSeriesPage } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { CalendarPlus, Pencil } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { AppearanceCard } from "../components/appearance-card";
import { SeriesChip } from "../components/series";
import { HostLink, usePlanning } from "../host";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * A series' page (issue #612), at /series/:id in every app that shows dates:
 * what it's about, and all its events - coming, then past - each to its
 * date's page. Its owner's admins change it (name, description, colour,
 * picture), put events in it and delete it.
 */
export function SeriesPage({ seriesId }: { seriesId: string }) {
  const { api, links } = usePlanning();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [series, setSeries] = useState<EventSeriesPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(async () => {
    try {
      setSeries(await api.getSeries(seriesId));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) setMissing(true);
      else throw err;
    }
  }, [seriesId]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(errorText(err)));
  }, [load]);

  const now = Date.now();
  const coming = useMemo(() => (series?.dates ?? []).filter((one) => new Date(one.endsAt).getTime() >= now), [series]);
  const past = useMemo(() => (series?.dates ?? []).filter((one) => new Date(one.endsAt).getTime() < now).reverse(), [series]);

  if (missing) {
    return (
      <Card data-testid="series-missing">
        <CardContent className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{t("series.notFound")}</p>
          <Button variant="outline" size="sm" render={<HostLink href={links.home} />}>
            {t("teamCalendar.datePageBack")}
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!series) return error ? <FieldError>{error}</FieldError> : null;

  const ownerHref = series.organizationId ? links.organization(series.organizationId) : links.team(series.teamId!);
  const time = (zone: string) => new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone });
  const DateList = ({ dates }: { dates: EventSeriesPage["dates"] }) => (
    <ul className="flex flex-col gap-2" data-testid="series-dates">
      {dates.map((one) => {
        const body = (
          <>
            <span className="flex min-w-0 flex-col">
              <span className={one.cancelled ? "font-medium line-through" : "font-medium"}>
                {one.title}
                {one.part ? <span className="font-normal text-muted-foreground"> · {one.part}</span> : null}
              </span>
              <span className="text-xs text-muted-foreground">
                {time(one.timeZone).format(new Date(one.startsAt))}
                {one.heldBy ? ` · ${one.heldBy}` : ""}
              </span>
            </span>
            {one.cancelled ? <Badge variant="outline">{t("teamCalendar.cancelled")}</Badge> : null}
          </>
        );
        return (
          <li key={`${one.eventId ?? one.heldBy}-${one.date}`} data-testid="series-date" data-date={one.date}>
            {one.eventId ? (
              <HostLink href={links.eventDate(one.eventId, one.date)} className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/50">
                {body}
              </HostLink>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-6" data-testid="series-page" data-series-id={series.id}>
      <div className="flex flex-wrap items-center gap-4">
        <EntityAvatar name={series.name} color={series.color} avatarUrl={series.avatarUrl} size={72} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-2xl font-semibold" data-testid="series-name">
            {series.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            <HostLink href={ownerHref} className="hover:text-foreground hover:underline">
              {series.ownerName}
            </HostLink>
            {series.firstDate && series.lastDate ? ` · ${formatSetDate(series.firstDate, i18n.language)} – ${formatSetDate(series.lastDate, i18n.language)}` : ""}
            {` · ${t("series.events", { count: series.dateCount })}`}
          </p>
        </div>
        {series.canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setRenaming(true)} data-testid="series-rename">
              <Pencil />
              {t("series.rename")}
            </Button>
            <Button size="sm" onClick={() => setAdding(true)} data-testid="series-add-dates">
              <CalendarPlus />
              {t("series.addDates")}
            </Button>
          </div>
        ) : null}
      </div>
      {series.description ? <p className="text-sm whitespace-pre-line" data-testid="series-description">{series.description}</p> : null}
      {error ? <FieldError>{error}</FieldError> : null}

      <div className={series.canManage ? "grid grid-cols-1 items-start gap-6 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" : undefined}>
      <Card>
        <CardHeader>
          <CardTitle>{t("series.coming")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {coming.length === 0 ? <p className="text-sm text-muted-foreground">{t("series.noneComing")}</p> : <DateList dates={coming} />}
          {past.length > 0 ? (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowPast(!showPast)} data-testid="series-show-past">
              {showPast ? t("series.hidePast") : t("series.showPast", { count: past.length })}
            </Button>
          ) : null}
          {showPast && past.length > 0 ? <DateList dates={past} /> : null}
        </CardContent>
      </Card>

      {series.canManage ? (
        <AppearanceCard
          api={api}
          owner="series"
          id={series.id}
          name={series.name}
          color={series.color}
          avatarUrl={series.avatarUrl}
          onColor={(color) => api.updateSeries(series.id, { color })}
          description={series.description}
          onDescription={(description) => api.updateSeries(series.id, { description })}
          onChanged={load}
        />
      ) : null}
      </div>
      {series.canManage ? (
        <div className="self-start">
          <ConfirmButton
            label={t("series.delete")}
            confirmLabel={t("series.deleteConfirm")}
            busyLabel={t("series.deleting")}
            cancelLabel={t("teamCalendar.cancel")}
            onConfirm={async () => {
              await api.deleteSeries(series.id);
              await router.navigate({ to: ownerHref });
            }}
          />
        </div>
      ) : null}

      {renaming ? (
        <RenameDialog
          name={series.name}
          onClose={() => setRenaming(false)}
          onSave={async (name) => {
            await api.updateSeries(series.id, { name });
            setRenaming(false);
            await load();
          }}
        />
      ) : null}
      {adding ? (
        <AddDatesDialog
          seriesId={series.id}
          onClose={() => setAdding(false)}
          onAdded={(page) => {
            setSeries(page);
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}

function RenameDialog({ name: current, onClose, onSave }: { name: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("series.rename")}</DialogTitle>
        </DialogHeader>
        <form
          id="series-rename-form"
          className="flex flex-col gap-1.5"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            setBusy(true);
            setError(null);
            onSave(name.trim())
              .catch((err: unknown) => setError(errorText(err)))
              .finally(() => setBusy(false));
          }}
        >
          <Label htmlFor="series-rename-name">{t("series.name")}</Label>
          <Input id="series-rename-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-testid="series-rename-name" />
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
          <Button type="submit" form="series-rename-form" disabled={busy || !name.trim() || name.trim() === current} data-testid="series-rename-save">
            {t("series.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The owner's coming events to tick: any of them, not only in a row. One in another series moves to this one. */
function AddDatesDialog({ seriesId, onClose, onAdded }: { seriesId: string; onClose: () => void; onAdded: (page: EventSeriesPage) => void }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [candidates, setCandidates] = useState<EventSeriesCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.listSeriesCandidates(seriesId).then(setCandidates, (err: unknown) => setError(errorText(err)));
  }, [seriesId]);
  const key = (one: EventSeriesCandidate) => `${one.eventId}|${one.date}`;
  const time = (zone: string) => new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone });
  const offered = (candidates ?? []).filter((one) => one.series?.id !== seriesId);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="series-add-dialog">
        <DialogHeader>
          <DialogTitle>{t("series.addDates")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{t("series.addDatesHint")}</p>
        </DialogHeader>
        <form
          id="series-add-form"
          className="flex max-h-[55vh] flex-col gap-1 overflow-y-auto"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            const dates = offered.filter((one) => picked.has(key(one))).map((one) => ({ eventId: one.eventId, date: one.date }));
            setBusy(true);
            setError(null);
            api
              .addSeriesDates(seriesId, { dates })
              .then(onAdded)
              .catch((err: unknown) => setError(errorText(err)))
              .finally(() => setBusy(false));
          }}
        >
          {candidates === null ? null : offered.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("series.noCandidates")}</p>
          ) : (
            offered.slice(0, shown).map((one) => (
              <label key={key(one)} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted/50" data-testid="series-candidate" data-date={one.date}>
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  checked={picked.has(key(one))}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(key(one));
                    else next.delete(key(one));
                    setPicked(next);
                  }}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{one.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {time(one.timeZone).format(new Date(one.startsAt))} · {one.heldBy}
                  </span>
                  {one.series ? (
                    <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {t("series.nowIn")} <SeriesChip series={one.series} />
                    </span>
                  ) : null}
                </span>
              </label>
            ))
          )}
          {offered.length > shown ? (
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setShown(shown + 20)}>
              {t("teamCalendar.showMore")}
            </Button>
          ) : null}
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("teamCalendar.cancel")}
          </Button>
          <Button type="submit" form="series-add-form" disabled={busy || picked.size === 0} data-testid="series-add-save">
            {t("series.addPicked", { count: picked.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
