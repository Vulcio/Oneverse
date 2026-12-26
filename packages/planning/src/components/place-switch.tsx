import { notificationDate, type EventPart, type LineupPlace, type SwitchOption } from "@oneverse/core";
import { ArrowLeftRight, Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { usePlanning } from "../host";

/** Which place on which date it's about. */
type Of = { teamId: string; eventId: string; date: string };

/**
 * Offering one's place to one person (issue #950): who could take it, then
 * one of their own dates in return, or nothing. Only they are told.
 */
export function SwitchDialog({ of, place, partLabel, onClose, onSent }: { of: Of; place: LineupPlace; partLabel: (part: EventPart) => string; onClose: () => void; onSent: () => Promise<void> }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [options, setOptions] = useState<SwitchOption[] | null>(null);
  const [userId, setUserId] = useState("");
  // Their place taken in return, "" for none.
  const [inReturn, setInReturn] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failed = (err: unknown) => setError(err instanceof Error ? err.message : String(err));
  useEffect(() => {
    void api.listTeamEventSwitchOptions(of.teamId, of.eventId, of.date, place.id).then(setOptions, (err: unknown) => {
      setOptions([]);
      failed(err);
    });
  }, [api, of.teamId, of.eventId, of.date, place.id]);
  const person = options?.find((one) => one.userId === userId);
  const pick = (next: string) => {
    setUserId(next);
    setInReturn(options?.find((one) => one.userId === next)?.places[0]?.assignmentId ?? "");
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.offerTeamEventSwitch(of.teamId, of.eventId, of.date, place.id, { userId, ...(inReturn && { forAssignmentId: inReturn }), ...(note.trim() && { note: note.trim() }) });
      await onSent();
      onClose();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };
  const choice = (value: string, label: string) => (
    <label key={value} className="flex items-start gap-2 text-sm">
      <input type="radio" name="switch-return" className="mt-0.5 size-4" checked={inReturn === value} onChange={() => setInReturn(value)} data-testid="switch-return" data-return={value} />
      <span>{label}</span>
    </label>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="switch-dialog">
        <DialogHeader>
          <DialogTitle>{t("placeSwitch.title")}</DialogTitle>
          <DialogDescription>{t("placeSwitch.description")}</DialogDescription>
        </DialogHeader>
        {options && options.length === 0 && !error ? <p className="text-sm text-muted-foreground">{t("placeSwitch.nobody")}</p> : null}
        {options && options.length > 0 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="switch-person">{t("placeSwitch.person")}</Label>
              <NativeSelect id="switch-person" value={userId} onChange={(event) => pick(event.target.value)} data-testid="switch-person">
                <option value="">{t("placeSwitch.pick")}</option>
                {options.map((one) => (
                  <option key={one.userId} value={one.userId}>
                    {one.displayName}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {person ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">{t("placeSwitch.inReturn")}</legend>
                {person.places.map((one) => choice(one.assignmentId, `${notificationDate(one.date, i18n.language)} · ${one.title} · ${partLabel(one.part)}`))}
                {choice("", t("placeSwitch.nothing"))}
              </fieldset>
            ) : null}
            {person ? <Input value={note} maxLength={300} placeholder={t("placeSwitch.note")} aria-label={t("placeSwitch.note")} onChange={(event) => setNote(event.target.value)} data-testid="switch-note" /> : null}
          </div>
        ) : null}
        <FieldError>{error}</FieldError>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("teamCalendar.swapCancel")}
          </Button>
          <Button disabled={busy || !person} onClick={() => void send()} data-testid="switch-send">
            {t("placeSwitch.send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A place someone offers the viewer (issue #950): for which of theirs, if any, to accept or decline. */
export function SwitchOffer({ of, place, part, onAnswered }: { of: Of; place: LineupPlace; part: string; onAnswered: () => Promise<void> }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = place.switch?.for;
  const answer = async (accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.answerTeamEventSwitch(of.teamId, of.eventId, of.date, place.id, accept);
      await onAnswered();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="switch-offer">
      <span className="flex items-center gap-1.5 font-medium">
        <ArrowLeftRight className="size-4 shrink-0" />
        {back ? t("placeSwitch.offersFor", { name: place.displayName, part, date: notificationDate(back.date, i18n.language) }) : t("placeSwitch.offers", { name: place.displayName, part })}
      </span>
      <Button size="sm" className="h-7" disabled={busy} onClick={() => void answer(true)} data-testid="switch-accept">
        <Check />
        {t("teamCalendar.accept")}
      </Button>
      <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void answer(false)} data-testid="switch-decline">
        <X />
        {t("teamCalendar.decline")}
      </Button>
      {place.switch?.note ? <span className="text-xs text-muted-foreground italic">"{place.switch.note}"</span> : null}
      <FieldError className="basis-full">{error}</FieldError>
    </div>
  );
}
