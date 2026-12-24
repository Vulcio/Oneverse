import { z } from "zod";
import { SCREEN_DATE_FORMATS, ScreenWidgetLookRequestSchema, ScreenWidgetSchema, type ScreenWidget } from "../screens/theme.js";
import { formatTimer } from "../screens/timers.js";
import { DeckCalendarSchema } from "./calendar.js";
import type { DeckElement } from "./index.js";

/**
 * The widgets a slide can have (issue #911): those of the screens' templates
 * that mean something on it, and a calendar (issue #650). A song's (its
 * sections, key, credits) don't.
 */
export const DECK_WIDGETS = ["clock", "analog-clock", "date", "countdown", "count-up", "qr-code", "next-item", "calendar"] as const;
export type DeckWidgetKind = (typeof DECK_WIDGETS)[number];

/** Where a slide's timer counts from: its slide coming up, an hour of the day (a countdown's), or the media operator's timer. */
export const DECK_TIMER_SOURCES = ["slide", "until", "operator"] as const;

/** What a slide's widget shows; each kind reads the ones it has, and ignores the others. Left out, as `deckScreenWidget` says. */
export const DeckWidgetOptionsSchema = z.strictObject({
  /** A few words above it ("We start in"); a QR code's caption, under it. */
  label: z.string().max(60).optional(),
  /** Clock, and a date with the time: 24 or 12 hours. */
  format: z.enum(["24h", "12h"]).optional(),
  /** Clocks: the seconds, or the second hand. */
  seconds: z.boolean().optional(),
  /** Clock: the date under it. */
  date: z.boolean().optional(),
  /** Date: how it's written, and the time under it. */
  dateFormat: z.enum(SCREEN_DATE_FORMATS).optional(),
  time: z.boolean().optional(),
  /** Countdown and count up: where the time comes from; the slide coming up when left out. */
  source: z.enum(DECK_TIMER_SOURCES).optional(),
  /** Countdown from its slide coming up: its length, in seconds. */
  duration: z.number().int().min(1).max(86_400).optional(),
  /** Countdown until a time of day, HH:MM. */
  until: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "until is a time written HH:MM" }).optional(),
  /** The operator's timer it shows, by its name; left out, the main one. */
  timer: z.string().trim().max(40).optional(),
  /** Countdown past zero: holding at 0:00 (left out), or counting on. */
  overtime: z.enum(["count", "stop"]).optional(),
  /** Countdown: amber under this many seconds, then red past zero; left out or 0, always its own colour. */
  warn: z.number().int().min(0).max(3600).optional(),
  /** QR code: what it holds, as a template's. */
  qr: ScreenWidgetLookRequestSchema.shape.options.unwrap().shape.qr.unwrap().optional(),
  /** Calendar (issue #650): whose events, which ones and how. */
  calendar: DeckCalendarSchema.optional(),
});
export type DeckWidgetOptions = z.infer<typeof DeckWidgetOptionsSchema>;
export type DeckWidget = Extract<DeckElement, { kind: "widget" }>;

/** How long a countdown is when it doesn't say. */
export const DECK_WIDGET_SECONDS = 300;

/** A slide's widget as a template's (issue #911), so the same code draws both: its options filled in, its text's size against its box. */
export function deckScreenWidget(element: Pick<DeckWidget, "id" | "widget" | "options" | "align" | "size" | "h">): ScreenWidget {
  const { source = "slide", warn = 0, ...options } = element.options;
  delete options.calendar;
  const widget = ScreenWidgetSchema.parse({
    id: "slide",
    kind: element.widget,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    options: {
      duration: DECK_WIDGET_SECONDS,
      overtime: "stop",
      ...options,
      warn,
      // A length counts from when the slide came up, and a count up from then too.
      source: source !== "slide" ? source : element.widget === "countdown" ? "duration" : "song",
      // In its own colour to the end, unless it's asked to warn.
      ...(warn ? {} : { breakpoints: [{ at: 0 }] }),
    },
    style: { align: element.align, opacity: 0, radius: 0 },
  });
  return element.size === undefined ? widget : { ...widget, style: { ...widget.style, size: (element.size / Math.max(1, element.h)) * 100 } };
}

/**
 * What a timer shows where nothing counts (a printed page, a PowerPoint): a
 * countdown's length, or the hour it counts to; nothing for the operator's.
 */
export function deckTimerStill(element: Pick<DeckWidget, "widget" | "options">): string | null {
  const { source = "slide", until = "10:00", duration = DECK_WIDGET_SECONDS } = element.options;
  if (source === "operator") return null;
  if (element.widget === "count-up") return formatTimer(0);
  return source === "until" ? until : formatTimer(duration);
}
