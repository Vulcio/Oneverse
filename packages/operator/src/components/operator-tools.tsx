import { formatTimer, readSyncTimer, readSyncLayers, stageTimers } from "@oneverse/core";
import { BookOpen, ListMusic, MessageSquare, Monitor, Music, Presentation, Timer, Undo2, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { RailItem } from "@oneverse/app/components/app-rail";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive } from "../host";
import { useConsole } from "../lib/console";
import { changeOperatorDisplay, OPERATOR_TOOLS, useOperatorDisplay, type OperatorTool } from "../lib/display-options";
import { useServerNow } from "../lib/server-now";
import { FindPanel } from "./operator-find";
import { Rundown } from "./operator-rundown";
import { ScreensView } from "./operator-screens";
import { MessageCard, TimersCard } from "./operator-stage";

const ICONS: Record<OperatorTool, LucideIcon> = { set: ListMusic, songs: Music, bible: BookOpen, decks: Presentation, timers: Timer, messages: MessageSquare, screens: Monitor };
/** What stays as it is while the set is run, below the things to show. */
const APART: OperatorTool[] = ["timers", "messages", "screens"];

/** The tools this console has: nothing to find where the set can't be changed. */
export function useTools(): OperatorTool[] {
  const { unplanned } = useConsole();
  return OPERATOR_TOOLS.filter((tool) => unplanned.finding || !["songs", "bible", "decks"].includes(tool));
}

/** The time the first timer running shows, beside its tool; null when none runs. */
export function useRunningTime(): string | null {
  const { stage } = useLive();
  const now = useServerNow();
  const running = stageTimers(stage).find((timer) => timer.startedAt);
  if (!running) return null;
  const reading = readSyncTimer(running, now);
  return formatTimer(reading.seconds, reading.overtime);
}

/** A tool's icon, dotted while its message is on the screens. */
export function ToolIcon({ tool }: { tool: OperatorTool }) {
  const { stage } = useLive();
  const Icon = ICONS[tool];
  if (tool !== "messages" || !stage?.message) return <Icon />;
  return (
    <span className="relative [&>svg]:size-5">
      <Icon />
      <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-red-500" aria-hidden />
    </span>
  );
}

/**
 * The sidebar while the set is run (issue #1025): what there is to show - the
 * set, songs, the Bible, presentations - then the timers, the messages and
 * the screens. Each opens its panel beside the slides; pressed again, it's
 * folded away. `screensHere`: they're on the page already.
 */
export function useRailItems(screensHere: boolean): RailItem[] {
  const { t } = useTranslation();
  const { tool: open } = useOperatorDisplay();
  const time = useRunningTime();
  return useTools()
    .filter((tool) => tool !== "screens" || !screensHere)
    .map((tool) => ({
      id: tool,
      label: t(`screens.operator.tools.${tool}`),
      caption: tool === "timers" && time ? time : undefined,
      icon: <ToolIcon tool={tool} />,
      active: open === tool,
      apart: APART.includes(tool),
      element: <button type="button" aria-expanded={open === tool} onClick={() => changeOperatorDisplay({ tool: open === tool ? "none" : tool })} data-testid={`operator-tool-${tool}`} />,
    }));
}

/** A tool's panel: beside the slides, or in a phone's sheet. */
export function ToolContent({ tool, onAdded }: { tool: OperatorTool; onAdded?: () => void }) {
  const { send } = useConsole();
  if (tool === "set") return <Rundown />;
  if (tool === "songs" || tool === "bible" || tool === "decks") return <FindPanel kind={tool} onAdded={onAdded} />;
  if (tool === "timers") return <TimersCard send={send} />;
  if (tool === "messages") return <MessageCard send={send} />;
  return <ScreensView />;
}

/** How wide a tool's panel is, in pixels. */
export const toolWidth = (tool: OperatorTool) => (tool === "set" ? 244 : tool === "timers" || tool === "messages" || tool === "screens" ? 340 : 288);

/**
 * What Advanced left on the screens, in Simple (issue #1025): a message to
 * the stage, layers hidden, the title card - said, with one way back.
 */
export function LeftOn({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { stage } = useLive();
  const { moves, send, advanced } = useConsole();
  const layers = readSyncLayers(stage?.layers);
  const hidden = layers.hidden.filter((layer) => layer !== "content");
  const message = stage?.message?.text;
  const said = [
    message ? t("screens.operator.leftOn.message", { text: message }) : null,
    layers.title ? t("screens.operator.leftOn.title") : null,
    hidden.length || Object.keys(layers.screens ?? {}).length ? t("screens.operator.leftOn.layers") : null,
  ].filter(Boolean);
  if (advanced || !said.length) return null;
  return (
    <div className={cn("flex items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-sm", className)} role="status" data-testid="operator-left-on">
      <p className="min-w-0 flex-1 truncate">{said.join(" · ")}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (message) send({ message: null });
          if (said.length > (message ? 1 : 0)) moves.resetLayers();
        }}
        data-testid="operator-bring-back"
      >
        <Undo2 />
        {t("screens.operator.restoreLayer")}
      </Button>
    </div>
  );
}
