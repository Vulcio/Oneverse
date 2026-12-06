import { addDays, ApiError, type DateRehearsals, type RehearsalOnDate } from "@oneverse/core";
import { Check, Clock, DoorOpen, House, MapPin, Pencil, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";
import { usePlanning } from "../host";
import { LocationField, useLocations } from "./locations";

/**
 * An event date's rehearsals (issue #635), on its page and its set's: each
 * one's day, time, place and note; Coming / Can't come for those
 * on the line-up, and who replied; Plan, Change and Cancel for the date's
 * leaders and the team's admins. Nothing for a team that doesn't rehearse.
 */
export function RehearsalsCard({ eventId, date, refreshKey }: { eventId: string; date: string; refreshKey?: unknown }) {
  const { api } = usePlanning();
  const [data, setData] = useState<DateRehearsals | null>(null);
  useEffect(() => {
    let current = true;
    api.getDateRehearsals(eventId, date).then(
      (found) => current && setData(found),
      // A team that doesn't rehearse, or a date one doesn't see: nothing to show.
      (error: unknown) => {
        if (current && error instanceof ApiError && (error.status === 404 || error.status === 403)) setData(null);
      },
    );
    return () => {
      current = false;
    };
  }, [eventId, date, refreshKey]);
  return data ? <RehearsalsBlock data={data} onChanged={setData} /> : null;
}

/** The rehearsals of the dates a set was made for (issue #635), on the set's page. */
export function SetRehearsals({ setlistId }: { setlistId: string }) {
  const { api } = usePlanning();
  const [blocks, setBlocks] = useState<DateRehearsals[]>([]);
  useEffect(() => {
    let current = true;
    api.getSetRehearsals(setlistId).then(
      (found) => current && setBlocks(found),
      () => current && setBlocks([]),
    );
    return () => {
      current = false;
    };
  }, [setlistId]);
  return (
    <>
      {blocks.map((block, index) => (
        <RehearsalsBlock key={`${block.eventId}/${block.date}`} data={block} showTeam={blocks.length > 1} onChanged={(next) => setBlocks((all) => all.map((one, at) => (at === index ? next : one)))} />
      ))}
    </>
  );
}

const noon = (value: string) => new Date(`${value}T12:00:00Z`);

function RehearsalsBlock({ data, showTeam, onChanged }: { data: DateRehearsals; showTeam?: boolean; onChanged: (next: DateRehearsals) => void }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  // The dialog: a new rehearsal (null), or one to change.
  const [editing, setEditing] = useState<RehearsalOnDate | null | undefined>(undefined);
  const day = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit", timeZone: data.timeZone });
  const when = day.format(noon(data.date));
  const forDate = t("rehearsals.forDate", { title: data.title, date: when });

  const act = useCallback(
    async (work: () => Promise<DateRehearsals>) => {
      setError(null);
      try {
        onChanged(await work());
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [onChanged],
  );

  return (
    <Card data-testid="rehearsals" data-event-id={data.eventId} data-event-date={data.date}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{showTeam ? `${t("rehearsals.title")} · ${data.teamName}` : t("rehearsals.title")}</CardTitle>
          <p className="text-sm text-muted-foreground">{forDate}</p>
        </div>
        {data.canPlan ? (
          <Button variant="outline" size="sm" onClick={() => setEditing(null)} data-testid="rehearsal-plan">
            <Plus />
            {t("rehearsals.plan")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data.rehearsals.length === 0 ? (
          <div className="text-sm text-muted-foreground" data-testid="rehearsals-none">
            <p>{t("rehearsals.none")}</p>
            {!data.canPlan ? <p className="text-xs">{t("rehearsals.noneHint")}</p> : null}
          </div>
        ) : (
          <ul className="flex flex-col divide-y">
            {data.rehearsals.map((rehearsal) => (
              <li key={rehearsal.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-testid="rehearsal" data-rehearsal-id={rehearsal.id} data-cancelled={rehearsal.cancelled || undefined}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("font-medium first-letter:uppercase", rehearsal.cancelled && "line-through")} data-testid="rehearsal-when">
                        {day.format(noon(rehearsal.date))}
                      </span>
                      {rehearsal.usual ? <Badge variant="muted">{t("rehearsals.usual")}</Badge> : null}
                      {rehearsal.cancelled ? <Badge variant="outline">{t("rehearsals.cancelled")}</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock className="size-3.5" aria-hidden />
                        {time.format(new Date(rehearsal.startsAt))} – {time.format(new Date(rehearsal.endsAt))}
                      </span>
                      {rehearsal.place ? (
                        <span className="flex items-center gap-1" data-testid="rehearsal-place">
                          <MapPin className="size-3.5" aria-hidden />
                          {rehearsal.place}
                        </span>
                      ) : null}
                      {rehearsal.rooms.length ? (
                        <span className="flex items-center gap-1" data-testid="rehearsal-rooms">
                          <DoorOpen className="size-3.5" aria-hidden />
                          {rehearsal.rooms.map((room) => room.name).join(", ")}
                        </span>
                      ) : null}
                      {rehearsal.address ? (
                        <span className="flex items-center gap-1" data-testid="rehearsal-address">
                          <House className="size-3.5" aria-label={t("rehearsals.address")} />
                          {rehearsal.address}
                        </span>
                      ) : null}
                    </div>
                    {rehearsal.awaitingApproval.length ? <p className="text-xs text-muted-foreground">{t("bookings.awaiting", { names: rehearsal.awaitingApproval.join(", ") })}</p> : null}
                  </div>
                  {data.canPlan && !rehearsal.cancelled ? (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(rehearsal)} data-testid="rehearsal-change">
                        <Pencil />
                        {t("rehearsals.change")}
                      </Button>
                      <ConfirmButton
                        label={t("rehearsals.cancel")}
                        confirmLabel={t("rehearsals.cancelConfirm")}
                        busyLabel={t("rehearsals.cancelling")}
                        cancelLabel={t("rehearsals.keep")}
                        onConfirm={() => act(() => api.cancelRehearsal(data.teamId, data.eventId, data.date, rehearsal.id))}
                      />
                    </div>
                  ) : null}
                </div>
                {rehearsal.note ? <p className="text-sm whitespace-pre-line" data-testid="rehearsal-note">{rehearsal.note}</p> : null}
                {!rehearsal.cancelled && data.invited ? (
                  <div className="flex flex-wrap items-center gap-2" data-testid="rehearsal-reply">
                    <span className="text-sm text-muted-foreground">{t("rehearsals.yourReply")}</span>
                    <Button
                      size="sm"
                      variant={rehearsal.myReply === true ? "default" : "outline"}
                      aria-pressed={rehearsal.myReply === true}
                      onClick={() => act(() => api.replyToRehearsal(data.teamId, data.eventId, data.date, rehearsal.id, true))}
                      data-testid="rehearsal-coming"
                    >
                      <Check />
                      {t("rehearsals.coming")}
                    </Button>
                    <Button
                      size="sm"
                      variant={rehearsal.myReply === false ? "default" : "outline"}
                      aria-pressed={rehearsal.myReply === false}
                      onClick={() => act(() => api.replyToRehearsal(data.teamId, data.eventId, data.date, rehearsal.id, false))}
                      data-testid="rehearsal-not-coming"
                    >
                      <X />
                      {t("rehearsals.notComing")}
                    </Button>
                  </div>
                ) : null}
                {!rehearsal.cancelled ? <Replies rehearsal={rehearsal} data={data} /> : null}
              </li>
            ))}
          </ul>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
      {editing !== undefined ? (
        <RehearsalDialog
          data={data}
          rehearsal={editing}
          when={when}
          onClose={() => setEditing(undefined)}
          onSaved={(next) => {
            onChanged(next);
            setEditing(undefined);
          }}
        />
      ) : null}
    </Card>
  );
}

/** Who replied: how many, then their names. */
function Replies({ rehearsal, data }: { rehearsal: RehearsalOnDate; data: DateRehearsals }) {
  const { t } = useTranslation();
  // Those who haven't replied to this one: the invited less those who replied to it.
  const replied = new Set([...rehearsal.coming, ...rehearsal.notComing]);
  const noReply = Math.max(0, data.invitedCount - replied.size);
  if (data.invitedCount === 0 && replied.size === 0) return null;
  const waiting = data.noReply.filter((name) => !replied.has(name));
  return (
    <div className="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid="rehearsal-replies">
      <span>{t("rehearsals.replies", { coming: rehearsal.coming.length, notComing: rehearsal.notComing.length, noReply })}</span>
      {rehearsal.coming.length > 0 ? <span data-testid="rehearsal-coming-names">{t("rehearsals.comingNames", { names: rehearsal.coming.join(", ") })}</span> : null}
      {rehearsal.notComing.length > 0 ? <span>{t("rehearsals.notComingNames", { names: rehearsal.notComing.join(", ") })}</span> : null}
      {data.rehearsals.length === 1 && waiting.length > 0 ? <span>{t("rehearsals.noReplyNames", { names: waiting.join(", ") })}</span> : null}
    </div>
  );
}

/** Planning a rehearsal, or changing one: from the usual one's timing when the team has one. */
function RehearsalDialog({ data, rehearsal, when, onClose, onSaved }: { data: DateRehearsals; rehearsal: RehearsalOnDate | null; when: string; onClose: () => void; onSaved: (next: DateRehearsals) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [day, setDay] = useState(rehearsal?.date ?? addDays(data.date, -(data.usual?.daysBefore ?? 2)));
  const [start, setStart] = useState(rehearsal?.startTime ?? data.usual?.startTime ?? "19:30");
  const [minutes, setMinutes] = useState(String(rehearsal?.durationMinutes ?? data.usual?.durationMinutes ?? 90));
  const [place, setPlace] = useState(rehearsal?.place ?? "");
  const [note, setNote] = useState(rehearsal?.note ?? "");
  const [locationId, setLocationId] = useState(rehearsal?.locationId ?? "");
  // The rooms it books (issue #565): a room taken then is refused, naming who has it.
  const [roomIds, setRoomIds] = useState<string[]>(rehearsal?.rooms.map((room) => room.id) ?? []);
  // Someone's home: only the people who see the date see it.
  const [address, setAddress] = useState(rehearsal?.address ?? "");
  // The team's venues and its organisation's (issue #320).
  const locations = useLocations({ teamId: data.teamId });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { date: day, startTime: start, durationMinutes: Number(minutes), note: note.trim() };
      onSaved(
        rehearsal
          ? await api.updateRehearsal(data.teamId, data.eventId, data.date, rehearsal.id, { ...body, place: place.trim(), locationId: locationId || null, roomIds: locationId ? roomIds : [], address: address.trim() })
          : await api.planRehearsal(data.teamId, data.eventId, data.date, {
              ...body,
              ...(place.trim() && { place: place.trim() }),
              ...(locationId && { locationId, roomIds }),
              ...(address.trim() && { address: address.trim() }),
            }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="rehearsal-dialog">
        <DialogHeader>
          <DialogTitle>{rehearsal ? t("rehearsals.dialogChange") : t("rehearsals.dialogPlan")}</DialogTitle>
          <DialogDescription>
            {t("rehearsals.dialogHint", { title: data.title, date: when })}
            {rehearsal?.usual ? ` ${t("rehearsals.dialogUsualHint")}` : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          id="rehearsal-form"
          className="grid grid-cols-1 gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-[1fr_auto_auto] gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rehearsal-day">{t("rehearsals.day")}</Label>
              <Input id="rehearsal-day" type="date" value={day} min={addDays(data.date, -14)} max={data.date} required onChange={(e) => setDay(e.target.value)} data-testid="rehearsal-day" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rehearsal-start">{t("rehearsals.start")}</Label>
              <Input id="rehearsal-start" type="time" value={start} required onChange={(e) => setStart(e.target.value)} data-testid="rehearsal-start" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rehearsal-minutes">{t("rehearsals.duration")}</Label>
              <Input id="rehearsal-minutes" type="number" min={15} max={720} step={15} className="w-20" value={minutes} required onChange={(e) => setMinutes(e.target.value)} data-testid="rehearsal-minutes" />
            </div>
          </div>
          <LocationField
            id="rehearsal-location"
            locations={locations}
            value={locationId}
            place={place}
            rooms={roomIds}
            onRooms={setRoomIds}
            onChange={(change) => {
              setLocationId(change.locationId);
              if (change.place !== undefined) setPlace(change.place);
            }}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rehearsal-place">{t("rehearsals.place")}</Label>
            <Input id="rehearsal-place" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} data-testid="rehearsal-place-input" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rehearsal-address">{t("rehearsals.address")}</Label>
            <Input id="rehearsal-address" value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} placeholder={t("rehearsals.addressPlaceholder")} data-testid="rehearsal-address-input" />
            <p className="text-xs text-muted-foreground">{t("rehearsals.addressHint")}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rehearsal-note">{t("rehearsals.note")}</Label>
            <Textarea id="rehearsal-note" value={note} maxLength={1000} rows={2} placeholder={t("rehearsals.notePlaceholder")} onChange={(e) => setNote(e.target.value)} data-testid="rehearsal-note-input" />
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("rehearsals.close")}
          </Button>
          <Button type="submit" form="rehearsal-form" disabled={busy} data-testid="rehearsal-save">
            {busy ? t("rehearsals.saving") : t("rehearsals.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A team's "Rehearsals" (issue #635), for its admins on its calendar: on, its dates' leaders plan rehearsals. Saved at once. */
export function RehearsalsSetting({ teamId, onSaved }: { teamId: string; onSaved: () => Promise<void> }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api.getTeamCalendarSettings(teamId).then((settings) => setOn(settings.rehearsals), () => {});
  }, [teamId]);
  if (on === null) return null;
  return (
    <label className="flex items-start gap-3 border-t pt-4">
      <input
        type="checkbox"
        className="mt-1 size-4"
        checked={on}
        disabled={busy}
        onChange={(e) => {
          const next = e.target.checked;
          setBusy(true);
          void api
            .updateTeamCalendarSettings(teamId, { rehearsals: next })
            .then(async (settings) => {
              setOn(settings.rehearsals);
              await onSaved();
            })
            .finally(() => setBusy(false));
        }}
        data-testid="calendar-rehearsals"
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{t("rehearsals.setting")}</span>
        <span className="text-xs text-muted-foreground">{t("rehearsals.settingHelp")}</span>
        {on ? <span className="text-xs text-muted-foreground">{t("rehearsals.usualHint")}</span> : null}
      </span>
    </label>
  );
}
