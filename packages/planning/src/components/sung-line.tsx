import type { SongSung } from "@oneverse/core";
import { Badge } from "@oneverse/ui/components/badge";
import { formatSetDate, formatSetDay } from "@oneverse/ui/lib/dates";
import { cn } from "@oneverse/ui/lib/utils";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

/** "3 times in 6 months · last 12 Oct", "Last sung 8 Jun 2025 · 14 times in all", "Never sung" (issue #1077). */
export function sungText(sung: SongSung, t: TFunction, locale: string): string {
  if (!sung.last) return sung.isNew ? t("sung.never") : t("sung.notSince", { date: formatSetDate(sung.since, locale) });
  const date = formatSetDay(sung.last, locale);
  return sung.last6Months > 0
    ? `${t("sung.inSixMonths", { count: sung.last6Months })} · ${t("sung.last", { date })}`
    : `${t("sung.lastSung", { date })} · ${t("sung.inAll", { count: sung.total })}`;
}

/** Beside a song's title: never sung by the set's team or organisation, as far back as its record goes. */
export function NewSongBadge({ sung, className }: { sung: SongSung | null | undefined; className?: string }) {
  const { t, i18n } = useTranslation();
  if (!sung?.isNew) return null;
  return (
    <Badge variant="success" className={cn("shrink-0", className)} title={t("sung.newHint", { date: formatSetDate(sung.since, i18n.language) })} data-testid="song-new">
      {t("sung.new")}
    </Badge>
  );
}

/** How often a song was sung, in one quiet line; `short`, its first half, the rest on hover, where there's little room. */
export function SungLine({ sung, short = false, className }: { sung: SongSung | null | undefined; short?: boolean; className?: string }) {
  const { t, i18n } = useTranslation();
  if (!sung) return null;
  const text = sungText(sung, t, i18n.language);
  return (
    <span className={cn("text-xs text-muted-foreground", className)} title={short ? text : undefined} data-testid="song-sung">
      {short ? text.split(" · ")[0] : text}
    </span>
  );
}
