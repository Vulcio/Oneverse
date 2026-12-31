import type { SungSong } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Empty } from "@oneverse/ui/components/empty";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { apiClient } from "#/lib/api-client";

const PERIODS = [3, 6, 12, 24] as const;
const DEFAULT_MONTHS = 12;
/** Listed before "Show all". */
const FIRST_LISTED = 25;
const OTHERS_FIRST = 10;

interface StatisticsSearch {
  /** The team or organisation; the first one with a record otherwise. */
  of?: string;
  /** The last months; 0: all of it. 12 otherwise. */
  months?: number;
  /** One event type's name. */
  type?: string;
}

/**
 * Library > Statistics (issue #1077, part of #464): what a team, or an
 * organisation's own sets, sang over a period - the most sung songs, those
 * sung for the first time, and those not sung lately.
 */
export const Route = createFileRoute("/_protected/library/statistics")({
  validateSearch: (search: Record<string, unknown>): StatisticsSearch => ({
    ...(typeof search.of === "string" && search.of && { of: search.of }),
    ...([0, ...PERIODS].includes(Number(search.months)) && search.months !== undefined && Number(search.months) !== DEFAULT_MONTHS && { months: Number(search.months) }),
    ...(typeof search.type === "string" && search.type && { type: search.type }),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const scopes = await apiClient.sungScopes();
    const scope = scopes.find((one) => one.id === deps.of) ?? scopes[0];
    if (!scope) return { scopes, statistics: null };
    const months = deps.months ?? DEFAULT_MONTHS;
    return {
      scopes,
      statistics: await apiClient.sungStatistics({ ...(scope.kind === "team" ? { teamId: scope.id } : { organizationId: scope.id }), months: months || undefined, type: deps.type }),
    };
  },
  component: StatisticsPage,
});

function StatisticsPage() {
  const { t, i18n } = useTranslation();
  const { scopes, statistics } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const change = (changed: StatisticsSearch) => void navigate({ search: (before) => ({ ...before, ...changed }), replace: true });
  const number = (value: number) => value.toLocaleString(i18n.language);
  const date = (day: string) => formatSetDate(day, i18n.language);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("sung.page.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sung.page.intro")}</p>
      </div>
      {!statistics ? (
        <Empty>{t("sung.page.none")}</Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {scopes.length > 1 ? (
              <NativeSelect aria-label={t("sung.whose")} value={statistics.by.id} onChange={(event) => change({ of: event.target.value, type: undefined })} data-testid="statistics-of">
                {scopes.map((scope) => (
                  <option key={scope.id} value={scope.id}>
                    {scope.name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <span className="font-medium">{statistics.by.name}</span>
            )}
            <NativeSelect aria-label={t("sung.page.period")} value={search.months ?? DEFAULT_MONTHS} onChange={(event) => change({ months: Number(event.target.value) })} data-testid="statistics-months">
              {PERIODS.map((months) => (
                <option key={months} value={months}>
                  {t("sung.page.lastMonths", { count: months })}
                </option>
              ))}
              <option value={0}>{statistics.since ? t("sung.page.since", { date: date(statistics.since) }) : t("sung.page.all")}</option>
            </NativeSelect>
            {statistics.types.length > 1 ? (
              <NativeSelect aria-label={t("sung.page.type")} value={search.type ?? ""} onChange={(event) => change({ type: event.target.value || undefined })} data-testid="statistics-type">
                <option value="">{t("sung.page.allTypes")}</option>
                {statistics.types.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </NativeSelect>
            ) : null}
          </div>
          <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4" data-testid="statistics-figures">
            {(
              [
                [t("sung.page.dates"), statistics.dates],
                [t("sung.page.different"), statistics.songs],
                [t("sung.page.perDate"), statistics.dates ? Math.round((statistics.plays / statistics.dates) * 10) / 10 : 0],
                // Since the record begins, every song is sung for the first time.
                ...(statistics.from ? [[t("sung.page.firstTimes"), statistics.firstTimes.length] as const] : []),
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse justify-end rounded-xl border bg-card px-4 py-3">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-3xl font-semibold">{number(value)}</dd>
              </div>
            ))}
          </dl>
          <div className="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <MostSung key={`${statistics.by.id}-${statistics.from}-${search.type}`} songs={statistics.most} />
            <div className="flex flex-col gap-6">
              {statistics.from ? (
                <SongsCard title={t("sung.page.firstTimes")} description={t("sung.page.firstTimesHint")} none={t("sung.page.noFirstTimes")} songs={statistics.firstTimes} said={(song) => date(song.first)} testId="statistics-first" />
              ) : null}
              <SongsCard
                title={t("sung.filters.notLately")}
                description={t("sung.page.notLatelyHint")}
                none={t("sung.page.noNotLately")}
                songs={statistics.notLately}
                said={(song) => `${t("sung.last", { date: date(song.last) })} · ${t("sung.inAll", { count: song.total })}`}
                testId="statistics-not-lately"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SongName({ song }: { song: SungSong }) {
  return song.songVersionId ? (
    <Link to="/library/$songVersionId" params={{ songVersionId: song.songVersionId }} className="truncate hover:text-primary hover:underline">
      {song.title}
    </Link>
  ) : (
    <span className="truncate text-muted-foreground">{song.title}</span>
  );
}

/** The most sung first, each with a bar as long as its count. */
function MostSung({ songs }: { songs: SungSong[] }) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  const most = songs[0]?.count ?? 1;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("sung.filters.most")}</CardTitle>
        <CardDescription>{t("sung.page.mostHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {songs.length === 0 ? <p className="text-sm text-muted-foreground">{t("sung.page.noneInPeriod")}</p> : null}
        <ol className="flex flex-col gap-1.5" data-testid="statistics-most">
          {songs.slice(0, all ? undefined : FIRST_LISTED).map((song) => (
            <li
              key={song.songVersionId ?? song.title}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 rounded text-sm hover:bg-muted/50 @lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
              title={`${song.title}: ${song.count} · ${t("sung.last", { date: formatSetDate(song.last, i18n.language) })}`}
            >
              <SongName song={song} />
              <span className="flex items-center gap-2">
                <span className="h-3 rounded-r bg-primary/70" style={{ width: `calc((100% - 2.5rem) * ${song.count / most})` }} aria-hidden />
                <span className="text-muted-foreground tabular-nums">{song.count}</span>
              </span>
            </li>
          ))}
        </ol>
        {!all && songs.length > FIRST_LISTED ? <ShowAll count={songs.length} onClick={() => setAll(true)} /> : null}
      </CardContent>
    </Card>
  );
}

function SongsCard({ title, description, none, songs, said, testId }: { title: string; description: string; none: string; songs: SungSong[]; said: (song: SungSong) => string; testId: string }) {
  const [all, setAll] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {songs.length === 0 ? <p className="text-sm text-muted-foreground">{none}</p> : null}
        <ul className="flex flex-col divide-y" data-testid={testId}>
          {songs.slice(0, all ? undefined : OTHERS_FIRST).map((song) => (
            <li key={song.songVersionId ?? song.title} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-sm first:pt-0 last:pb-0">
              <span className="flex min-w-0">
                <SongName song={song} />
              </span>
              <span className="text-xs text-muted-foreground">{said(song)}</span>
            </li>
          ))}
        </ul>
        {!all && songs.length > OTHERS_FIRST ? <ShowAll count={songs.length} onClick={() => setAll(true)} /> : null}
      </CardContent>
    </Card>
  );
}

function ShowAll({ count, onClick }: { count: number; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="outline" size="sm" className="self-start" onClick={onClick}>
      {t("sung.page.showAll", { count })}
    </Button>
  );
}
