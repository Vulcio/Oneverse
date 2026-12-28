import { canEditSetItem, setRows, type SetlistDetail, type SetlistItem, type SetlistSummary, type SongbookSummary, type SongVersionSummary, type TeamSummary } from "@oneverse/core";
import { rowMoved } from "@oneverse/planning/components/set-segments";
import { getRouteApi, Link, useNavigate, useRouter, type LinkProps } from "@tanstack/react-router";
import { ArrowDown, ArrowRight, ArrowUp, ExternalLink, Eye, ListChecks, ListPlus, LogOut, Merge, Music, Star, Trash2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { DropdownMenuItem, DropdownMenuLinkItem, DropdownMenuSeparator } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import type { MenuPlace } from "@oneverse/ui/components/row-menu";
import { toast } from "@oneverse/ui/components/toast";
import { AddToSetPopover } from "#/components/add-to-set";
import { DeleteSongDialog } from "#/components/song-editor/delete-song-dialog";
import { MergeSongDialog } from "#/components/song-editor/merge-song-dialog";
import { SongPeek, type PeekSong } from "#/components/song-peek";
import { apiClient } from "#/lib/api-client";
import { setFavorite, useIsFavorite } from "#/lib/favorites";
import { useMode } from "#/lib/mode";
import { addToQuickSelection, inQuickSelection, removeFromQuickSelection, useQuickSelection } from "#/lib/quick-selection";
import { setItemTitle, setlistTitle } from "#/lib/setlists";

/*
 * What a right click offers on Songverse's rows (issues #868, #942), in the
 * lists and in the sidebar: each hook gives a thing's items, for a RowMenu,
 * and the dialogs they ask in, to be put beside it.
 */

const protectedRoute = getRouteApi("/_protected");
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Open, here or in a new tab: the first two of every menu. */
function OpenItems({ link }: { link: LinkProps }) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuLinkItem render={<Link {...link} />} data-testid="row-menu-open">
        <ArrowRight />
        {t("rowMenu.open")}
      </DropdownMenuLinkItem>
      <DropdownMenuLinkItem render={<Link {...link} target="_blank" />} data-testid="row-menu-open-tab">
        <ExternalLink />
        {t("rowMenu.openTab")}
      </DropdownMenuLinkItem>
    </>
  );
}

interface Asked {
  title: string;
  description: string;
  confirm: string;
  busy: string;
  run: () => Promise<void>;
}

/** Asked before something is deleted or left; what went wrong is said there. */
function useAsk(): { ask: (asked: Asked) => void; dialog: ReactNode } {
  const { t } = useTranslation();
  // Kept while the dialog closes, so its words don't go before it does.
  const [asked, setAsked] = useState<Asked | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await asked?.run();
      setOpen(false);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return {
    ask: (next) => {
      setAsked(next);
      setError(null);
      setOpen(true);
    },
    dialog: (
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent data-testid="row-menu-dialog">
          <DialogHeader>
            <DialogTitle>{asked?.title}</DialogTitle>
            <DialogDescription>{asked?.description}</DialogDescription>
          </DialogHeader>
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t("sets.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void run()} disabled={busy} data-testid="row-menu-confirm">
              {busy ? asked?.busy : asked?.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ),
  };
}

/** After something is deleted or left: off its own page, if that's the one open, then everything read again. */
function useGone() {
  const router = useRouter();
  const navigate = useNavigate();
  return async (path: string, to: LinkProps["to"]) => {
    const { pathname } = router.state.location;
    if (pathname === path || pathname.startsWith(`${path}/`)) await navigate({ to });
    await router.invalidate();
  };
}

/** A song as its row has it; whose it is, where the row knows, for who may delete it. */
export type MenuSong = Pick<SongVersionSummary, "id" | "title"> & Partial<Pick<SongVersionSummary, "ownerScope" | "ownerUserId" | "ownerTeamId">> & Partial<PeekSong>;

/** One's own song, or one of a team one runs. */
const deletes = (song: MenuSong, userId: string, teams: TeamSummary[]) =>
  song.ownerScope === "USER" ? song.ownerUserId === userId : song.ownerScope === "TEAM" && teams.some((team) => team.id === song.ownerTeamId && team.currentUserRole === "ADMIN");

function FavoriteItem({ song, onChange }: { song: MenuSong; onChange?: () => void }) {
  const { t } = useTranslation();
  // Most lists don't say whether it's starred: asked once the menu opens.
  const [read, setRead] = useState<boolean | null>(song.isFavorite ?? null);
  const known = read !== null;
  useEffect(() => {
    if (known) return;
    let current = true;
    apiClient.getSongVersion(song.id).then(
      (detail) => current && setRead(!!detail.isFavorite),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [song.id, known]);
  const on = useIsFavorite(song.id, !!read);
  return (
    <DropdownMenuItem disabled={!known} onClick={() => void setFavorite(song.id, !on).then(onChange, (error: unknown) => toast.error(message(error)))} data-testid="row-menu-favorite">
      <Star className={on ? "fill-amber-400 text-amber-500" : undefined} />
      {t(on ? "library.home.unfavorite" : "library.home.favorite")}
    </DropdownMenuItem>
  );
}

function QuickSelectionItem({ songVersionId }: { songVersionId: string }) {
  const { t } = useTranslation();
  const selection = useQuickSelection();
  const selected = inQuickSelection(selection, songVersionId);
  return (
    <DropdownMenuItem disabled={!selection} onClick={() => void (selected ? removeFromQuickSelection(songVersionId) : addToQuickSelection(songVersionId)).catch((error: unknown) => toast.error(message(error)))} data-testid="row-menu-quick-selection">
      <ListChecks />
      {t(selected ? "quickSelection.remove" : "quickSelection.add")}
    </DropdownMenuItem>
  );
}

/** What gathers a song - its star, a set, the Quick selection - and the set picker, opened where the menu was. */
function useSongGathering(onFavoriteChange?: () => void) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState<{ song: MenuSong; at: MenuPlace } | null>(null);
  const [open, setOpen] = useState(false);
  return {
    items: (song: MenuSong, at: MenuPlace) => (
      <>
        <FavoriteItem song={song} onChange={onFavoriteChange} />
        <DropdownMenuItem
          onClick={() => {
            setAdding({ song, at });
            setOpen(true);
          }}
          data-testid="row-menu-add-to-set"
        >
          <ListPlus />
          {t("sets.addToSet.button")}
        </DropdownMenuItem>
        <QuickSelectionItem songVersionId={song.id} />
      </>
    ),
    popover: adding ? <AddToSetPopover songVersionId={adding.song.id} songTitle={adding.song.title} open={open} onOpenChange={setOpen} anchor={adding.at} align="start" /> : null,
  };
}

/** A song's: looked at, opened, gathered, merged, deleted. */
export function useSongMenu({ onPeek, onFavoriteChange, onDeleted }: {
  /** Its preview, where the list has its own; else this menu's. */
  onPeek?: (song: MenuSong) => void;
  onFavoriteChange?: () => void;
  /** In the bin: for a list that isn't the page's own. */
  onDeleted?: (songVersionId: string) => void;
} = {}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { session, teams } = protectedRoute.useRouteContext();
  const gone = useGone();
  const gathering = useSongGathering(onFavoriteChange);
  const [peek, setPeek] = useState<{ song: PeekSong; from?: string } | null>(null);
  const [deleting, setDeleting] = useState<MenuSong | null>(null);
  const [asking, setAsking] = useState(false);
  const [merging, setMerging] = useState<MenuSong | null>(null);
  const [choosing, setChoosing] = useState(false);
  return {
    /** `link` opens it as its row does; `more`: the list's own, last. */
    items: (song: MenuSong, link: LinkProps, at: MenuPlace, more?: ReactNode) => (
      <>
        <DropdownMenuItem onClick={() => (onPeek ? onPeek(song) : setPeek({ song: { ...song, artists: song.artists ?? [] }, from: (link.search as { from?: string } | undefined)?.from }))} data-testid="row-menu-preview">
          <Eye />
          {t("library.peek.expand")}
        </DropdownMenuItem>
        <OpenItems link={link} />
        <DropdownMenuSeparator />
        {gathering.items(song, at)}
        {more ? (
          <>
            <DropdownMenuSeparator />
            {more}
          </>
        ) : deletes(song, session.userId, teams) ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setMerging(song);
                setChoosing(true);
              }}
              data-testid="row-menu-merge"
            >
              <Merge />
              {t("mergeSongs.action")}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                setDeleting(song);
                setAsking(true);
              }}
              data-testid="row-menu-delete"
            >
              <Trash2 />
              {t("songEditor.deleteSong")}
            </DropdownMenuItem>
          </>
        ) : null}
      </>
    ),
    dialogs: (
      <>
        {gathering.popover}
        {onPeek ? null : <SongPeek songs={peek ? [peek.song] : []} index={peek ? 0 : null} onIndexChange={() => undefined} onClose={() => setPeek(null)} from={peek?.from} onFavoriteChange={onFavoriteChange} />}
        {merging ? (
          <MergeSongDialog
            key={merging.id}
            songVersionId={merging.id}
            title={merging.title}
            open={choosing}
            onOpenChange={setChoosing}
            onMerged={async (kept) => {
              toast.success(t("mergeSongs.merged", { title: kept.title }));
              if (kept.id !== merging.id) {
                onDeleted?.(merging.id);
                await gone(`/library/${merging.id}`, "/library/songs");
              } else await router.invalidate();
            }}
          />
        ) : null}
        {deleting ? (
          <DeleteSongDialog
            key={deleting.id}
            songVersionId={deleting.id}
            title={deleting.title}
            open={asking}
            onOpenChange={setAsking}
            onBinned={async () => {
              setAsking(false);
              onDeleted?.(deleting.id);
              toast.success(t("rowMenu.binned", { title: deleting.title }), { action: { label: t("bin.open"), onClick: () => void router.navigate({ to: "/library/bin" }) } });
              await gone(`/library/${deleting.id}`, "/library/songs");
            }}
            onGiven={async (text) => {
              toast.success(text);
              await router.invalidate();
            }}
          />
        ) : null}
      </>
    ),
  };
}

/** A set's, in a list of sets. */
export function useSetMenu() {
  const { t, i18n } = useTranslation();
  const { ask, dialog } = useAsk();
  const gone = useGone();
  return {
    items: (set: SetlistSummary) => (
      <>
        <OpenItems link={{ to: "/sets/$setlistId", params: { setlistId: set.id } }} />
        {set.canLeave ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                ask({
                  title: t("sets.confirmLeave"),
                  description: t("sets.confirmLeaveDescription"),
                  confirm: t("sets.leaveSet"),
                  busy: t("sets.leaving"),
                  run: async () => {
                    await apiClient.leaveSetlist(set.id);
                    await gone(`/sets/${set.id}`, "/sets");
                  },
                })
              }
              data-testid="row-menu-leave"
            >
              <LogOut />
              {t("sets.leaveSet")}
            </DropdownMenuItem>
          </>
        ) : null}
        {set.canManage ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() =>
                ask({
                  title: t("rowMenu.deleteTitle", { title: setlistTitle(set, t, i18n.language) }),
                  description: t("sets.confirmDeleteDescription"),
                  confirm: t("sets.deleteSet"),
                  busy: t("sets.deleting"),
                  run: async () => {
                    await apiClient.deleteSetlist(set.id);
                    await gone(`/sets/${set.id}`, "/sets");
                  },
                })
              }
              data-testid="row-menu-delete"
            >
              <Trash2 />
              {t("sets.deleteSet")}
            </DropdownMenuItem>
          </>
        ) : null}
      </>
    ),
    dialogs: dialog,
  };
}

/** What's in a set: opened as its row does, moved a place, taken out - and, a song of one's library, gathered. */
export function useSetItemMenu({ set, onReorder, onRemove, asks = false }: {
  set: SetlistDetail | null;
  onReorder: (set: SetlistDetail, ids: string[]) => void;
  onRemove: (itemId: string) => void | Promise<void>;
  /** Asked before it's taken out: in the sidebar, where a slip of the hand is during a service. */
  asks?: boolean;
}) {
  const { t } = useTranslation();
  const { mode } = useMode();
  const { ask, dialog } = useAsk();
  const gathering = useSongGathering();
  const moveItem = (item: SetlistItem, by: -1 | 1, icon: ReactNode, label: string, testId: string) => {
    const moved = set ? rowMoved(set, setRows(set), item.id, by) : null;
    return (
      <DropdownMenuItem disabled={!moved} onClick={() => moved && onReorder(moved.set, moved.ids)} data-testid={testId}>
        {icon}
        {label}
      </DropdownMenuItem>
    );
  };
  return {
    items: (itemId: string, at: MenuPlace, link?: LinkProps) => {
      const item = set?.items.find((one) => one.id === itemId);
      if (!set || !item) return null;
      const params = { setlistId: set.id, itemId: item.id };
      return (
        <>
          <OpenItems link={link ?? { to: mode === "live" ? "/sets/$setlistId/live/$itemId" : "/sets/$setlistId/songs/$itemId", params }} />
          {item.song && item.inLibrary ? (
            <>
              <DropdownMenuLinkItem render={<Link to="/library/$songVersionId" params={{ songVersionId: item.song.id }} />} data-testid="row-menu-song">
                <Music />
                {t("rowMenu.openSong")}
              </DropdownMenuLinkItem>
              <DropdownMenuSeparator />
              {gathering.items({ id: item.song.id, title: item.song.title }, at)}
            </>
          ) : null}
          {canEditSetItem(set, item) ? (
            <>
              <DropdownMenuSeparator />
              {moveItem(item, -1, <ArrowUp />, t("rowMenu.moveUp"), "row-menu-up")}
              {moveItem(item, 1, <ArrowDown />, t("rowMenu.moveDown"), "row-menu-down")}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  asks
                    ? ask({
                        title: t("rowMenu.removeTitle", { title: setItemTitle(item, t) }),
                        description: t("rowMenu.removeDescription"),
                        confirm: t("sets.removeFromSet"),
                        busy: t("rowMenu.removing"),
                        run: async () => onRemove(item.id),
                      })
                    : void onRemove(item.id)
                }
                data-testid="row-menu-remove"
              >
                <X />
                {t("sets.removeFromSet")}
              </DropdownMenuItem>
            </>
          ) : null}
        </>
      );
    },
    dialogs: (
      <>
        {gathering.popover}
        {dialog}
      </>
    ),
  };
}

/** A songbook's, in a list of songbooks. */
export function useSongbookMenu() {
  const { t } = useTranslation();
  const { ask, dialog } = useAsk();
  const gone = useGone();
  return {
    items: (book: SongbookSummary) => (
      <>
        <OpenItems link={{ to: "/songbooks/$songbookId", params: { songbookId: book.id } }} />
        {book.sharedWithMe ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                void apiClient
                  .leaveSharedSongbook(book.id)
                  .then(() => gone(`/songbooks/${book.id}`, "/songbooks"))
                  .catch((error: unknown) => toast.error(message(error)))
              }
              data-testid="row-menu-leave"
            >
              <LogOut />
              {t("songbookSharing.leave")}
            </DropdownMenuItem>
          </>
        ) : null}
        {book.access === "own" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() =>
                ask({
                  title: t("rowMenu.deleteTitle", { title: book.name }),
                  description: t("rowMenu.deleteSongbookDescription"),
                  confirm: t("songbooks.deleteSongbook"),
                  busy: t("songbooks.deleting"),
                  run: async () => {
                    await apiClient.deleteSongbook(book.id);
                    await gone(`/songbooks/${book.id}`, "/songbooks");
                  },
                })
              }
              data-testid="row-menu-delete"
            >
              <Trash2 />
              {t("songbooks.deleteSongbook")}
            </DropdownMenuItem>
          </>
        ) : null}
      </>
    ),
    dialogs: dialog,
  };
}
