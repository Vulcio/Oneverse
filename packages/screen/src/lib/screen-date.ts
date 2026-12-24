import type { ScreenWidget } from "@oneverse/core";

/** The day written as a Date widget asks (issue #289), in the screen's language. */
export function formatScreenDate(date: Date, format: ScreenWidget["options"]["dateFormat"], language: string): string {
  switch (format) {
    case "long":
      return date.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" });
    case "medium":
      return date.toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" });
    case "short":
      return date.toLocaleDateString(language, { day: "2-digit", month: "2-digit", year: "numeric" });
    case "iso":
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    case "weekday":
      return date.toLocaleDateString(language, { weekday: "long" });
  }
}
