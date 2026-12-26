import type { ApiClient, EventDatePicture } from "@oneverse/core";
import { ImagePlus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { usePlanning } from "../host";
import { PHOTO_ACCEPT, photoFile } from "../photo-file";
import { MediaPicker } from "./media-picker";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** What was chosen: a photo to send, or one of Media's by its id; `shown`, where it's seen meanwhile. */
export interface ChosenPicture {
  picture: Blob | string;
  shown: string;
}

/** An event's or a type's picture (issue #947): seen small, chosen from the device or from Media, or removed. */
export function PictureField({ api, shown, busy = false, teamId, organizationId, onChoose, onRemove }: { api: ApiClient; shown: string | null; busy?: boolean; /** Whose Media is looked in first. */ teamId?: string | null; organizationId?: string | null; onChoose: (chosen: ChosenPicture) => void; onRemove?: () => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const take = async (file: File) => {
    setError(null);
    try {
      const photo = await photoFile(file);
      if (photo) onChoose({ picture: photo, shown: URL.createObjectURL(photo) });
      else setError(t("teamCalendar.picture.notImage"));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <div className="flex flex-col gap-2" data-testid="picture-field">
      <div className="flex flex-wrap items-center gap-3">
        {shown ? <img src={shown} alt="" className="h-20 w-32 rounded-md bg-muted object-contain" data-testid="picture-shown" /> : null}
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept={PHOTO_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void take(file);
            }}
            data-testid="picture-file"
          />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()} data-testid="picture-choose">
            {t("teamCalendar.picture.choose")}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPicking(true)} data-testid="picture-from-media">
            {t("media.picker.button")}
          </Button>
          {shown && onRemove ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove} data-testid="picture-remove">
              {t("teamCalendar.picture.remove")}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <FieldError>{error}</FieldError> : null}
      {picking ? (
        <Dialog open onOpenChange={(open) => !open && setPicking(false)}>
          <DialogContent className="sm:max-w-3xl" data-testid="picture-media-dialog">
            <DialogHeader>
              <DialogTitle>{t("media.picker.title")}</DialogTitle>
            </DialogHeader>
            <MediaPicker
              api={api}
              kind="picture"
              files
              teamId={teamId}
              organizationId={organizationId}
              onPick={([item]) => {
                setPicking(false);
                if (item) onChoose({ picture: item.id, shown: item.preview ?? item.url ?? "" });
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

/** A date's picture on its page (issue #947), and for the event's admins the way to change it: this date's, or every date's. */
export function DatePicture({ eventId, date }: { eventId: string; date: string }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [state, setState] = useState<EventDatePicture | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => setState(await api.getDatePicture(eventId, date)), [api, eventId, date]);
  useEffect(() => {
    // An older API has none.
    void load().catch(() => setState(null));
  }, [load]);
  if (!state || (!state.picture && !state.canSet)) return null;
  return (
    <div className="flex flex-col items-start gap-2" data-testid="event-date-picture" data-from={state.from ?? undefined}>
      {state.picture ? <img src={state.picture.large} alt="" className="max-h-72 max-w-full rounded-lg" /> : null}
      {state.canSet ? (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="event-date-picture-change">
          <ImagePlus />
          {state.picture ? t("teamCalendar.picture.change") : t("teamCalendar.picture.add")}
        </Button>
      ) : null}
      {open ? <DatePictureDialog eventId={eventId} date={date} state={state} onChanged={setState} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function DatePictureDialog({ eventId, date, state, onChanged, onClose }: { eventId: string; date: string; state: EventDatePicture; onChanged: (state: EventDatePicture) => void; onClose: () => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [whole, setWhole] = useState(!state.date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = whole ? state.event : state.date;
  const instead = !own && state.from && state.from !== "date" ? state.from : null;
  const set = async (picture: Blob | string | null) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await api.setDatePicture(eventId, date, picture, whole));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="event-picture-dialog">
        <DialogHeader>
          <DialogTitle>{t("teamCalendar.picture.title")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{t("teamCalendar.picture.hint")}</p>
        </DialogHeader>
        {state.repeats || state.date ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("teamCalendar.picture.whose")}
            <NativeSelect value={whole ? "whole" : "date"} disabled={busy} onChange={(event) => setWhole(event.target.value === "whole")} data-testid="event-picture-whose">
              <option value="whole">{t("teamCalendar.picture.whole")}</option>
              <option value="date">{t("teamCalendar.picture.date")}</option>
            </NativeSelect>
          </label>
        ) : null}
        <PictureField api={api} shown={own?.small ?? null} busy={busy} teamId={state.teamId} organizationId={state.organizationId} onChoose={({ picture }) => void set(picture)} onRemove={() => void set(null)} />
        {instead ? (
          <p className="text-sm text-muted-foreground" data-testid="event-picture-instead">
            {t(`teamCalendar.picture.instead.${instead}`)}
          </p>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button type="button" onClick={onClose} data-testid="event-picture-done">
            {t("teamCalendar.picture.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
