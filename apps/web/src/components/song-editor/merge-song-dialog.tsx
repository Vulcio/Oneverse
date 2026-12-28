import { songCredit, type MergeableSong, type SongToMerge } from "@oneverse/core";
import type { TFunction } from "i18next";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { SongPicker } from "#/components/song-picker";
import { apiClient } from "#/lib/api-client";

const nameOf = (song: MergeableSong) => (song.versionName ? `${song.title} (${song.versionName})` : song.title);

/** Whose it is, as the two songs to merge are often told apart by it. */
function ownerOf(song: MergeableSong, t: TFunction): string {
  if (song.ownerScope === "GLOBAL") return t("mergeSongs.catalogue");
  return song.ownerScope === "USER" ? t("mergeSongs.mine") : (song.ownerName ?? "");
}

/** What's on a song, the empty kinds left out: "3 sets · 12 times sung". */
function contentsOf(song: SongToMerge, t: TFunction): string[] {
  const kinds: [number, string][] = [
    [song.sets, t("mergeSongs.sets", { count: song.sets })],
    [song.plays, t("mergeSongs.plays", { count: song.plays })],
    [song.songbooks, t("mergeSongs.songbooks", { count: song.songbooks })],
    [song.files, t("mergeSongs.files", { count: song.files })],
    [song.arrangements, t("mergeSongs.versions", { count: song.arrangements })],
    [song.notes, t("mergeSongs.notes", { count: song.notes })],
  ];
  return kinds.filter(([count]) => count > 0).map(([, text]) => text);
}

/**
 * Making one song of two that are the same (issue #1034): the other is picked
 * among the look-alikes or searched for, then which of the two to keep, with
 * what moves to it said before it's done, as it can't be undone.
 */
export function MergeSongDialog({
  songVersionId,
  title,
  open,
  onOpenChange,
  unsaved = false,
  onMerged,
}: {
  songVersionId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The page has changes to this song that aren't saved: they'd be lost. */
  unsaved?: boolean;
  /** `kept`: the song they both are now. */
  onMerged: (kept: { id: string; title: string }) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const [lookAlikes, setLookAlikes] = useState<MergeableSong[] | null>(null);
  const [pair, setPair] = useState<SongToMerge[] | null>(null);
  const [keptId, setKeptId] = useState(songVersionId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || unsaved) return;
    setLookAlikes(null);
    setPair(null);
    setError(null);
    let current = true;
    apiClient.listSongDuplicates(songVersionId).then(
      (found) => current && setLookAlikes(found),
      () => current && setLookAlikes([]),
    );
    return () => {
      current = false;
    };
  }, [open, unsaved, songVersionId]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const choose = (otherId: string) =>
    void run(async () => {
      const both = await apiClient.previewSongMerge(songVersionId, otherId);
      setPair(both);
      // This one, unless only the other can be kept.
      setKeptId((both.find((song) => !song.ifKept.refused) ?? both[0]).id);
    });

  const kept = pair?.find((song) => song.id === keptId);
  const other = pair?.find((song) => song.id !== keptId);
  const moves = other ? contentsOf(other, t) : [];

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent data-testid="merge-song-dialog">
        <DialogHeader>
          <DialogTitle>{t(pair ? "mergeSongs.whichTitle" : "mergeSongs.title")}</DialogTitle>
          <DialogDescription>{pair ? t("mergeSongs.whichDescription") : t("mergeSongs.description", { title })}</DialogDescription>
        </DialogHeader>
        {unsaved ? (
          <p className="text-sm">{t("mergeSongs.unsaved")}</p>
        ) : pair && kept && other ? (
          <>
            <div role="radiogroup" aria-label={t("mergeSongs.whichTitle")} className="grid gap-2 sm:grid-cols-2">
              {pair.map((song) => (
                <label
                  key={song.id}
                  className={cn("flex min-w-0 flex-col gap-1 rounded-md border p-3 text-sm", song.id === keptId && "border-primary ring-1 ring-primary", song.ifKept.refused ? "opacity-70" : "cursor-pointer")}
                  data-testid="merge-song-choice"
                >
                  <span className="flex items-start gap-2 font-medium">
                    <input type="radio" name="merge-song-kept" className="mt-1" checked={song.id === keptId} disabled={busy || !!song.ifKept.refused} onChange={() => setKeptId(song.id)} />
                    <span className="min-w-0 break-words">{nameOf(song)}</span>
                  </span>
                  <span className="text-muted-foreground">{[songCredit(song), ownerOf(song, t), song.key].filter(Boolean).join(" · ")}</span>
                  <span className="text-muted-foreground">{contentsOf(song, t).join(" · ") || t("mergeSongs.nothingOnIt")}</span>
                  {song.ifKept.refused ? <span className="text-destructive">{t(`mergeSongs.refused.${song.ifKept.refused}`)}</span> : null}
                </label>
              ))}
            </div>
            {kept.ifKept.refused ? null : (
              <ul className="list-disc pl-5 text-sm" data-testid="merge-song-summary">
                {moves.length > 0 ? <li>{t("mergeSongs.moves", { what: moves.join(", ") })}</li> : null}
                {kept.ifKept.chart === "SAME" ? null : <li>{t(`mergeSongs.chart.${kept.ifKept.chart}`)}</li>}
                <li>{t("mergeSongs.details")}</li>
                <li className="font-medium">{t("mergeSongs.deleted")}</li>
              </ul>
            )}
          </>
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            {lookAlikes === null ? (
              <Spinner />
            ) : lookAlikes.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">{t("mergeSongs.lookAlikes")}</p>
                <ul className="flex flex-col divide-y rounded-md border">
                  {lookAlikes.map((song) => (
                    <li key={song.id}>
                      <button type="button" disabled={busy} onClick={() => choose(song.id)} className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-accent" data-testid="merge-song-look-alike">
                        <span className="font-medium">{nameOf(song)}</span>
                        <span className="text-muted-foreground">{[songCredit(song), ownerOf(song, t)].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("mergeSongs.noLookAlikes")}</p>
            )}
            <SongPicker
              onPick={(song) => choose(song.id)}
              placeholder={t("mergeSongs.search")}
              empty={t("mergeSongs.searchNone")}
              exclude={new Set([songVersionId])}
              disabled={busy}
              limit={8}
              testIds={{ input: "merge-song-search", item: "merge-song-found" }}
            />
          </div>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter className="flex-wrap gap-2">
          {pair ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setPair(null)}>
              {t("mergeSongs.another")}
            </Button>
          ) : null}
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("mergeSongs.cancel")}
          </Button>
          {kept && other ? (
            <Button
              type="button"
              variant="destructive"
              disabled={busy || !!kept.ifKept.refused}
              data-testid="merge-song-confirm"
              onClick={() =>
                void run(async () => {
                  const { id } = await apiClient.mergeSong(other.id, kept.id);
                  onOpenChange(false);
                  await onMerged({ id, title: kept.title });
                })
              }
            >
              {busy ? t("mergeSongs.merging") : t("mergeSongs.merge")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
