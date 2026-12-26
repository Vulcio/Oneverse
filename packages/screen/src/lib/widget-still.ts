import { deckCalendarKey, deckScreenWidget, deckTimerStill, screenQrPayload, type DeckCalendars, type DeckWidget } from "@oneverse/core";
import { encode } from "uqr";
import { calendarLines } from "./calendar-words.js";
import { formatScreenDate } from "./screen-date.js";

/**
 * A slide's widget where it can't keep itself up to date (issue #911: a
 * PowerPoint): its words as they are now, and about how high they're drawn
 * (as `WidgetBody` fits them), or a QR code's picture. Null: nothing to put.
 */
export function deckWidgetStill(element: DeckWidget, now: Date, language: string, calendars: DeckCalendars = {}): { text: string; size: number } | { picture: string } | null {
  if (element.widget === "calendar") {
    const calendar = element.options.calendar ?? {};
    const lines = calendarLines(calendar, calendars[deckCalendarKey(calendar) ?? ""] ?? [], now, language, element.options.format === "12h");
    if (lines.length === 0) return null;
    // A line going by, as one that stands.
    if (calendar.layout === "ticker") {
      const line = lines.join("  •  ");
      return { text: line, size: element.size ?? Math.min(element.h * 0.46, (element.w * 1.7) / line.length) };
    }
    return { text: lines.join("\n"), size: element.size ?? Math.min((element.h * 0.75) / lines.length / 1.2, (element.w * 1.7) / Math.max(...lines.map((line) => line.length)), element.h * 0.11) };
  }
  const { options, style } = deckScreenWidget(element);
  if (element.widget === "qr-code") {
    const payload = screenQrPayload(options.qr);
    return payload ? { picture: qrPicture(payload) } : null;
  }
  const text = said();
  if (!text) return null;
  const lines = text.split("\n");
  const longest = Math.max(4, ...lines.map((line) => line.length));
  return { text, size: style.size === "auto" ? Math.min((element.h * (options.label ? 0.52 : 0.7)) / lines.length, (element.w * 1.4) / longest) : element.size! };

  function said(): string | null {
    const time = () => now.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hour12: options.format === "12h" });
    switch (element.widget) {
      case "clock":
        return options.date ? `${time()}\n${formatScreenDate(now, "long", language)}` : time();
      case "date":
        return options.time ? `${formatScreenDate(now, options.dateFormat, language)}\n${time()}` : formatScreenDate(now, options.dateFormat, language);
      case "countdown":
      case "count-up":
        return deckTimerStill(element);
      default:
        return null;
    }
  }
}

/** A QR code as a PNG's data address, its quiet border with it. */
function qrPicture(payload: string): string {
  const { size, data } = encode(payload, { border: 2 });
  const module = 12;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * module;
  const drawing = canvas.getContext("2d")!;
  drawing.fillStyle = "#ffffff";
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.fillStyle = "#000000";
  data.forEach((row, y) => row.forEach((dark, x) => dark && drawing.fillRect(x * module, y * module, module, module)));
  return canvas.toDataURL("image/png");
}
