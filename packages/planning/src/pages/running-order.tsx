import { songCredit, ApiError, type FeatureKey, type SetlistDetail, type SetlistItem } from "@oneverse/core";
import { ArrowDown, ArrowUp, BookOpen, ExternalLink, HandHelping, ListChecks, Music, Presentation, Text, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { formatSetDate, formatSetDay } from "@oneverse/ui/lib/dates";
import { AddToSet } from "../components/add-to-set";
import { AskToEditSet, SetEditRequestsCard } from "../components/set-edit-requests";
import { SpeakerFilesCard } from "../components/speaker-files";
import { HostLink, usePlanning } from "../host";

/**
 * A set's running order (issue #521), for those who plan a service rather
 * than play it - a host, a pastor: its songs, texts and passages in order,
 * added, moved and removed by those who edit it (issue #578's rule), and
 * kept the same as Songverse's set page while both are open. Practising,
 * charts and Live stay in Songverse, one click away.
 */
export function RunningOrderPage({ setlistId, features }: { setlistId: string; /** The features turned on for them: decks and quizzes. */ features?: readonly FeatureKey[] }) {
  const { api, links, sets, watchSet } = usePlanning();
  const { t, i18n } = useTranslation();
  const [set, setSet] = useState<SetlistDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSet(await api.getSetlist(setlistId));
      setMissing(false);
    } catch (err) {
      if (err instanceof ApiError && [400, 403, 404].includes(err.status)) setMissing(true);
      else setError(err instanceof Error ? err.message : String(err));
    }
  }, [setlistId]);
  useEffect(() => {
    void load();
  }, [load]);
  // Changed elsewhere - Songverse, another device: read again.
  useEffect(() => watchSet?.(setlistId, () => void load()), [setlistId, load]);

  /** A change, its answer the set as it now is. */
  const change = async (work: () => Promise<SetlistDetail>) => {
    setBusy(true);
    setError(null);
    try {
      setSet(await work());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  if (missing) {
    return (
      <Card data-testid="running-order-missing">
        <CardHeader>
          <CardTitle>{t("sets.notFoundTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{t("sets.notFoundDescription")}</p>
          <Button variant="outline" size="sm" render={<HostLink href={links.home} />}>
            {t("runningOrder.back")}
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!set) return error ? <FieldError>{error}</FieldError> : null;

  const items = [...set.items].sort((a, b) => a.position - b.position);
  const move = (index: number, by: -1 | 1) => {
    const ids = items.map((item) => item.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    void change(() => api.reorderSetlistItems(set.id, ids));
  };
  const songverse = sets?.songverse?.(set.id);

  return (
    <div className="flex flex-col gap-4" data-testid="running-order" data-can-edit={set.canEdit}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm text-muted-foreground">{t("runningOrder.kicker")}</p>
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="running-order-title">
            {setTitle(set, t("sets.untitled"), i18n.language)}
          </h1>
          <p className="text-sm text-muted-foreground">
            {[set.teamName ?? set.ownerName, t("runningOrder.count", { count: items.length })].filter(Boolean).join(" · ")}
          </p>
        </div>
        {songverse ? (
          <Button variant="outline" size="sm" render={<a href={songverse} />} data-testid="running-order-songverse">
            <ExternalLink />
            {t("runningOrder.openInSongverse")}
          </Button>
        ) : null}
      </header>

      {set.canAskToEdit ? <AskToEditSet setlistId={set.id} request={set.myEditRequest} onAsked={load} /> : null}
      {set.fromEvent && set.canEdit ? <SetEditRequestsCard setlistId={set.id} /> : null}

      <Card>
        <CardContent className="flex flex-col gap-1 p-2">
          {items.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground" data-testid="running-order-empty">
              {set.canEdit ? t("runningOrder.emptyEditor") : t("runningOrder.empty")}
            </p>
          ) : (
            <ol className="flex flex-col">
              {items.map((item, index) => (
                <li key={item.id} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50" data-testid="running-order-item" data-kind={item.kind ?? "SONG"}>
                  <span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{index + 1}</span>
                  <ItemIcon item={item} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium" data-testid="running-order-item-title">
                      {itemTitle(item, t("sets.text.untitled"), t("sets.hiddenSong"))}
                    </span>
                    {itemDetail(item) ? <span className="truncate text-xs text-muted-foreground">{itemDetail(item)}</span> : null}
                  </div>
                  {item.request ? (
                    <Badge variant="muted" data-testid="running-order-requested">
                      {t("songRequests.requested")}
                    </Badge>
                  ) : null}
                  {set.canEdit ? (
                    <div className="flex shrink-0 items-center">
                      <Button variant="ghost" size="icon" className="size-8" disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={t("runningOrder.moveUp")} data-testid="running-order-up">
                        <ArrowUp />
                      </Button>
                      <Button variant="ghost" size="icon" className="size-8" disabled={busy || index === items.length - 1} onClick={() => move(index, 1)} aria-label={t("runningOrder.moveDown")} data-testid="running-order-down">
                        <ArrowDown />
                      </Button>
                      <Button variant="ghost" size="icon" className="size-8" disabled={busy} onClick={() => void change(() => api.removeSetlistItem(set.id, item.id))} aria-label={t("runningOrder.remove")} data-testid="running-order-remove">
                        <Trash2 />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          {set.canEdit ? (
            <div className={items.length === 0 ? "px-4 pb-4" : "p-2"}>
              <AddToSet set={set} features={features} onAdded={setSet} />
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* What the date's speakers sent (issue #526), put in the set from here (issue #886). */}
      {set.fromEvent ? <SpeakerFilesCard of={{ setlistId: set.id }} set={set} onAdded={setSet} /> : null}

      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

/** As Songverse names a set: its name and date for a date's set, else its name, else its date. */
function setTitle(set: SetlistDetail, untitled: string, locale: string): string {
  if (set.name && set.fromEvent && set.eventDate) return `${set.name} - ${formatSetDay(set.eventDate, locale)}`;
  if (set.name) return set.name;
  if (set.eventDate) return formatSetDate(set.eventDate, locale, "long");
  return untitled;
}

function itemTitle(item: SetlistItem, untitledText: string, hidden: string): string {
  if (item.request) return item.request.title;
  if (item.text) return item.text.title || untitledText;
  if (item.passage) return item.passage.bible?.abbreviation ? `${item.passage.reference} (${item.passage.bible.abbreviation})` : item.passage.reference;
  if (item.deck) return item.deck.name;
  if (item.quiz) return item.quiz.name;
  return item.song?.title ?? hidden;
}

/** A song's artists (who wrote it, with none) and key, a text's first line, a passage's Bible. */
function itemDetail(item: SetlistItem): string | null {
  if (item.request) return [item.request.artist, item.request.requestedBy?.displayName].filter(Boolean).join(" · ");
  if (item.text) return item.text.title ? (item.text.body.split("\n").find((line) => line.trim()) ?? null) : null;
  if (item.passage) return item.passage.bible?.name ?? null;
  if (!item.song) return null;
  return [songCredit(item.song), item.song.versionName, item.song.key].filter(Boolean).join(" · ") || null;
}

function ItemIcon({ item }: { item: SetlistItem }) {
  const Icon = item.request ? HandHelping : item.text ? Text : item.passage ? BookOpen : item.deck ? Presentation : item.quiz ? ListChecks : Music;
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
}
