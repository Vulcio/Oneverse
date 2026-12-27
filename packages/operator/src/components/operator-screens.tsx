import { readSyncLayers, SCREEN_SWITCHABLE_LAYERS, type ScreenSwitchableLayer, type SyncStageCommand } from "@oneverse/core";
import { ChevronDown, CornerUpLeft, Eraser, MonitorUp, Eye, EyeOff, Image, Layers2, LayoutGrid, MonitorOff, Presentation, RotateCcw, SquareDashed, TvMinimal, Type, Undo2, Video, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive, useOperatorHost } from "../host";
import { useConsole, type SetScreen } from "../lib/console";
import { changeOperatorDisplay, useOperatorDisplay } from "../lib/display-options";
import { ScreenChoices } from "./screen-choices";
import { StagePicture } from "./operator-program";
import { TemplateButton } from "./operator-templates";

/** Each layer's icon (issue #358), top first: the bars name them in a tooltip rather than in words. */
const LAYER_ICONS: Record<ScreenSwitchableLayer, LucideIcon> = { masks: SquareDashed, overlays: Layers2, content: Type, media: Image, video: Video };
const LAYERS_TOP_FIRST = [...SCREEN_SWITCHABLE_LAYERS].reverse();

/**
 * Screens & layers (issues #275, #287, #358, #1025), the sidebar's Screens
 * panel, or on the page itself in Advanced: the layers of every screen in one
 * bar, then each screen of the set as it draws the set now - its template, to
 * change, the slide, its layers - in a grid or one at a time, with its own
 * bar. The pictures can be hidden, for a bar per screen alone.
 */
export function ScreensView() {
  const { t } = useTranslation();
  const display = useOperatorDisplay();
  const { copy, screens, send, onScreensChanged } = useConsole();
  const [picked, setPicked] = useState<string | null>(null);
  const one = screens.find((screen) => screen.id === picked) ?? screens.find((screen) => screen.connected) ?? screens[0] ?? null;
  const shown = display.previews ? (display.screens === "tabs" && one ? [one] : screens) : screens;

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={t("screens.operator.screensView.title")} data-testid="operator-screens-view" data-view={display.previews ? display.screens : "off"}>
      <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-2">
        <span className="text-xs font-semibold text-muted-foreground">{t("screens.operator.allScreens")}</span>
        <LayerBar send={send} />
      </div>
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-semibold">{t("screens.operator.screensView.title")}</h3>
        <span className="text-xs text-muted-foreground">{t("screens.operator.screensView.count", { count: screens.filter((screen) => screen.connected).length })}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <BorrowScreen setId={copy.set.id} onBorrowed={onScreensChanged} />
          {display.previews ? (
            <>
              <IconToggle icon={LayoutGrid} label={t("screens.operator.screensView.grid")} on={display.screens === "grid"} onClick={() => changeOperatorDisplay({ screens: "grid" })} testid="operator-screens-grid" />
              <IconToggle icon={TvMinimal} label={t("screens.operator.screensView.tabs")} on={display.screens === "tabs"} onClick={() => changeOperatorDisplay({ screens: "tabs" })} testid="operator-screens-tabs" />
            </>
          ) : null}
          <IconToggle icon={display.previews ? Eye : EyeOff} label={t(display.previews ? "screens.operator.screensView.hidePreviews" : "screens.operator.screensView.showPreviews")} on={display.previews} onClick={() => changeOperatorDisplay({ previews: !display.previews })} testid="operator-screens-previews" />
        </div>
      </div>
      {screens.length === 0 ? <p className="text-sm text-muted-foreground">{t("screens.noScreens")}</p> : null}
      {display.previews && display.screens === "tabs" && screens.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("screens.operator.screensView.title")}>
          {screens.map((screen) => (
            <button
              key={screen.id}
              type="button"
              role="tab"
              aria-selected={screen.id === one?.id}
              onClick={() => setPicked(screen.id)}
              className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", screen.id === one?.id ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground hover:text-foreground")}
              data-testid="operator-screen-tab"
              data-state={screen.connected ? "following" : "missing"}
            >
              <span className={cn("size-1.5 rounded-full", screen.connected ? "bg-emerald-500" : "bg-amber-500")} aria-hidden />
              {screen.name}
            </button>
          ))}
        </div>
      ) : null}
      <ul className={cn("grid gap-3", display.previews && display.screens === "grid" ? "grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]" : "grid-cols-1")}>
        {shown.map((screen) => (
          <li key={screen.id}>
            <ScreenTile screen={screen} picture={display.previews} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An icon button that's on or off, named in its tooltip. */
function IconToggle({ icon: Icon, label, on, onClick, testid, className, state }: { icon: LucideIcon; label: string; on: boolean; onClick: () => void; testid?: string; className?: string; state?: string }) {
  return (
    <Button size="icon" variant={on ? "secondary" : "ghost"} className={cn("size-7", className)} aria-pressed={on} aria-label={label} title={label} onClick={onClick} data-testid={testid} data-state={state}>
      <Icon />
    </Button>
  );
}

/** One screen: its name and details, a picture of what it draws now (unless hidden), and its own layer bar. */
function ScreenTile({ screen, picture }: { screen: SetScreen; picture: boolean }) {
  const { t, i18n } = useTranslation();
  const { session, stage } = useLive();
  const { looks, send, onScreensChanged } = useConsole();
  const look = looks?.screens.find((one) => one.id === screen.id) ?? null;
  const own = !!readSyncLayers(stage?.layers).screens?.[screen.id];
  const details = look ? [look.hiddenLayers.length ? t("screens.operator.screensView.neverShows", { layers: look.hiddenLayers.map((layer) => t(`screens.layers.${layer}`)).join(", ") }) : null, look.effects ? null : t("screens.operator.screensView.effectsOff")].filter(Boolean).join(" · ") : "";
  const lastSeen = screen.lastSeenAt ? t("screens.operator.lastSeen", { time: new Date(screen.lastSeenAt).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" }) }) : t("screens.operator.notConnected");
  return (
    <article className="flex min-w-0 flex-col gap-1" data-testid="operator-screen-tile" data-screen={screen.id} data-state={screen.connected ? "following" : "missing"} data-own-layers={own ? "" : undefined} data-borrowed={screen.borrowed ? "" : undefined}>
      <header className="flex min-w-0 items-center gap-1.5 text-sm">
        <span className={cn("size-2 shrink-0 rounded-full", screen.connected ? "bg-emerald-500" : "bg-amber-500")} aria-hidden />
        <span className="shrink-0 font-medium">{screen.name}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={screen.connected ? details : lastSeen} data-testid="operator-screen-details">
          {screen.connected ? details : lastSeen}
        </span>
        {screen.borrowed ? <GiveBack screen={screen} borrowed={screen.borrowed} onGivenBack={onScreensChanged} /> : null}
      </header>
      {screen.connected && look ? <TemplateButton screen={screen} look={look} /> : null}
      {!picture ? null : screen.connected ? (
        <StagePicture presenting={session?.presenting ?? null} look={look} now className="ring-1 ring-border" />
      ) : (
        <div className="flex aspect-video items-center justify-center rounded-md bg-black text-neutral-500 opacity-50 ring-1 ring-border" data-testid="operator-screen-missing">
          <MonitorOff className="size-5" aria-label={lastSeen} />
        </div>
      )}
      {screen.connected ? <LayerBar send={send} screen={screen.id} /> : null}
    </article>
  );
}

/** What a layer is on a screen now (or on every screen): shown, cleared until the next slide, or hidden. */
function useLayerStates(screen: string | null) {
  const { stage, session } = useLive();
  const layers = readSyncLayers(stage?.layers);
  const state = (screen && layers.screens?.[screen]) || layers;
  const presenting = session?.presenting ?? null;
  const cleared = state.cleared && state.cleared.itemId === (presenting?.itemId ?? null) && state.cleared.slide === (presenting?.slide ?? 0) ? state.cleared.layers : [];
  const of = (layer: ScreenSwitchableLayer): "shown" | "cleared" | "hidden" => (state.hidden.includes(layer) ? "hidden" : cleared.includes(layer) ? "cleared" : "shown");
  return { layers, state, cleared, of };
}

/**
 * A row of layer toggles (issues #280, #287, #358), for every screen or, with
 * `screen`, that one's own: each layer's icon shows or hides it; Clear takes
 * the words off until the next slide - or, from its menu, the media, the
 * overlays or everything - and, once something's cleared, brings it back;
 * the title card over everything (every screen's row); and back to normal
 * when anything differs.
 */
export function LayerBar({ send, screen }: { send: (command: SyncStageCommand) => void; screen?: string }) {
  const { t } = useTranslation();
  const { layers, state, cleared, of } = useLayerStates(screen ?? null);
  const prefix = screen ? "operator-screen-layer" : "operator-layer";
  const command = (change: Omit<NonNullable<SyncStageCommand["layers"]>, "screen">) => send({ layers: { ...change, ...(screen ? { screen } : {}) } });
  const shownLayers = LAYERS_TOP_FIRST.filter((layer) => of(layer) === "shown");
  const changed = screen ? !!layers.screens?.[screen] : state.hidden.length > 0 || state.title || cleared.length > 0 || Object.keys(layers.screens ?? {}).length > 0;
  const clear = (which: ScreenSwitchableLayer[]) => which.length && command({ clear: which });
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label={t("screens.operator.layers")} data-testid="operator-layers" data-screen={screen}>
      {LAYERS_TOP_FIRST.map((layer) => {
        const now = of(layer);
        const name = t(`screens.layers.${layer}`);
        const Icon = LAYER_ICONS[layer];
        return (
          <Button
            key={layer}
            size="icon"
            variant="ghost"
            className={cn("relative size-7", now === "shown" && "bg-secondary text-secondary-foreground", now === "cleared" && "bg-amber-500/15 text-amber-700 dark:text-amber-300", now === "hidden" && "text-muted-foreground/60")}
            aria-pressed={now !== "hidden"}
            aria-label={t(`screens.operator.bar.${now}`, { layer: name })}
            title={t(`screens.operator.bar.${now}`, { layer: name })}
            onClick={() => command({ show: { [layer]: now === "shown" ? false : true } })}
            data-testid={`${prefix}-${layer}`}
            data-state={now}
          >
            <Icon />
            {now === "shown" ? null : <span className="pointer-events-none absolute inset-x-1 top-1/2 h-px -rotate-45 bg-current" aria-hidden />}
          </Button>
        );
      })}
      {screen ? null : (
        <IconToggle icon={Presentation} label={t("screens.operator.layerTitle")} on={state.title} onClick={() => command({ title: !state.title })} testid="operator-layer-title" className="ml-1" />
      )}
      <div className="ml-auto flex items-center">
        {cleared.length ? (
          <Button size="sm" variant="outline" className="h-7 gap-1 border-amber-500/60 px-2 text-xs" onClick={() => command({ show: Object.fromEntries(cleared.map((layer) => [layer, true])) })} title={t("screens.operator.restoreLayer")} data-testid={screen ? "operator-screen-clear" : "operator-clear"} data-state="cleared">
            <Undo2 />
            {screen ? <span className="sr-only">{t("screens.operator.restoreLayer")}</span> : t("screens.operator.restoreLayer")}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="outline" className="h-7 gap-1 rounded-r-none px-2 text-xs" disabled={of("content") !== "shown"} onClick={() => clear(["content"])} title={screen ? `${t("screens.operator.clearLayer")}: ${t("screens.operator.bar.clearHint")}` : t("screens.operator.bar.clearHint")} data-testid={screen ? "operator-screen-clear" : "operator-clear"} data-state="none">
              <Eraser />
              {/* A screen's own row stays one line in the grid: the icon alone, named in its tooltip. */}
              {screen ? <span className="sr-only">{t("screens.operator.clearLayer")}</span> : t("screens.operator.clearLayer")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="icon" variant="outline" className="size-7 rounded-l-none border-l-0" aria-label={t("screens.operator.bar.clearWhat")} data-testid={screen ? "operator-screen-clear-menu" : "operator-clear-menu"} />}>
                <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(["content", "media", "overlays"] as const).map((layer) => (
                  <DropdownMenuItem key={layer} disabled={of(layer) !== "shown"} onClick={() => clear([layer])} data-testid={`operator-clear-${layer}`}>
                    {t(`screens.operator.bar.clear_${layer}`)}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem disabled={!shownLayers.length} onClick={() => clear(shownLayers)} data-testid="operator-clear-all">
                  {t("screens.operator.bar.clearAll")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        {changed ? (
          <Button size="icon" variant="ghost" className="ml-0.5 size-7" onClick={() => command({ reset: true })} aria-label={screen ? t("screens.operator.layersLikeAll") : t("screens.operator.layersReset")} title={screen ? t("screens.operator.layersLikeAll") : t("screens.operator.layersReset")} data-testid={screen ? "operator-screen-layers-reset" : "operator-layers-reset"}>
            <RotateCcw />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Borrow a screen (issue #480): the screens this person may put a set on
 * that show something else now - a lobby TV, the side screens - each put on
 * this set for an hour or a few, then back to what it showed by itself.
 */
function BorrowScreen({ setId, onBorrowed }: { setId: string; onBorrowed?: () => void }) {
  const { t } = useTranslation();
  const { borrowing } = useOperatorHost();
  const [open, setOpen] = useState(false);
  if (!borrowing) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="icon" variant="ghost" className="size-7" aria-label={t("screens.operator.borrow.button")} title={t("screens.operator.borrow.button")} data-testid="operator-borrow" />}>
        <MonitorUp />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2 p-3" data-testid="operator-borrow-list">
        <p className="text-sm font-semibold">{t("screens.operator.borrow.title")}</p>
        <p className="text-xs text-muted-foreground">{t("screens.operator.borrow.hint")}</p>
        <ScreenChoices
          setId={setId}
          borrowing={borrowing}
          action={t("screens.operator.borrow.go")}
          onShown={() => {
            setOpen(false);
            onBorrowed?.();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** A screen borrowed for the set (issue #480): until when, and given back now. */
function GiveBack({ screen, borrowed, onGivenBack }: { screen: SetScreen; borrowed: { until: string; by: string }; onGivenBack?: () => void }) {
  const { t, i18n } = useTranslation();
  const { borrowing } = useOperatorHost();
  const [busy, setBusy] = useState(false);
  const until = new Date(borrowed.until).toLocaleTimeString(i18n.language, { timeStyle: "short" });
  const label = t("screens.operator.borrow.giveBack", { name: screen.name, time: until });
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs text-sky-600 dark:text-sky-400" data-testid="operator-screen-borrowed">
      {t("screens.operator.borrow.borrowedUntil", { time: until })}
      {borrowing ? (
        <Button
          size="icon"
          variant="ghost"
          className="size-6"
          disabled={busy}
          aria-label={label}
          title={label}
          onClick={() => {
            setBusy(true);
            void borrowing
              .giveBack(screen.id)
              .then(() => onGivenBack?.())
              .finally(() => setBusy(false));
          }}
          data-testid="operator-screen-give-back"
        >
          <CornerUpLeft />
        </Button>
      ) : null}
    </span>
  );
}
