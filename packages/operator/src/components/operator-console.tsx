import type { SetlistOfflineCopy, TeamMember, TeamPosition } from "@oneverse/core";
import type { RailItem } from "@oneverse/app/components/app-rail";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@oneverse/ui/hooks/use-media-query";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive, useOperatorHost } from "../host";
import { ConsoleProvider, useConsole } from "../lib/console";
import { changeOperatorDisplay, useOperatorDisplay } from "../lib/display-options";
import { useOperatorKeys } from "../lib/keys";
import { ContinueOnPulse } from "./continue-on-pulse";
import { MediaControls } from "./media-controls";
import { BottomBar } from "./operator-bar";
import { FindDialog } from "./operator-find";
import { HeaderBar, SetName } from "./operator-header";
import { PhoneConsole } from "./operator-phone";
import { LivePicture, NextPicture, PointButtons } from "./operator-program";
import { ScreensView } from "./operator-screens";
import { SlidesBoard, useHtmlHere } from "./operator-slides";
import { MessagesStrip, OperatorPresetsProvider, TimersStrip } from "./operator-stage";
import { isTablet, TabletView } from "./operator-tablet";
import { LeftOn, ToolContent, toolWidth, useRailItems, useTools } from "./operator-tools";

/** A phone, held upright; and one turned sideways, a clicker. */
const PHONE = "(max-width: 639px)";
const SIDEWAYS = "(max-height: 480px) and (max-width: 1000px) and (orientation: landscape)";
/** From here, what's on the screens has a column of its own beside the slides. */
const WIDE = "(min-width: 1240px)";

export interface OperatorConsoleProps {
  copy: SetlistOfflineCopy;
  members: TeamMember[];
  positions: TeamPosition[];
  /** The item looked at. */
  itemId: string | null;
  onLook: (itemId: string) => void;
  /** Said over it all: that it runs on Pulse. */
  notice?: ReactNode;
  /** The way out, before the set's name. */
  back?: ReactNode;
  /** The app's sidebar with the console's tools in it (issue #1025). */
  renderRail: (items: RailItem[]) => ReactNode;
}

/**
 * The operator's console for a set (issues #269, #275, #277, #305, #1025), in
 * any app that hosts it (see host.tsx), over the whole window. The sidebar
 * holds its tools; the slides of the item looked at are tiles to send to the
 * screens; beside them, what's on now and next; along the bottom, what's
 * pressed all the time. Simple shows that alone; Advanced keeps every screen,
 * the timers and the messages on the page. On a phone it's one list and a big
 * Next (operator-phone.tsx), and on a tablet an HTML presentation takes all
 * of it (operator-tablet.tsx).
 *
 * It follows the set without playing along (no metronome, no stems). Anyone
 * who runs screens presents, beside the leader and whoever else may (issue
 * #305), and may lock control to this device; who can lead may take the whole
 * lead. Someone who only routes the screens (issue #322) gets their layers
 * alone.
 */
export function OperatorConsole({ back, notice, renderRail, ...set }: OperatorConsoleProps) {
  const upright = useMediaQuery(PHONE);
  const sideways = useMediaQuery(SIDEWAYS);
  const phone = upright || sideways;
  // The HTML presentation shown as large as the device: by itself on a tablet, until it's put away.
  const { session } = useLive();
  const presented = session?.presenting?.itemId ?? null;
  const [full, setFull] = useState<{ itemId: string | null; open: boolean }>({ itemId: null, open: false });
  const open = full.itemId === presented ? full.open : isTablet();
  return (
    <ConsoleProvider {...set} phone={phone} onFull={phone ? undefined : () => setFull({ itemId: presented, open: true })}>
      <OperatorPresetsProvider>
        <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground" data-operator data-testid="operator" data-layout={phone ? "phone" : "desk"}>
          {notice}
          <div className="flex min-h-0 flex-1">
            <Shell back={back} renderRail={renderRail} phone={phone} sideways={sideways} full={open && !phone} onFullClose={() => setFull({ itemId: presented, open: false })} />
          </div>
        </div>
      </OperatorPresetsProvider>
    </ConsoleProvider>
  );
}

function Shell({ back, renderRail, phone, sideways, full, onFullClose }: { back?: ReactNode; renderRail: (items: RailItem[]) => ReactNode; phone: boolean; sideways: boolean; full: boolean; onFullClose: () => void }) {
  const { t } = useTranslation();
  const { ready, error, canOperate, canRoute } = useLive();
  const { moves, itemId } = useConsole();
  const page = useHtmlHere();
  // Once in the set, a connection lost leaves everything where it is: the bar says so.
  const [known, setKnown] = useState(false);
  useEffect(() => {
    if (ready) setKnown(true);
  }, [ready]);
  useOperatorKeys({ moves, itemId, enabled: ready && canOperate });
  // Kept from the last time it was connected: who may isn't told while it's away.
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    if (ready) setRuns(canOperate);
  }, [ready, canOperate]);

  if (known && (ready ? canOperate : runs)) {
    if (phone) return <PhoneConsole back={back} sideways={sideways} />;
    if (full && page) return <TabletView page={page} onClose={onFullClose} />;
    return <Desk back={back} renderRail={renderRail} />;
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b bg-card px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {back}
        <SetName />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {!ready ? (
          <>
            <ContinueOnPulse />
            <p className="text-sm text-muted-foreground">{error ?? t("screens.operator.connecting")}</p>
          </>
        ) : canRoute ? (
          <div className="flex flex-col gap-6" data-testid="operator-route-only">
            <p className="text-sm text-muted-foreground">{t("screens.operator.routeOnly")}</p>
            <ScreensView />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="operator-not-allowed">
            {t("screens.operator.notAllowed")}
          </p>
        )}
      </div>
    </div>
  );
}

/** The console on a laptop or a tablet. */
function Desk({ back, renderRail }: { back?: ReactNode; renderRail: (items: RailItem[]) => ReactNode }) {
  const { t } = useTranslation();
  const { moves, advanced, unplanned } = useConsole();
  const { present } = useOperatorHost();
  const { tool: picked, panels } = useOperatorDisplay();
  const wide = useMediaQuery(WIDE);
  const [finding, setFinding] = useState(false);
  const screensHere = advanced && wide && panels.screens;
  const tools = useTools();
  const tool = picked !== "none" && tools.includes(picked) && !(picked === "screens" && screensHere) ? picked : null;
  const searches = advanced && !!unplanned.finding;
  useEffect(() => {
    if (!searches) return;
    const listen = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        // Ahead of the app's own search: what's found here goes on the screens.
        event.preventDefault();
        event.stopPropagation();
        setFinding(true);
      }
    };
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, [searches]);
  const open = (one: "timers" | "messages") => changeOperatorDisplay({ tool: one });
  return (
    <>
      {renderRail(useRailItems(screensHere))}
      <div className="flex min-w-0 flex-1 flex-col">
        <HeaderBar back={back} narrow={!wide} onFind={() => setFinding(true)} onScreens={() => changeOperatorDisplay(advanced && wide ? { panels: { ...panels, screens: true } } : { tool: "screens" })} />
        <LeftOn className="shrink-0" />
        <ContinueOnPulse className="m-3 mb-0 shrink-0" />
        <div className="flex min-h-0 flex-1">
          {tool ? (
            <aside className="app-tint bg-app-panel shrink-0 overflow-y-auto border-r p-3" style={{ width: toolWidth(tool) }} aria-label={t(`screens.operator.tools.${tool}`)} data-testid="operator-panel" data-tool={tool}>
              <ToolContent tool={tool} />
            </aside>
          ) : null}
          <main className="@container flex min-w-0 flex-1 flex-col overflow-y-auto p-4" data-testid="operator-main">
            {/* Without a column for them, what's on and what's next stand over the slides. */}
            {wide ? null : (
              <div className="mb-4 flex items-start gap-3" data-testid="operator-now">
                <LivePicture className="max-w-64 flex-1" />
                <NextPicture className="max-w-64 flex-1" />
                <div className="ml-auto hidden w-40 @2xl:block">
                  <PointButtons />
                </div>
              </div>
            )}
            <div className="flex flex-col gap-3 empty:hidden [&:not(:empty)]:mb-3">
              <MediaControls slides={moves.item?.slides ?? []} presenting={moves.presenting} onPresent={present} />
            </div>
            <SlidesBoard />
            {advanced && (panels.timers || panels.messages) ? (
              <div className="mt-auto grid gap-3 pt-4 @2xl:grid-flow-col @2xl:auto-cols-fr">
                {panels.timers ? <TimersStrip send={moves.send} onMore={() => open("timers")} /> : null}
                {panels.messages ? <MessagesStrip send={moves.send} onMore={() => open("messages")} /> : null}
              </div>
            ) : null}
          </main>
          {wide ? <SideColumn screens={screensHere} /> : null}
        </div>
        <BottomBar narrow={!wide} />
      </div>
      {searches ? <FindDialog open={finding} onOpenChange={setFinding} /> : null}
    </>
  );
}

const SIDE_MIN = 300;
const sideMax = () => Math.max(SIDE_MIN, Math.round(window.innerWidth * 0.5));

/** What's on the screens and what's next, then in Advanced each screen: a column as wide as its edge is dragged. */
function SideColumn({ screens }: { screens: boolean }) {
  const { advanced } = useConsole();
  const stored = useOperatorDisplay().sideWidth;
  const [dragging, setDragging] = useState<number | null>(null);
  const width = dragging ?? stored ?? (advanced ? 426 : 384);
  return (
    <aside className="relative shrink-0 border-l bg-card" style={{ width: `min(${width}px, 50vw)` }} data-testid="operator-side">
      <PanelEdge width={width} onDrag={setDragging} />
      <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <div className={cn("grid gap-4", advanced && "grid-cols-2 gap-3")}>
          <LivePicture />
          <NextPicture />
        </div>
        <PointButtons />
        {screens ? <ScreensView /> : null}
      </div>
    </aside>
  );
}

/**
 * The column's left edge, dragged to make it wider or narrower (issue #358),
 * or moved with the arrow keys; kept on the device once let go.
 */
function PanelEdge({ width, onDrag }: { width: number; onDrag: (width: number | null) => void }) {
  const { t } = useTranslation();
  const clamp = (value: number) => Math.round(Math.min(sideMax(), Math.max(SIDE_MIN, value)));
  const keep = (value: number) => {
    changeOperatorDisplay({ sideWidth: clamp(value) });
    onDrag(null);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("screens.operator.resizePanel")}
      aria-valuenow={Math.round(width)}
      aria-valuemin={SIDE_MIN}
      tabIndex={0}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-transparent hover:after:bg-primary/40 focus-visible:after:bg-primary"
      data-testid="operator-side-resize"
      onPointerDown={(event) => {
        event.preventDefault();
        const from = event.clientX;
        const start = width;
        let last = start;
        const move = (e: PointerEvent) => {
          last = clamp(start + from - e.clientX);
          onDrag(last);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          keep(last);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 64 : 16;
        if (event.key === "ArrowLeft") keep(width + step);
        else if (event.key === "ArrowRight") keep(width - step);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onDoubleClick={() => {
        changeOperatorDisplay({ sideWidth: null });
        onDrag(null);
      }}
    />
  );
}
