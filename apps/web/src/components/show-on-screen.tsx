import type { ScreenSummary } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { MonitorCheck, MonitorUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { ScreenChoices } from "@oneverse/operator/components/screen-choices";
import { screenBorrowing } from "@oneverse/operator/lib/api-host";
import { apiClient } from "#/lib/api-client";

/** A set put on a screen lasts the day: a rehearsal, then the service. */
const SHOWN_HOURS = 12;

/**
 * Show on a screen (issue #786): the screens this person may use, each put
 * on this set with one tap - a screen paired several times then shows their
 * pairing - and the way to pair one more.
 */
export function ShowOnScreenDialog({ setId, open, onOpenChange }: { setId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<ScreenSummary | null>(null);
  const borrowing = useMemo(() => screenBorrowing(apiClient, setId, true), [setId]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setShown(null);
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="show-on-screen">
        <DialogHeader>
          <DialogTitle>{t("screens.showOn.title")}</DialogTitle>
          <DialogDescription>{t("screens.showOn.description")}</DialogDescription>
        </DialogHeader>
        {shown ? (
          <p className="flex items-center gap-2 text-sm" role="status" data-testid="show-on-screen-done">
            <MonitorCheck className="size-5 shrink-0 text-primary" aria-hidden />
            {t(shown.online || shown.standby ? "screens.showOn.done" : "screens.showOn.doneLater", { name: shown.name })}
          </p>
        ) : null}
        {/* Listed again once one shows the set. */}
        <ScreenChoices key={shown?.id ?? ""} setId={setId} borrowing={borrowing} action={t("screens.showOn.go")} defaultHours={SHOWN_HOURS} onShown={setShown} />
        <Button variant="ghost" size="sm" className="self-start" render={<Link to="/screens" search={{ setlistId: setId }} />} data-testid="show-on-screen-pair">
          <MonitorUp />
          {t("screens.showOn.pair")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** The set page's button. */
export function ShowOnScreenButton({ setId }: { setId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="set-show-on-screen">
        <MonitorUp />
        {t("screens.showOn.title")}
      </Button>
      <ShowOnScreenDialog setId={setId} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** The present controls' link, in Live. */
export function ShowOnScreenLink({ setId }: { setId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:underline" data-testid="present-add-screen">
        <MonitorUp className="size-3.5" />
        {t("screens.showOn.title")}
      </button>
      <ShowOnScreenDialog setId={setId} open={open} onOpenChange={setOpen} />
    </>
  );
}
