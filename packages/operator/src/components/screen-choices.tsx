import type { ScreenSummary } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import type { ScreenBorrowing } from "../host";

/**
 * The screens this person may put a set on, each with what it shows now,
 * put on this set for an hour or a few, then back to what it showed by
 * itself (issues #480, #786): the operator's Borrow a screen, and Show on a
 * screen on the set's page and in Live. A screen someone else presents on
 * asks once more before it's taken over.
 */
export function ScreenChoices({ setId, borrowing, action, defaultHours = 3, onShown, className }: { setId: string; borrowing: ScreenBorrowing; /** The button's words. */ action: string; defaultHours?: number; onShown?: (screen: ScreenSummary) => void; className?: string }) {
  const { t, i18n } = useTranslation();
  const [screens, setScreens] = useState<ScreenSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState(defaultHours);
  const [busy, setBusy] = useState<string | null>(null);
  /** The screen someone else presents on, waiting for a yes. */
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    borrowing
      .list()
      .then((list) => live && setScreens(list))
      .catch(() => live && setError(t("screens.operator.borrow.notAllowed")));
    return () => {
      live = false;
    };
  }, [borrowing, t]);
  const setName = (screen: ScreenSummary) => screen.setlist?.name ?? t("screens.operator.borrow.aSet");
  const showsNow = (screen: ScreenSummary) => screen.setlistId === setId && !!screen.online && !screen.standby;
  const shows = (screen: ScreenSummary) =>
    showsNow(screen)
      ? t("screens.operator.borrow.thisSet")
      : screen.standby
        ? t("screens.otherPairing")
        : screen.borrowed
          ? t("screens.operator.borrow.borrowedBy", { name: screen.borrowed.by, setName: setName(screen) })
          : screen.setMode === "LOCATION" && screen.location
            ? t("screens.operator.borrow.atLocation", { location: screen.location.name })
            : screen.setMode === "DAY"
              ? t("screens.operator.borrow.daysSet")
              : screen.setlist
                ? setName(screen)
                : t("screens.operator.borrow.noSet");
  const borrow = async (screen: ScreenSummary, takeOver: boolean) => {
    setBusy(screen.id);
    setError(null);
    try {
      await borrowing.borrow(screen.id, hours, takeOver);
      setAsking(null);
      onShown?.(screen);
    } catch (err) {
      if ((err as { code?: string }).code === "SCREEN_BUSY") setAsking(screen.id);
      else setError(t("screens.operator.borrow.failed"));
    } finally {
      setBusy(null);
    }
  };
  const until = new Date(Date.now() + hours * 3600_000).toLocaleTimeString(i18n.language, { timeStyle: "short" });
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label className="flex items-center justify-between gap-2 text-sm">
        <span>{t("screens.operator.borrow.for")}</span>
        <NativeSelect compact value={String(hours)} onChange={(event) => setHours(Number(event.target.value))} data-testid="operator-borrow-hours">
          {[1, 3, 6, 12].map((one) => (
            <option key={one} value={one}>
              {t("screens.operator.borrow.hours", { count: one })}
            </option>
          ))}
        </NativeSelect>
      </label>
      <p className="text-xs text-muted-foreground">{t("screens.operator.borrow.until", { time: until })}</p>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {screens === null && !error ? <p className="text-sm text-muted-foreground">{t("screens.operator.connecting")}</p> : null}
      {screens?.length === 0 ? <p className="text-sm text-muted-foreground">{t("screens.operator.borrow.none")}</p> : null}
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {screens?.map((screen) => (
          <li key={screen.id} className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5" data-testid="operator-borrow-screen" data-screen={screen.id}>
            <span className={cn("size-2 shrink-0 rounded-full", screen.online || screen.standby ? "bg-emerald-500" : "bg-muted-foreground/40")} role="img" aria-label={screen.online || screen.standby ? t("screens.operator.borrow.online") : t("screens.operator.notConnected")} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{screen.name}</span>
              <span className="block truncate text-xs text-muted-foreground" data-testid="operator-borrow-shows">
                {shows(screen)}
              </span>
            </span>
            {showsNow(screen) || asking === screen.id ? null : (
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy !== null} onClick={() => void borrow(screen, false)} data-testid="operator-borrow-go">
                {action}
              </Button>
            )}
            {asking === screen.id ? (
              <div className="flex w-full flex-wrap items-center justify-end gap-2" role="alert" data-testid="operator-borrow-busy">
                <p className="w-full text-xs">{t("screens.operator.borrow.busy")}</p>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAsking(null)}>
                  {t("screens.operator.borrow.leaveIt")}
                </Button>
                <Button size="sm" variant="destructive" className="h-7 px-2 text-xs" disabled={busy !== null} onClick={() => void borrow(screen, true)} data-testid="operator-borrow-take-over">
                  {t("screens.operator.borrow.takeOver")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
