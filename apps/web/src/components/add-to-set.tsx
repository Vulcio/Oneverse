import { playedTooOften, type SetForSong } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { Check, ListPlus, Plus } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";
import { setlistTitle, setOwnerLabel } from "#/lib/setlists";
import { useAddSongToSet } from "#/components/set-team-access";
import { RecentPlaysLine } from "#/components/recent-plays";
import { NewSongBadge, SungLine } from "@oneverse/planning/components/sung-line";
import { addToQuickSelection, inQuickSelection, removeFromQuickSelection, useQuickSelection } from "#/lib/quick-selection";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * Add to set, on a song (issue #330): the sets you can change that aren't
 * over, soonest first. One it's in already is ticked, one it can't go in
 * (a team set and a song that isn't the team's) says so; picking another
 * puts the song at its end - one of your own going into a team's set asks
 * to share it with the team or move it there first (issue #331). New set…
 * makes one with the song in it.
 */
export function AddToSetButton({ songVersionId, songTitle, className, labelClassName }: { songVersionId: string; songTitle: string; className?: string; labelClassName?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const adding = useAdding();
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button type="button" variant="outline" className={className} aria-label={t("sets.addToSet.button")} data-testid="add-to-set">
              <ListPlus />
              <span className={labelClassName}>{t("sets.addToSet.button")}</span>
            </Button>
          }
        />
        <PopoverContent align="end" className="w-80 p-0" data-testid="add-to-set-list">
          {open ? <SetChoices songVersionId={songVersionId} songTitle={songTitle} adding={adding} /> : null}
        </PopoverContent>
      </Popover>
      {adding.dialog}
    </>
  );
}

/**
 * The same list, opened from elsewhere - the song editor's More menu on a
 * narrower screen - and shown by `anchor`.
 */
export function AddToSetPopover({ songVersionId, songTitle, open, onOpenChange, anchor, align = "end" }: { songVersionId: string; songTitle: string; open: boolean; onOpenChange: (open: boolean) => void } & Pick<ComponentProps<typeof PopoverContent>, "anchor" | "align">) {
  const adding = useAdding();
  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverContent align={align} anchor={anchor} className="w-80 p-0" data-testid="add-to-set-list">
          {open ? <SetChoices songVersionId={songVersionId} songTitle={songTitle} adding={adding} /> : null}
        </PopoverContent>
      </Popover>
      {adding.dialog}
    </>
  );
}

/**
 * The same, as a small button on a song found by the search box (Ctrl K):
 * `onLeave` closes the search when a set is opened from it.
 */
export function AddToSetIconButton({
  songVersionId,
  songTitle,
  onLeave,
  className = "flex h-7 items-center rounded-md border bg-background px-2 text-foreground hover:bg-accent [&_svg]:size-3.5",
  testId = "search-add-to-set",
}: {
  songVersionId: string;
  songTitle: string;
  onLeave?: () => void;
  /** Its looks elsewhere: on a card in the Library (issue #434). */
  className?: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const adding = useAdding();
  return (
    // Clicks in the list stay in it, rather than opening the song (React carries them out of the portal).
    <span className="flex shrink-0" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={t("sets.addToSet.button")}
              title={t("sets.addToSet.button")}
              className={className}
              data-testid={testId}
            />
          }
        >
          <ListPlus />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0" data-testid="add-to-set-list">
          {open ? <SetChoices songVersionId={songVersionId} songTitle={songTitle} adding={adding} onLeave={onLeave} /> : null}
        </PopoverContent>
      </Popover>
      {adding.dialog}
    </span>
  );
}

/**
 * Adding from the list, through the shared add (its dialog outside the
 * popover, which closes as it opens): the sets the song went in since.
 */
function useAdding() {
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const add = useAddSongToSet((set) => setAdded((current) => new Set(current).add(set.id)));
  return { ...add, added };
}

function SetChoices({ songVersionId, songTitle, adding, onLeave }: { songVersionId: string; songTitle: string; adding: ReturnType<typeof useAdding>; onLeave?: () => void }) {
  const { t, i18n } = useTranslation();
  const [sets, setSets] = useState<SetForSong[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { add, addingId, added } = adding;
  const error = loadError ?? adding.error;

  useEffect(() => {
    let cancelled = false;
    apiClient
      .setsForSong(songVersionId)
      .then((found) => !cancelled && setSets(found))
      .catch((err: unknown) => !cancelled && setLoadError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [songVersionId]);

  return (
    <div className="flex flex-col">
      <p className="border-b px-3 py-2 text-sm font-medium">{t("sets.addToSet.title")}</p>
      <QuickSelectionChoice songVersionId={songVersionId} />
      {error ? <FieldError className="px-3 py-2">{error}</FieldError> : null}
      {sets === null ? (
        error ? null : <p className="px-3 py-2 text-sm text-muted-foreground">{t("sets.addToSet.loading")}</p>
      ) : sets.length === 0 ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">{t("sets.addToSet.none")}</p>
      ) : (
        <ul className="max-h-80 overflow-y-auto py-1">
          {sets.map((found) => {
            const set = added.has(found.id) && !found.hasSong ? { ...found, hasSong: true, itemCount: found.itemCount + 1 } : found;
            const title = setlistTitle(set, t, i18n.language);
            const detail = set.hasSong
              ? t("sets.addToSet.inIt")
              : !set.canAddSong
                ? t("sets.addToSet.notAddable")
                : [setOwnerLabel(set, t), t("nav.itemCount", { count: set.itemCount })].join(" · ");
            const sung = !set.hasSong && set.canAddSong ? set.sung : null;
            // A team set: how often the song was played in the team's sets lately (issue #335) - it still goes in.
            const plays = set.recentPlays && set.recentPlays.count > 0 && !set.hasSong && set.canAddSong ? set.recentPlays : null;
            return (
              <li key={set.id} className="flex items-center gap-1 px-1">
                <button
                  type="button"
                  disabled={set.hasSong || !set.canAddSong || addingId !== null}
                  onClick={() => void add(set, songVersionId, songTitle)}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:hover:bg-transparent",
                    !set.canAddSong && !set.hasSong && "opacity-60",
                  )}
                  data-testid="add-to-set-choice"
                  data-set-id={set.id}
                  data-state={set.hasSong ? "in" : set.canAddSong ? "addable" : "refused"}
                >
                  <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">{set.hasSong ? <Check className="text-primary" /> : <Plus className="text-muted-foreground" />}</span>
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="truncate">{title}</span>
                      <NewSongBadge sung={sung} />
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{detail}</span>
                    {/* How often its team or organisation sang it (issue #1077), unless it's past the team's limit. */}
                    {sung && !(plays && playedTooOften(plays)) ? sung.isNew ? null : <SungLine sung={sung} className="block truncate" /> : plays ? <RecentPlaysLine plays={plays} className="truncate" /> : null}
                  </span>
                </button>
                {set.hasSong ? (
                  <Button variant="ghost" size="sm" render={<Link to="/sets/$setlistId" params={{ setlistId: set.id }} onClick={onLeave} />}>
                    {t("sets.addToSet.open")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t p-1">
        <Link
          to="/sets/new"
          search={{ song: songVersionId }}
          onClick={onLeave}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
          data-testid="add-to-new-set"
        >
          <Plus className="text-muted-foreground" />
          {t("sets.addToSet.newSet")}
        </Link>
      </div>
    </div>
  );
}

/** The Quick selection (issue #334), first: in or out, and how many songs it holds. */
function QuickSelectionChoice({ songVersionId }: { songVersionId: string }) {
  const { t } = useTranslation();
  const selection = useQuickSelection();
  const [busy, setBusy] = useState(false);
  const selected = inQuickSelection(selection, songVersionId);
  return (
    <div className="border-b px-1 py-1">
      <button
        type="button"
        disabled={busy || !selection}
        aria-pressed={selected}
        onClick={() => {
          setBusy(true);
          void (selected ? removeFromQuickSelection(songVersionId) : addToQuickSelection(songVersionId)).finally(() => setBusy(false));
        }}
        className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="add-to-quick-selection"
        data-state={selected ? "in" : "out"}
      >
        <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">{selected ? <Check className="text-primary" /> : <ListPlus className="text-muted-foreground" />}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm">{t("quickSelection.title")}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {selected ? t("quickSelection.inItRemove") : t("quickSelection.count", { count: selection?.songs.length ?? 0 })}
          </span>
        </span>
      </button>
    </div>
  );
}
