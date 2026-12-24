import { type DeckWidget, type DeckWidgetKind, generateId, ID_PREFIXES } from "@oneverse/core";
import { Calendar, CalendarDays, Clock, ListEnd, QrCode, Timer, TimerReset, Watch, type LucideIcon } from "lucide-react";

/** The Widgets menu (issue #911), in the order it lists them. */
export const WIDGET_ICONS: Record<DeckWidgetKind, LucideIcon> = {
  countdown: Timer,
  "count-up": TimerReset,
  clock: Clock,
  "analog-clock": Watch,
  date: Calendar,
  "qr-code": QrCode,
  "next-item": ListEnd,
  calendar: CalendarDays,
};

/** A new widget's size, as shares of the slide's height. */
const SIZES: Record<DeckWidgetKind, [number, number]> = {
  countdown: [0.8, 0.3],
  "count-up": [0.6, 0.25],
  clock: [0.6, 0.25],
  "analog-clock": [0.45, 0.45],
  date: [1.1, 0.15],
  "qr-code": [0.4, 0.4],
  "next-item": [1.1, 0.15],
  calendar: [1.2, 0.6],
};

/** A widget put in the middle of the slide. */
export function newWidget(widget: DeckWidgetKind, { width, height }: { width: number; height: number }, look: { color: string; font?: string }): DeckWidget {
  const [wide, high] = SIZES[widget];
  const w = Math.round(Math.min(width * 0.9, height * wide));
  const h = Math.round(height * high);
  return { id: generateId(ID_PREFIXES.slideElement), kind: "widget", widget, options: {}, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h, align: "center", ...look };
}
