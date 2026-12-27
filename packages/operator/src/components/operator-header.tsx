import { Crown, Keyboard, MonitorUp, PanelsTopLeft, Search, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Kbd } from "@oneverse/ui/components/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { cn } from "@oneverse/ui/lib/utils";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { useLive, useOperatorHost } from "../host";
import { useConsole } from "../lib/console";
import { changeOperatorDisplay, OPERATOR_MODES, OPERATOR_PANELS, useOperatorDisplay } from "../lib/display-options";
import { OPERATOR_KEYS } from "../lib/keys";
import { DisplayMenu } from "./operator-slides";
import { PhoneSharingButton } from "./phone-sharing";

/** The set's name, and its date when that's not its name already. */
export function SetName({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const { set } = useConsole().copy;
  return (
    <div className={cn("min-w-0", className)}>
      <h1 className="truncate text-base leading-tight font-semibold" data-testid="operator-set-name">
        {setlistTitle(set, t, i18n.language)}
      </h1>
      {set.name && !set.fromEvent && set.eventDate ? <p className="truncate text-xs text-muted-foreground">{formatSetDate(set.eventDate, i18n.language, "long")}</p> : null}
    </div>
  );
}

/**
 * The console's top line (issue #1025): the way back and the set, who runs
 * the screens, how many are on, and Simple or Advanced; Advanced adds the
 * search, its panels and the keyboard's keys.
 */
export function HeaderBar({ back, narrow, onFind, onScreens }: { back?: ReactNode; narrow: boolean; onFind: () => void; onScreens: () => void }) {
  const { t, i18n } = useTranslation();
  const { copy, unplanned, advanced } = useConsole();
  const { phones } = useOperatorHost();
  const { ready, canOperate } = useLive();
  return (
    <header className="flex shrink-0 items-center gap-2 border-b bg-card px-3 py-2" data-testid="operator-header">
      {back}
      <SetName className={cn("shrink", narrow ? "max-w-40" : "max-w-64")} />
      {advanced && unplanned.finding && ready ? (
        <Button variant="outline" className={cn("ml-2 justify-start font-normal text-muted-foreground", narrow ? "size-9 px-0 justify-center" : "min-w-40 max-w-md flex-1")} onClick={onFind} aria-label={t("screens.operator.find.title")} data-testid="operator-find">
          <Search />
          {narrow ? null : (
            <>
              <span className="truncate">{t("screens.operator.find.title")}</span>
              <Kbd className="ml-auto">Ctrl K</Kbd>
            </>
          )}
        </Button>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {advanced && !narrow ? <ShortcutsHelp /> : null}
        {canOperate ? <DisplayMenu /> : null}
        {phones ? <PhoneSharingButton sharing={phones} title={setlistTitle(copy.set, t, i18n.language)} compact /> : null}
        {canOperate && advanced ? <PanelsMenu narrow={narrow} /> : null}
        {canOperate ? <WhoButton narrow={narrow} /> : null}
        <ScreensButton narrow={narrow} onOpen={onScreens} />
        {canOperate ? <ModeSwitch /> : null}
      </div>
    </header>
  );
}

/** Simple or Advanced, on this device (issue #1025): the screens never change with it. */
export function ModeSwitch() {
  const { t } = useTranslation();
  const { mode } = useOperatorDisplay();
  return (
    <div className="flex rounded-lg border bg-muted/50 p-0.5" role="group" aria-label={t("screens.operator.mode")}>
      {OPERATOR_MODES.map((one) => (
        <Button key={one} size="sm" variant={mode === one ? "default" : "ghost"} aria-pressed={mode === one} onClick={() => changeOperatorDisplay({ mode: one })} data-testid={`operator-mode-${one}`}>
          {t(`screens.operator.modes.${one}`)}
        </Button>
      ))}
    </div>
  );
}

/** What Advanced keeps open on the page. */
function PanelsMenu({ narrow }: { narrow: boolean }) {
  const { t } = useTranslation();
  const { panels } = useOperatorDisplay();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" className={cn(narrow && "size-9 px-0")} title={t("screens.operator.panels.button")} data-testid="operator-panels" />}>
        <PanelsTopLeft />
        <span className={cn(narrow && "sr-only")}>{t("screens.operator.panels.button")}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2">
        <p className="text-xs text-muted-foreground">{t("screens.operator.panels.hint")}</p>
        {OPERATOR_PANELS.map((panel) => (
          <label key={panel} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={panels[panel]} onChange={(event) => changeOperatorDisplay({ panels: { ...panels, [panel]: event.target.checked } })} data-testid={`operator-panel-${panel}`} />
            {t(`screens.operator.panels.${panel}`)}
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Who runs the screens, in a few words. */
function useWho(): string {
  const { t } = useTranslation();
  const { session, screensMine, leading } = useLive();
  const screens = session?.screens ?? null;
  if (screensMine) return screens?.exclusive ? t("screens.operator.who.onlyYou") : !session || leading ? t("screens.operator.who.you") : t("screens.operator.who.youAnd", { name: session.leader.name });
  if (screens) return screens.name;
  return leading ? t("screens.operator.who.you") : (session?.leader.name ?? t("screens.operator.who.nobody"));
}

/**
 * Who runs the screens (issue #275): the leader, or this operator - shared
 * with the leader's Live or alone - and the whole lead, one press away.
 */
export function WhoControl() {
  const { t } = useTranslation();
  const { session, screensMine: mine, leading, canLead } = useLive();
  const { takeScreens, lead } = useOperatorHost();
  const screens = session?.screens ?? null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {mine
          ? t(screens?.exclusive ? "screens.operator.youRunAlone" : "screens.operator.youRunShared")
          : screens
            ? t(screens.online === false ? "screens.operator.otherRunsOffline" : "screens.operator.otherRuns", { name: screens.name })
            : session
              ? t("screens.operator.leaderRuns", { name: session.leader.name })
              : t("screens.operator.nobodyRuns")}
        {leading ? <span className="ml-1 text-muted-foreground">{t("screens.operator.youLead")}.</span> : null}
      </p>
      <div className="flex flex-wrap gap-2">
        {mine ? (
          <>
            <Button size="sm" variant="outline" onClick={() => takeScreens(screens?.exclusive ? "shared" : "exclusive")} data-testid="operator-control-switch">
              {screens?.exclusive ? t("screens.operator.share") : t("screens.operator.runAlone")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => takeScreens(null)} data-testid="operator-control-release">
              {t("screens.operator.giveBack")}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" onClick={() => takeScreens("shared")} data-testid="operator-take-shared">
              <MonitorUp />
              {t("screens.operator.takeShared")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => takeScreens("exclusive")} data-testid="operator-take-exclusive">
              {t("screens.operator.takeAlone")}
            </Button>
          </>
        )}
        {!leading && canLead && lead ? (
          <Button size="sm" variant="ghost" onClick={lead} title={t("screens.operator.fullControlHint")} data-testid="operator-take-lead">
            <Crown />
            {t("screens.operator.fullControl")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function WhoButton({ narrow = false }: { narrow?: boolean }) {
  const { t } = useTranslation();
  const { session, screensMine } = useLive();
  const who = useWho();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" className={cn("max-w-52", narrow && "size-9 px-0")} title={t("screens.operator.who.title")} aria-label={`${t("screens.operator.who.title")}: ${who}`} data-testid="operator-control" data-control={screensMine ? (session?.screens?.exclusive ? "exclusive" : "shared") : "none"} />}>
        <Users />
        <span className={cn("truncate", narrow && "sr-only")}>{who}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80" data-testid="operator-control-menu">
        <WhoControl />
      </PopoverContent>
    </Popover>
  );
}

/** How many screens follow, and which are missing (issue #358): the Screens panel a press away. */
export function ScreensButton({ narrow = false, onOpen }: { narrow?: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  const { sending } = useLive();
  const { screens } = useConsole();
  const on = screens.filter((screen) => screen.connected).length;
  const missing = screens.filter((screen) => !screen.connected);
  return (
    <Button variant="outline" className={cn(missing.length > 0 && "border-amber-500/60")} onClick={onOpen} title={missing.map((screen) => t("screens.operator.state.missing", { name: screen.name })).join(", ") || undefined} data-testid="operator-state-screens" data-count={on}>
      <span className={cn("size-2 shrink-0 rounded-full", missing.length ? "bg-amber-500" : on ? "bg-emerald-500" : "bg-muted-foreground/40")} aria-hidden />
      {on ? t("screens.operator.state.on", { count: on }) : t("screens.operator.state.noScreens")}
      {missing.length ? (
        <span className={cn("max-w-44 truncate text-xs font-normal text-amber-700 dark:text-amber-400", narrow && "sr-only")} data-testid="operator-state-missing">
          {missing.length === 1 ? t("screens.operator.state.missing", { name: missing[0]!.name }) : t("screens.operator.state.missingMore", { count: missing.length })}
        </span>
      ) : null}
      {sending ? (
        <span className="sr-only" data-testid="operator-state-sending">
          {t("screens.operator.state.sending")}
        </span>
      ) : null}
    </Button>
  );
}

/** The keys, listed (issue #277). */
function ShortcutsHelp() {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={t("screens.operator.keys.heading")} title={t("screens.operator.keys.heading")} data-testid="operator-keys" />}>
        <Keyboard />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80" data-testid="operator-keys-list">
        <p className="mb-2 text-sm font-semibold">{t("screens.operator.keys.heading")}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
          {OPERATOR_KEYS.map((one) => (
            <div key={one.id} className="contents">
              <dt className="flex flex-wrap gap-1">
                {one.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </dt>
              <dd className="text-muted-foreground">{t(`screens.operator.keys.${one.id}`)}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
