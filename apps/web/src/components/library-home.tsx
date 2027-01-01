import { songCredit } from "@oneverse/core";
import type { LibraryHome, SongVersionSummary } from "@oneverse/core";
import { Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Maximize2, Music2, Star } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { PrivateMark as Mark } from "@oneverse/ui/components/private-mark";
import { RowMenu, menuRow } from "@oneverse/ui/components/row-menu";
import { cn } from "@oneverse/ui/lib/utils";
import { AddToSetIconButton } from "#/components/add-to-set";
import { FavoriteButton } from "#/components/favorite-button";
import { useSongMenu } from "#/components/row-menus";
import { SongContents } from "#/components/song-contents";
import { SongPeek } from "#/components/song-peek";
import { useIsFavorite } from "#/lib/favorites";
import { COVER_ARTIST_SIZE, COVER_LINE_HEIGHT, COVER_MARGIN, COVER_TITLE_BOTTOM, coverColors, fitCoverTitle, initialsOf } from "#/lib/song-cover";

/** A song as a card shows it; `imageUrl` for when songs have images of their own. */
type CardSong = Pick<SongVersionSummary, "id" | "title" | "artists"> & Partial<Pick<SongVersionSummary, "ownerScope" | "ownerUserId" | "ownerTeamId" | "writtenBy" | "isFavorite" | "tags" | "contents" | "songbookReferences" | "versionName">> & { workId?: string; imageUrl?: string | null; private?: boolean };

/**
 * A song's cover (issue #81): its image when it has one; else a cover of
 * its own - a colour from its title, with the title and artist on it
 * (initials when small) - so a shelf never shows an empty box.
 */
export function SongCover({ song, className, size = "card" }: { song: CardSong; className?: string; size?: "card" | "small" | "large" }) {
  if (!song.private) return <CoverImage song={song} className={className} size={size} />;
  // Only its owner can see it (issue #172): a lock in a corner.
  return (
    <span className="relative block w-full">
      <CoverImage song={song} className={className} size={size} />
      <PrivateMark className={cn("absolute rounded-full bg-black/55 text-white", size === "small" ? "-top-1 -right-1 p-0.5" : "top-1.5 right-1.5 p-1")} iconClassName={size === "small" ? "size-2.5" : "size-3.5"} />
    </span>
  );
}

/** "Private - only you can see it" (issue #172): a lock, with its words on hover and for screen readers. */
export function PrivateMark({ className, iconClassName }: { className?: string; iconClassName?: string }) {
  const { t } = useTranslation();
  return <Mark label={t("library.private")} className={className} iconClassName={iconClassName} />;
}

function CoverImage({ song, className, size }: { song: CardSong; className?: string; size: "card" | "small" | "large" }) {
  const width = size === "small" ? 64 : size === "large" ? 640 : 320;
  if (song.imageUrl) {
    return <img src={`${song.imageUrl}&w=${width}`} alt="" loading="lazy" data-testid="song-image" className={cn("aspect-square w-full rounded-lg object-cover", className)} />;
  }
  const [from, to] = coverColors(song.title);
  if (size === "small") {
    return (
      <div aria-hidden data-testid="song-cover" className={cn("flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg text-white", className)} style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}>
        <span className="text-[0.625rem] font-semibold">{initialsOf(song.title)}</span>
      </div>
    );
  }
  // The title as big as it fits, sitting on the artist's line at the foot (issue #173): the top corners stay free
  // for the card's buttons and its lock. Sized to the cover's width.
  const title = fitCoverTitle(song.title);
  const artist = songCredit(song);
  return (
    <div
      aria-hidden
      data-testid="song-cover"
      className={cn("@container relative aspect-square w-full overflow-hidden rounded-lg text-white", className)}
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {/* Sized in cqw: the cover's own width (its container), so a card and the artwork card look alike. The words are
          drawn from data-line (CSS content), so they aren't the page's text twice: the card's name is under it. */}
      {title.lines.length > 0 ? (
        <span className="absolute flex flex-col justify-end font-bold drop-shadow-sm" style={{ left: `${COVER_MARGIN * 100}cqw`, right: `${COVER_MARGIN * 100}cqw`, top: `${COVER_MARGIN * 100}cqw`, bottom: `${COVER_TITLE_BOTTOM * 100}cqw`, fontSize: `${title.size * 100}cqw`, lineHeight: COVER_LINE_HEIGHT }} data-testid="song-cover-title">
          {title.lines.map((line, index) => (
            <span key={index} className="block overflow-hidden whitespace-nowrap before:content-[attr(data-line)]" data-line={line} />
          ))}
        </span>
      ) : (
        <Music2 className="absolute inset-0 m-auto size-1/4" />
      )}
      {artist ? (
        <span className="absolute truncate font-medium opacity-85 before:content-[attr(data-line)] drop-shadow-sm" style={{ left: `${COVER_MARGIN * 100}cqw`, right: "22cqw", bottom: `${COVER_MARGIN * 100}cqw`, fontSize: `${COVER_ARTIST_SIZE * 100}cqw`, lineHeight: 1.2 }} data-testid="song-cover-artist" data-line={artist} />
      ) : null}
      <Music2 className="absolute opacity-60" style={{ right: `${COVER_MARGIN * 100}cqw`, bottom: `${COVER_MARGIN * 100}cqw`, width: "9cqw", height: "9cqw" }} />
    </div>
  );
}

/** How long a finger stays on a card before its preview opens (ms), and how far it may move meanwhile (px). */
const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP = 10;

/** A small round button over a card's cover. */
const CARD_ACTION = "flex size-7 items-center justify-center rounded-full bg-secondary text-secondary-foreground shadow-sm outline-none hover:bg-secondary/80 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5";

/** What comes over a card's cover with the mouse or the keyboard, or while its set picker is open. */
const CARD_HOVER = "opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 has-[[aria-expanded=true]]:opacity-100";

/**
 * A song on a shelf: its cover and name open it. With a mouse or the
 * keyboard, three small buttons come over the cover (issue #434): star it,
 * add it to a set, look at it without leaving (`onPeek`). A touch screen has
 * no hover: a long press opens that preview, where the same actions are.
 * A right click has them in its menu (issue #942).
 */
function SongCard({ song, from, onPeek, onFavoriteChange }: { song: CardSong; from?: string; onPeek: () => void; onFavoriteChange: () => void }) {
  const { t } = useTranslation();
  const artists = songCredit(song);
  const favorite = useIsFavorite(song.id, !!song.isFavorite);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  // A long press opened the preview: the click that ends it isn't the link's.
  const pressed = useRef(false);
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);
  return (
    <div
      className="group/card relative w-36 shrink-0 snap-start [--menu-row-outline:2px] [-webkit-touch-callout:none] sm:w-40"
      data-testid="song-card"
      data-song={song.id}
      {...menuRow(song.id)}
      onPointerDown={(event) => {
        pressed.current = false;
        if (event.pointerType !== "touch") return;
        cancelPress();
        press.current = {
          x: event.clientX,
          y: event.clientY,
          timer: setTimeout(() => {
            press.current = null;
            pressed.current = true;
            onPeek();
          }, LONG_PRESS_MS),
        };
      }}
      onPointerMove={(event) => {
        if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > LONG_PRESS_SLOP) cancelPress();
      }}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onContextMenu={(event) => {
        // A touch screen's own menu for a long press on a link: the preview has what one wants there.
        if (!pressed.current && !press.current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClickCapture={(event) => {
        if (!pressed.current) return;
        pressed.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <Link
        to="/library/$songVersionId"
        params={{ songVersionId: song.id }}
        search={from ? { from } : {}}
        className="flex flex-col gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        draggable={false}
      >
        <SongCover song={song} className="transition-transform group-hover/card:scale-[1.02]" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium group-hover/card:underline">{song.title}</span>
          {artists ? <span className="truncate text-xs text-muted-foreground">{artists}</span> : null}
          {/* What it has (issue #1102). */}
          <SongContents contents={song.contents} className="mt-1" />
        </span>
      </Link>
      {/* Over the cover's top left (the lock of a private song is on its right). The star stays once the song is a
          favorite (issue #445); the rest come with the mouse or the keyboard. Not on a touch screen: see the long press. */}
      <div className="absolute top-1.5 left-1.5 flex items-center gap-1" data-testid="song-card-actions">
        <div className={cn("hidden can-hover:block", favorite ? undefined : CARD_HOVER)} data-testid="song-card-star">
          <FavoriteButton songVersionId={song.id} initial={!!song.isFavorite} variant="card" onChange={onFavoriteChange} />
        </div>
        <div className={cn("hidden items-center gap-1 can-hover:flex", CARD_HOVER)} data-testid="song-card-more">
          <AddToSetIconButton songVersionId={song.id} songTitle={song.title} className={CARD_ACTION} testId="song-card-add-to-set" />
          <button type="button" className={CARD_ACTION} aria-label={t("library.peek.expand")} title={t("library.peek.expand")} onClick={onPeek} data-testid="song-card-expand">
            <Maximize2 />
          </button>
        </div>
        {favorite ? (
          // A touch screen's star: shown, not pressed (the long press's preview has the button).
          <span className={cn(CARD_ACTION, "can-hover:hidden")} data-testid="song-card-favorite-mark">
            <Star className="fill-amber-400 text-amber-500" aria-hidden />
            <span className="sr-only">{t("library.home.favorites")}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Whether a shelf can scroll back or on (issue #94), kept up to date as it
 * scrolls or its width changes.
 */
function useScrollEnds() {
  const ref = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ back: false, on: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const back = el.scrollLeft > 1;
    const on = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEnds((was) => (was.back === back && was.on === on ? was : { back, on }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [update]);
  const scroll = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.9, behavior: "smooth" });
  return { ref, ends, scroll };
}

function Shelf({ id, title, songs, more, from }: { id: string; title: string; songs: CardSong[]; more?: ReactNode; from?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { ref, ends, scroll } = useScrollEnds();
  // The song looked at without leaving the shelf (issue #434), by its place in it.
  const [peek, setPeek] = useState<string | null>(null);
  const peekIndex = peek === null ? -1 : songs.findIndex((song) => song.id === peek);
  // A star given or taken: the Favorites shelf follows.
  const refresh = () => void router.invalidate();
  const menu = useSongMenu({ onPeek: (song) => setPeek(song.id), onFavoriteChange: refresh });
  // Its songs in another order (a song just opened leads Recently viewed): back to the start. Otherwise the browser
  // keeps the card that was first in place (scroll snapping), pushing the new first one out past the column's edge.
  const order = songs.map((song) => song.id).join();
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollLeft = 0;
  }, [order]);
  return (
    <section className="flex flex-col gap-3" aria-labelledby={`shelf-${id}`} data-testid={`shelf-${id}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={`shelf-${id}`} className="text-lg font-semibold">
          {title}
        </h2>
        <div className="flex items-center gap-2">
          {more}
          {ends.back || ends.on ? (
            // Touch screens swipe: the buttons are for a mouse (issue #94).
            <div className="hidden items-center gap-1 [@media(any-pointer:fine)]:flex">
              <Button variant="outline" size="icon" className="size-7 rounded-full" disabled={!ends.back} onClick={() => scroll(-1)} aria-label={t("library.home.scrollBack", { title })} data-testid="shelf-back">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" size="icon" className="size-7 rounded-full" disabled={!ends.on} onClick={() => scroll(1)} aria-label={t("library.home.scrollOn", { title })} data-testid="shelf-on">
                <ChevronRight className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      <RowMenu
        touch={false}
        testId="song-menu"
        items={(id, at) => {
          const song = songs.find((one) => one.id === id);
          return song ? menu.items(song, { to: "/library/$songVersionId", params: { songVersionId: id }, search: from ? { from } : {} }, at) : null;
        }}
      >
      <div ref={ref} data-testid="shelf-row" className="bleed-x flex snap-x gap-4 overflow-x-auto pt-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {songs.map((song) => (
          <SongCard key={song.id} song={song} from={from} onPeek={() => setPeek(song.id)} onFavoriteChange={refresh} />
        ))}
      </div>
      </RowMenu>
      {menu.dialogs}
      <SongPeek
        songs={songs}
        index={peekIndex < 0 ? null : peekIndex}
        onIndexChange={(index) => setPeek(songs[index]?.id ?? null)}
        onClose={() => setPeek(null)}
        from={from}
        onFavoriteChange={refresh}
        finalFocus={(id) => {
          // Back on the card of the song last shown, scrolled to.
          const link = ref.current?.querySelector<HTMLElement>(`[data-song="${CSS.escape(id)}"] a`) ?? null;
          link?.scrollIntoView({ block: "nearest", inline: "nearest" });
          return link;
        }}
      />
    </section>
  );
}

function SeeAll({ children, ...link }: { children: ReactNode; search: Record<string, string | boolean> }) {
  return (
    <Link to="/library/songs" search={link.search} className="flex items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
      {children}
      <ChevronRight className="size-4" />
    </Link>
  );
}

/**
 * The Library's home (issue #81), above its list: newly added, recently
 * viewed, favorites and what's popular in the user's teams. A shelf with
 * nothing on it isn't shown.
 */
export function LibraryShelves({ home }: { home: LibraryHome }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8" data-testid="library-home">
      {home.newest.length > 0 ? (
        <Shelf id="newest" title={t("library.home.newest")} songs={home.newest} from="sort=createdAt&dir=desc" more={<SeeAll search={{ sort: "createdAt", dir: "desc" }}>{t("library.home.seeAll")}</SeeAll>} />
      ) : null}
      {home.recent.length > 0 ? <Shelf id="recent" title={t("library.home.recent")} songs={home.recent} /> : null}
      {home.favorites.length > 0 ? (
        <Shelf id="favorites" title={t("library.home.favorites")} songs={home.favorites} from="favorites=true" more={<SeeAll search={{ favorites: true }}>{t("library.home.seeAll")}</SeeAll>} />
      ) : null}
      {home.popular.length > 0 ? <Shelf id="popular" title={t("library.home.popular")} songs={home.popular} /> : null}
    </div>
  );
}
