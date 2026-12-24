import type { DeckLink } from "@oneverse/core";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { DatePicker } from "@oneverse/ui/components/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { ShareButton } from "@oneverse/ui/components/share-button";
import { Spinner } from "@oneverse/ui/components/spinner";
import { fromDayKey, toDayKey } from "@oneverse/ui/lib/dates";
import { apiClient } from "#/lib/api-client";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a link works: a number of days from now, or as chosen. */
const DAYS = { day: 1, week: 7, month: 30 } as const;
const UNTIL = ["forever", "day", "week", "month", "date"] as const;
type Until = (typeof UNTIL)[number];

/** The end of a day chosen, on this device's clock. */
function endOf(day: string): string {
  const end = fromDayKey(day);
  end.setHours(23, 59, 59, 999);
  return end.toISOString();
}

/** When a link chosen to work `until` then stops: null, never by itself; undefined, its day isn't chosen yet. */
function lastMoment(until: Until, day: string): string | null | undefined {
  if (until === "forever") return null;
  if (until === "date") return day ? endOf(day) : undefined;
  return new Date(Date.now() + DAYS[until] * DAY_MS).toISOString();
}

/**
 * A presentation's public link (issue #905): made for as long as chosen, then
 * copied or shared from here, its last day changed (its address stays), or
 * turned off for good.
 */
export function DeckLinkDialog({ deck, onChanged, onClose }: { deck: { id: string; name: string }; /** The link was made, changed or turned off. */ onChanged?: () => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  // Undefined until it's read.
  const [link, setLink] = useState<DeckLink | null | undefined>(undefined);
  const [until, setUntil] = useState<Until>("forever");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const show = (next: DeckLink | null) => {
    setLink(next);
    setUntil(next?.expiresAt ? "date" : "forever");
    setDay(next?.expiresAt ? toDayKey(new Date(next.expiresAt)) : "");
  };
  const run = async (task: () => Promise<DeckLink | null>, changes = true) => {
    setBusy(true);
    setError(null);
    try {
      show(await task());
      if (changes) onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(async () => (await apiClient.getDeckLink(deck.id)).link, false);
    // Read once for the presentation it's open on.
  }, [deck.id]);
  const save = (nextUntil: Until, nextDay: string) => {
    const expiresAt = lastMoment(nextUntil, nextDay);
    if (expiresAt !== undefined) void run(async () => (await apiClient.saveDeckLink(deck.id, { expiresAt })).link);
  };
  // Already on, another choice is saved as it's made; otherwise with the button.
  const choose = (nextUntil: Until, nextDay: string) => {
    setUntil(nextUntil);
    setDay(nextDay);
    if (link) save(nextUntil, nextDay);
  };
  const url = link ? `${window.location.origin}/view/${link.token}` : null;
  const when = link?.expiresAt ? new Date(link.expiresAt).toLocaleString(i18n.language, { dateStyle: "long", timeStyle: "short" }) : null;
  const ended = !!link?.expiresAt && Date.parse(link.expiresAt) <= Date.now();
  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="deck-link-dialog">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.link.title")}</DialogTitle>
          <DialogDescription>{t("slidesApp.link.hint")}</DialogDescription>
        </DialogHeader>
        {link === undefined ? (
          error ? null : <Spinner label={t("common.loading")} />
        ) : (
          <>
            {url && !ended ? (
              <div className="flex flex-col gap-2">
                <Input readOnly value={url} aria-label={t("slidesApp.link.address")} onFocus={(event) => event.target.select()} data-testid="deck-link-address" />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void copy().catch(() => undefined)} data-testid="deck-link-copy">
                    {copied ? <Check /> : <Copy />}
                    {copied ? t("slidesApp.link.copied") : t("slidesApp.link.copy")}
                  </Button>
                  <ShareButton link={{ title: deck.name, url }} label={t("slidesApp.link.share")} />
                  <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })} data-testid="deck-link-open">
                    <ExternalLink />
                    {t("slidesApp.link.open")}
                  </a>
                </div>
              </div>
            ) : null}
            <Field>
              <FieldLabel htmlFor="deck-link-until">{t("slidesApp.link.until")}</FieldLabel>
              <div className="flex flex-wrap gap-2">
                <NativeSelect id="deck-link-until" value={until} disabled={busy} onChange={(event) => choose(event.target.value as Until, day)} data-testid="deck-link-until">
                  {UNTIL.map((one) => (
                    <option key={one} value={one}>
                      {t(`slidesApp.link.${one}`)}
                    </option>
                  ))}
                </NativeSelect>
                {until === "date" ? <DatePicker value={day} min={toDayKey(new Date())} disabled={busy} placeholder={t("slidesApp.link.lastDay")} onChange={(next) => choose("date", next)} testId="deck-link-day" /> : null}
              </div>
            </Field>
            {link ? (
              <>
                <p className="text-sm text-muted-foreground" role="status" data-testid="deck-link-state">
                  {ended ? t("slidesApp.link.ended", { when: when ?? "" }) : when ? t("slidesApp.link.worksUntil", { when }) : t("slidesApp.link.works")}
                </p>
                <div className="flex flex-col items-start gap-1.5 border-t pt-3" data-testid="deck-link-off">
                  <ConfirmButton
                    label={t("slidesApp.link.off")}
                    confirmLabel={t("slidesApp.link.offConfirm")}
                    busyLabel={t("slidesApp.link.offConfirm")}
                    cancelLabel={t("common.cancel")}
                    busy={busy}
                    onConfirm={() =>
                      run(async () => {
                        await apiClient.removeDeckLink(deck.id);
                        return null;
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">{t("slidesApp.link.offHint")}</p>
                </div>
              </>
            ) : (
              <Button className="self-start" disabled={busy || lastMoment(until, day) === undefined} onClick={() => save(until, day)} data-testid="deck-link-create">
                {t("slidesApp.link.create")}
              </Button>
            )}
          </>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </DialogContent>
    </Dialog>
  );
}
