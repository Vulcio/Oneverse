import type { SongSungBy } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { apiClient } from "#/lib/api-client";

/**
 * The song in one's sets (issue #1077): how often each of one's teams and
 * organisations sang it, month by month, for which events, and the dates.
 * Shown only when one of them did.
 */
export function SungCard({ songVersionId }: { songVersionId: string }) {
  const { t, i18n } = useTranslation();
  const [found, setFound] = useState<SongSungBy[]>([]);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setFound([]);
    apiClient
      .songSung(songVersionId)
      .then((answer) => live && setFound(answer))
      // An older API, or offline: no card.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [songVersionId]);

  const sung = found.find((one) => one.by.id === picked) ?? found[0];
  if (!sung || !sung.first || !sung.last) return null;
  const date = (day: string) => formatSetDate(day, i18n.language);
  const typed = sung.types.some((type) => type.name);

  return (
    <Card data-testid="song-sung-card">
      <CardHeader>
        <CardTitle>{t("sung.card.title")}</CardTitle>
        <CardDescription>{t("sung.card.description", { name: sung.by.name, date: date(sung.since) })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {found.length > 1 ? (
          <NativeSelect aria-label={t("sung.whose")} value={sung.by.id} onChange={(event) => setPicked(event.target.value)} className="w-full sm:w-fit" data-testid="song-sung-by">
            {found.map(({ by }) => (
              <option key={by.id} value={by.id}>
                {by.name}
              </option>
            ))}
          </NativeSelect>
        ) : null}
        <dl className="grid grid-cols-4 gap-2">
          {(
            [
              [t("sung.months", { count: 3 }), sung.last3Months],
              [t("sung.months", { count: 6 }), sung.last6Months],
              [t("sung.months", { count: 12 }), sung.last12Months],
              [t("sung.inAllShort"), sung.total],
            ] as const
          ).map(([label, count]) => (
            <div key={label} className="flex min-w-0 flex-col-reverse">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-semibold">{count.toLocaleString(i18n.language)}</dd>
            </div>
          ))}
        </dl>
        {sung.last12Months > 0 ? <MonthColumns months={sung.months} /> : null}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm [&>dt]:text-muted-foreground">
          <dt>{t("sung.card.first")}</dt>
          <dd>{date(sung.first)}</dd>
          <dt>{t("sung.card.last")}</dt>
          <dd>{date(sung.last)}</dd>
          {sung.usualKey ? (
            <>
              <dt>{t("sung.card.key")}</dt>
              <dd>{sung.usualKey}</dd>
            </>
          ) : null}
          {typed ? (
            <>
              <dt>{t("sung.card.types")}</dt>
              <dd>{sung.types.map((type) => `${type.name ?? t("sung.otherEvents")} (${type.count})`).join(", ")}</dd>
            </>
          ) : null}
        </dl>
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{t("sung.card.dates")}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="song-sung-dates">
            {sung.dates.map((one) => (
              <li key={one.date}>
                {one.setId ? (
                  <Link to="/sets/$setlistId" params={{ setlistId: one.setId }} search={{ overview: true }} className="text-primary hover:underline">
                    {date(one.date)}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{date(one.date)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

/** The last 12 months, a column each: its count over it, its name under it. */
function MonthColumns({ months }: { months: SongSungBy["months"] }) {
  const { t, i18n } = useTranslation();
  const most = Math.max(...months.map((month) => month.count));
  const name = (month: string, style: "narrow" | "long") => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(i18n.language, { month: style, ...(style === "long" && { year: "numeric" }), timeZone: "UTC" });
  return (
    <ol className="grid grid-cols-12 gap-0.5" aria-label={t("sung.card.months")} data-testid="song-sung-months">
      {months.map(({ month, count }) => {
        const said = `${name(month, "long")}: ${count}`;
        return (
          <li key={month} className="group flex flex-col items-center gap-1" title={said} aria-label={said}>
            <span className="flex h-20 w-full flex-col items-center justify-end border-b" aria-hidden>
              {count > 0 ? (
                <>
                  <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
                  <span className="w-full max-w-6 rounded-t bg-primary/70 group-hover:bg-primary" style={{ height: `${(count / most) * 75}%` }} />
                </>
              ) : null}
            </span>
            <span className="text-xs text-muted-foreground" aria-hidden>
              {name(month, "narrow")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
