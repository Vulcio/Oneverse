import { tagLabel, tagMatchesQuery, tagPickerGroups, type LocaleValue, type Tag, type TagCount } from "@oneverse/core";
import { deckYouTubePicture, defaultPassageBooks, foldSearchWords, formatSongbookReference, partialEntryDigits, searchedYouTubeLink, SONGBOOK_HIT_LIMITS, suggestPassages, type LyricsMatch, type SongbookEntryHit } from "@oneverse/core";
import { useNavigate, useRouteContext, useRouter, useRouterState } from "@tanstack/react-router";
import { BookOpen, BookText, Hash, LayoutGrid, ListEnd, ListMusic, ListPlus, Music, Quote, RadioTower, Search, Tag as TagIcon, Users, Video, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMyOrganizations } from "@oneverse/planning/organizations";
import { appHref } from "@oneverse/app/apps";
import { useAppName, useApps } from "@oneverse/app/components/app-switcher";
import { apiClient } from "#/lib/api-client";
import { bibleTurnedOn } from "#/lib/bible";
import { useInLyrics } from "#/lib/lyrics-search";
import { useSongSearch } from "#/lib/song-search";
import { LyricsSnippet } from "#/components/lyrics-snippet";
import { AddToSetIconButton } from "#/components/add-to-set";
import { useMode } from "#/lib/mode";
import { joinSync, leadSync, setSyncLevel, useSync } from "#/lib/sync-client";
import { formatSetDate, setlistTitle, todayIso } from "#/lib/setlists";
import { Command, CommandDialog, CommandDialogClose, CommandDialogTrigger, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@oneverse/ui/components/command";
import { cn } from "@oneverse/ui/lib/utils";

const SONG_LIMIT = 8;
const OTHER_LIMIT = 5;
// Songbook references beside a song: the first two, then "+2".
const SHOWN_REFERENCES = 2;

type Kind = "youtube" | "live" | "passages" | "entries" | "entriesPrefix" | "entriesContains" | "songs" | "lyrics" | "tags" | "sets" | "songbooks" | "teams" | "apps";
interface Result {
  kind: Kind;
  id: string;
  label: string;
  detail: string | null;
  open: () => void;
  /** A song's places in the player's songbooks, on the right of its row (issue #213). */
  references?: string[];
  /** A song, in Live in a set they can change (issue #199): added after the song playing, or at the end. */
  add?: (where: "next" | "end") => void;
  /** A song, anywhere else: Add to set, with the sets one can change (issue #330). */
  songId?: string;
  /** Found in the lyrics: the line, shown under the title. */
  lyrics?: LyricsMatch;
}
const ICONS: Record<Kind, LucideIcon> = { youtube: Video, live: RadioTower, passages: BookText, entries: Hash, entriesPrefix: Hash, entriesContains: Hash, songs: Music, lyrics: Quote, tags: TagIcon, sets: ListMusic, songbooks: BookOpen, teams: Users, apps: LayoutGrid };


/**
 * Search across songs, sets, songbooks and teams (issue #48), in the header
 * of every mode: a search box on a wide screen, a magnifying glass on a
 * phone, and Ctrl K / ⌘ K anywhere. In Live, a song opens full screen, to
 * pull up one the leader calls that isn't in the set - or, in a set they can
 * change, is added to it: next, or at the end (issue #199).
 */
const OPEN_SEARCH = "oneverse:open-search";

/** Opens the search from somewhere else on the page (Live's view menu on a phone, #359). */
export function openCommandSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH));
}

/** `look`: a box on a wide screen and a magnifying glass on a phone (`box`), always the glass (`icon`), or no button (`hidden`, opened by `openCommandSearch()`). */
export function CommandSearch({ look = "box" }: { look?: "box" | "icon" | "hidden" }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [shortcut, setShortcut] = useState("Ctrl K");

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K");
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((o) => !o);
      }
    }
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH, onOpen);
    };
  }, []);

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title={t("search.label")}
      trigger={
        <CommandDialogTrigger
          render={
            <button
              type="button"
              aria-label={t("search.label")}
              data-testid="command-search"
              className={cn(
                "flex h-8 shrink-0 items-center gap-2 rounded-md text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground [&_svg]:size-4",
                // A search box on a wide screen, a magnifying glass on a phone.
                look === "box" && "w-8 justify-center md:w-56 md:min-w-0 md:shrink md:justify-start md:border md:bg-background md:px-2.5 md:shadow-xs",
                look === "icon" && "size-10 justify-center [&_svg]:size-5",
                look === "hidden" && "hidden",
              )}
            />
          }
        >
          <Search />
          {look === "box" ? (
            <>
              <span className="hidden flex-1 text-left md:inline">{t("search.open")}</span>
              <CommandShortcut className="hidden md:inline">{shortcut}</CommandShortcut>
            </>
          ) : null}
        </CommandDialogTrigger>
      }
    >
      {open ? <SearchPanel onDone={() => setOpen(false)} /> : null}
    </CommandDialog>
  );
}

function SearchPanel({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const { mode } = useMode();
  const { setlists, songbooks, teams } = useRouteContext({ from: "/_protected" });
  // The other apps (issue #552), by their names: the switcher's, from the keyboard.
  const apps = useApps(apiClient);
  const appName = useAppName();
  // Live, in a set they can change: its songs can be added to it from here (issue #199).
  const inSet = useRouterState({ select: (s) => /^\/sets\/([^/]+)\/live\/([^/]+)/.exec(s.location.pathname) });
  const liveSet = mode === "live" && inSet ? setlists.find((set) => set.id === inSet[1] && set.canEdit) : undefined;
  const playingItemId = inSet?.[2] ?? null;
  // On a set's pages: its live session's actions (issue #732), by their words.
  const onSet = useRouterState({ select: (s) => /^\/sets\/([^/]+)/.exec(s.location.pathname)?.[1] ?? null });
  const syncSet = onSet ? setlists.find((set) => set.id === onSet) : undefined;
  const sync = useSync();
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [moreEntries, setMoreEntries] = useState(false);
  // In the songs' words too (issue #221): off unless turned on, remembered on the device.
  const [inLyrics, setInLyrics] = useInLyrics();
  // The songs: the same search as a set's Add songs (issue #328).
  // A YouTube link (issue #997): the sets its video can go in, and nothing else.
  const youtube = useMemo(() => searchedYouTubeLink(query), [query]);
  const { q, lyricsQuery, songs, entries, lyrics, searching } = useSongSearch(youtube ? "" : query, { inLyrics, moreEntries, limit: SONG_LIMIT });
  // The tags on songs one can see (issue #1021), found by any of their names; one opens its songs.
  const [tags, setTags] = useState<{ tags: Tag[]; counts: TagCount[] } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([apiClient.listTags(), apiClient.tagCounts()])
      .then(([all, counts]) => live && setTags({ tags: all, counts }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const foundTags = useMemo(() => {
    if (!tags || !q) return [];
    const counts = new Map(tags.counts.map((count) => [count.tagId, count.songCount]));
    const locale = i18n.language as LocaleValue;
    return tagPickerGroups(
      tags.tags.filter((tag) => counts.has(tag.id) && tagMatchesQuery(tag, query)),
      locale,
      tags.counts.map((count) => count.tagId),
    )
      .flatMap((group) => group.tags.map((tag) => ({ tag, label: tagLabel(tag, locale), group: group.label, songCount: counts.get(tag.id) ?? 0 })))
      .slice(0, OTHER_LIMIT);
  }, [tags, q, query, i18n.language]);
  // Another search: the first of each group of numbers again.
  useEffect(() => setMoreEntries(false), [q]);

  // "Exode 14" (issue #803): the Bible opens there, for those it's turned on for.
  const hasBible = bibleTurnedOn(teams, useMyOrganizations());
  const passages = useMemo(() => (hasBible && !youtube ? suggestPassages(query, defaultPassageBooks(i18n.language.startsWith("fr") ? "fr" : "en")) : []), [hasBible, youtube, query, i18n.language]);

  const results = useMemo(() => {
    const go = (open: () => void) => () => {
      onDone();
      open();
    };
    // In Live, a song opens full screen; × comes back here (or wherever an earlier one was opened from).
    // At a line, from a lyrics search (issue #221).
    const openSong = (id: string, line?: string | null) => {
      const at = line ? { line } : {};
      if (mode !== "live") return navigate({ to: "/library/$songVersionId", params: { songVersionId: id }, search: at });
      const location = router.state.location;
      const from = /^\/library\/[^/]+\/live\/?$/.test(location.pathname) ? (location.search as { back?: string }).back : location.href;
      return navigate({ to: "/library/$songVersionId/live", params: { songVersionId: id }, search: { ...(from && { back: from }), ...at } });
    };
    const matches = (...texts: (string | null | undefined)[]) => texts.some((text) => text && foldSearchWords(text).includes(q));
    // Added to the set: the set's pages and Live's "Next" reload; the song playing stays.
    const addToSet = (songVersionId: string) =>
      liveSet
        ? (where: "next" | "end") => {
            setAdding(true);
            setAddError(null);
            apiClient
              .addSetlistItem(liveSet.id, { songVersionId, ...(where === "next" && playingItemId && { afterItemId: playingItemId }) })
              .then(async () => {
                onDone();
                await router.invalidate();
              })
              .catch((error: unknown) => setAddError(error instanceof Error ? error.message : String(error)))
              .finally(() => setAdding(false));
          }
        : undefined;
    if (youtube) {
      const today = todayIso();
      const name = t("sets.media.youtubeName");
      const put = (setId: string) => () => {
        if (adding) return;
        setAdding(true);
        setAddError(null);
        apiClient
          .addSetlistItem(setId, { media: { name, shown: { kind: "video", youtube: youtube.video, ...(youtube.start && { start: youtube.start }) } } })
          .then(async () => {
            onDone();
            // In Live, one stays where one is.
            if (mode !== "live") await navigate({ to: "/sets/$setlistId", params: { setlistId: setId } });
            await router.invalidate();
          })
          .catch((error: unknown) => setAddError(error instanceof Error ? error.message : String(error)))
          .finally(() => setAdding(false));
      };
      return sortSets(setlists, "")
        .filter((set) => set.canEdit && (set.id === onSet || !set.eventDate || set.eventDate >= today))
        .sort((a, b) => Number(b.id === onSet) - Number(a.id === onSet))
        .map((set): Result => ({
          kind: "youtube",
          id: set.id,
          label: setlistTitle(set, t, i18n.language),
          detail: [set.name && set.eventDate ? formatSetDate(set.eventDate, i18n.language, "short") : null, set.teamName].filter(Boolean).join(" · ") || null,
          open: put(set.id),
        }));
    }
    const syncOn = !!syncSet && sync.setId === syncSet.id && sync.status !== "off";
    const liveActions: { id: string; label: string; run: () => void; shown: boolean }[] = syncSet
      ? [
          { id: "lead", label: t("sync.lead"), run: () => (syncOn ? leadSync() : joinSync(syncSet.id, true)), shown: syncSet.canEdit && !(syncOn && sync.leading) },
          { id: "join", label: t("sync.join"), run: () => joinSync(syncSet.id), shown: !syncOn },
          { id: "leave", label: t("sync.turnOff"), run: () => setSyncLevel("none", syncSet.id), shown: syncOn },
        ]
      : [];
    const byKind: Result[] = [
      ...(q
        ? liveActions
            .filter((action) => action.shown && matches(action.label, t("sync.button"), t("sync.title")))
            .map((action) => ({ kind: "live" as const, id: action.id, label: action.label, detail: null, open: go(action.run) }))
        : []),
      ...passages.flatMap(({ reference }) =>
        reference ? [{ kind: "passages" as const, id: reference, label: reference, detail: t("nav.bible"), open: go(() => void navigate({ to: "/bible", search: { reference } })) }] : [],
      ),
      ...entries.map((entry) => ({
        kind: entry.match === "prefix" ? ("entriesPrefix" as const) : entry.match === "contains" ? ("entriesContains" as const) : ("entries" as const),
        id: `${entry.songbookId}-${entry.entryCode}`,
        label: `${formatSongbookReference(entry)} — ${entry.title}`,
        detail: entry.abbreviation ? entry.songbookName : null,
        open: go(() => void openSong(entry.songVersionId)),
        add: addToSet(entry.songVersionId),
        songId: entry.songVersionId,
      })),
      ...songs.map((song) => ({
        kind: "songs" as const,
        id: song.id,
        label: song.versionName ? `${song.title} — ${song.versionName}` : song.title,
        detail: song.artists,
        references: song.references,
        open: go(() => void openSong(song.id)),
        add: addToSet(song.id),
        songId: song.id,
      })),
      // A song found by its title isn't repeated here.
      ...lyrics
        .filter((found) => !songs.some((song) => song.id === found.id))
        .map((found) => ({
          kind: "lyrics" as const,
          id: found.id,
          label: found.versionName ? `${found.title} — ${found.versionName}` : found.title,
          detail: null,
          lyrics: found.match,
          open: go(() => void openSong(found.id, found.match.lineId)),
          add: addToSet(found.id),
        songId: found.id,
        })),
      ...foundTags.map(({ tag, label, group, songCount }) => ({
        kind: "tags" as const,
        id: tag.id,
        label,
        detail: `${group} · ${t("library.songCount", { count: songCount })}`,
        open: go(() => void navigate({ to: "/library/songs", search: { tagId: tag.id } })),
      })),
      ...sortSets(setlists, q)
        .filter((set) => !q || matches(setlistTitle(set, t, i18n.language), set.name, set.teamName))
        .slice(0, OTHER_LIMIT)
        .map((set) => ({
          kind: "sets" as const,
          id: set.id,
          label: setlistTitle(set, t, i18n.language),
          detail: [set.name && set.eventDate ? formatSetDate(set.eventDate, i18n.language, "short") : null, set.teamName].filter(Boolean).join(" · ") || null,
          open: go(() => void navigate({ to: "/sets/$setlistId", params: { setlistId: set.id } })),
        })),
      ...(q
        ? songbooks
            .filter((book) => matches(book.name, book.abbreviation, book.publisher))
            .slice(0, OTHER_LIMIT)
            .map((book) => ({
              kind: "songbooks" as const,
              id: book.id,
              label: book.name,
              detail: [book.abbreviation, book.publisher].filter(Boolean).join(" · ") || null,
              open: go(() => void navigate({ to: "/songbooks/$songbookId", params: { songbookId: book.id } })),
            }))
        : []),
      ...(q
        ? teams
            .filter((team) => matches(team.name, team.description))
            .slice(0, OTHER_LIMIT)
            .map((team) => ({
              kind: "teams" as const,
              id: team.id,
              label: team.name,
              detail: null,
              open: go(() => void navigate({ to: "/teams/$teamId", params: { teamId: team.id } })),
            }))
        : []),
      ...(q
        ? (apps ?? [])
            .filter((link) => link.app !== "songverse" && matches(appName(link.app)))
            .map((link) => ({
              kind: "apps" as const,
              id: link.app,
              label: appName(link.app),
              detail: null,
              open: go(() => window.location.assign(appHref(link, router.state.location.pathname))),
            }))
        : []),
    ];
    return byKind;
  }, [youtube, onSet, adding, passages, entries, songs, lyrics, foundTags, setlists, songbooks, teams, apps, appName, q, mode, t, i18n.language, navigate, router, onDone, liveSet, playingItemId, syncSet, sync.setId, sync.status, sync.leading]);

  function onKeyDown(event: ReactKeyboardEvent) {
    // Alt+L: in the lyrics too, or not (by the key's place: a Mac's Option+L types "¬").
    if (!(event.altKey && event.code === "KeyL")) return;
    setInLyrics(!inLyrics);
    event.preventDefault();
  }

  const groups = (["youtube", "live", "passages", "entries", "entriesPrefix", "entriesContains", "songs", "lyrics", "tags", "sets", "songbooks", "teams", "apps"] as const)
    .map((kind) => ({ kind, items: results.filter((result) => result.kind === kind) }))
    .filter((group) => group.items.length > 0);

  // Show more under the last group of numbers, while a group came back full.
  const count = (match: SongbookEntryHit["match"]) => entries.filter((entry) => entry.match === match).length;
  const hasMoreEntries = !moreEntries && (count("prefix") >= SONGBOOK_HIT_LIMITS.prefix || count("contains") >= SONGBOOK_HIT_LIMITS.contains || count("exact") >= SONGBOOK_HIT_LIMITS.exact);
  const lastEntryGroup = (["entriesContains", "entriesPrefix", "entries"] as const).find((kind) => groups.some((group) => group.kind === kind));

  return (
    // The first result is picked as the results change; the arrows move, Enter opens.
    <Command resetOn={results} onKeyDown={onKeyDown} className="flex-1">
      <CommandInput autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search.placeholder")} aria-label={t("search.label")}>
        <button
          type="button"
          onClick={() => setInLyrics(!inLyrics)}
          aria-pressed={inLyrics}
          title={`${t("search.inLyrics")} (Alt L)`}
          className={cn(
            "flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium [&_svg]:size-3.5",
            inLyrics ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          data-testid="search-in-lyrics"
        >
          <Quote aria-hidden />
          <span className="hidden sm:inline">{t("search.inLyrics")}</span>
          <span className="sr-only sm:hidden">{t("search.inLyrics")}</span>
        </button>
        <CommandDialogClose className="rounded border px-1.5 text-xs text-muted-foreground hover:text-foreground">Esc</CommandDialogClose>
      </CommandInput>
      <CommandList aria-label={t("search.label")}>
        {youtube ? (
          <div className="flex items-center gap-3 px-2 py-2" data-testid="search-youtube-video">
            <img src={deckYouTubePicture(youtube.video)} alt="" className="aspect-video w-24 shrink-0 rounded-md bg-muted object-cover" />
            <p className="text-sm">{results.length ? t("sets.media.youtubeName") : t("search.youtubeNoSet")}</p>
          </div>
        ) : null}
        {groups.map((group) => (
          <CommandGroup
            key={group.kind}
            label={t(`search.${group.kind}`, { number: partialEntryDigits(query)[0] ?? "" })}
            heading={!q && group.kind === "sets" ? t("search.upcomingSets") : t(`search.${group.kind}`, { number: partialEntryDigits(query)[0] ?? "" })}
            data-testid={`search-${group.kind}`}
          >
            {group.items.map((result) => {
              const Icon = ICONS[result.kind];
              return (
                <CommandItem
                  key={`${result.kind}-${result.id}`}
                  // In a set: Shift+Enter plays it next (issue #199).
                  onSelect={(event) => ("key" in event && event.shiftKey && result.add ? result.add("next") : result.open())}
                >
                  <Icon />
                  {result.lyrics ? (
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm">{result.label}</span>
                      <LyricsSnippet match={result.lyrics} className="truncate text-xs text-muted-foreground" />
                    </span>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm">{result.label}</span>
                  )}
                  {result.detail ? <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{result.detail}</span> : null}
                  {result.references?.length ? (
                    <span className="shrink-0 text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums" data-testid="search-song-references">
                      {result.references.slice(0, SHOWN_REFERENCES).join(" · ")}
                      {result.references.length > SHOWN_REFERENCES ? ` ${t("search.moreReferences", { count: result.references.length - SHOWN_REFERENCES })}` : null}
                    </span>
                  ) : null}
                  {result.add ? (
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={adding}
                        onClick={(event) => {
                          event.stopPropagation();
                          result.add!("next");
                        }}
                        className="flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs text-foreground hover:bg-accent disabled:opacity-50 [&_svg]:size-3.5"
                        data-testid="search-play-next"
                      >
                        <ListPlus />
                        <span className="hidden sm:inline">{t("search.playNext")}</span>
                      </button>
                      <button
                        type="button"
                        disabled={adding}
                        onClick={(event) => {
                          event.stopPropagation();
                          result.add!("end");
                        }}
                        aria-label={t("search.addToEnd")}
                        title={t("search.addToEnd")}
                        className="flex h-7 items-center rounded-md border bg-background px-2 text-foreground hover:bg-accent disabled:opacity-50 [&_svg]:size-3.5"
                        data-testid="search-add-end"
                      >
                        <ListEnd />
                      </button>
                    </span>
                  ) : result.songId ? (
                    <AddToSetIconButton songVersionId={result.songId} songTitle={result.label} onLeave={onDone} />
                  ) : null}
                </CommandItem>
              );
            })}
            {/* More of the numbers starting with it or containing it, when there may be (issue #213). */}
            {group.kind === lastEntryGroup && hasMoreEntries ? (
              <button
                type="button"
                onClick={() => setMoreEntries(true)}
                className="mx-2 mt-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent"
                data-testid="search-entries-more"
              >
                {t("search.showMore")}
              </button>
            ) : null}
          </CommandGroup>
        ))}
        {q && !searching && results.length === 0 ? <CommandEmpty>{t("search.noResults", { query: query.trim() })}</CommandEmpty> : null}
        {inLyrics && q && !lyricsQuery ? <p className="px-2 py-1 text-xs text-muted-foreground" data-testid="search-lyrics-short">{t("search.lyricsTooShort")}</p> : null}
        {searching && songs.length === 0 ? <p className="px-2 py-2 text-xs text-muted-foreground">{t("search.searching")}</p> : null}
      </CommandList>
      {addError ? (
        <p className="border-t px-3 py-2 text-xs text-destructive" role="alert">
          {addError}
        </p>
      ) : null}
      {mode === "live" ? <p className="border-t px-3 py-2 text-xs text-muted-foreground">{liveSet ? t("search.liveSetHint") : t("search.liveHint")}</p> : null}
    </Command>
  );
}

/** Sets from the next one on (then the past, most recent first); undated ones last. */
function sortSets<T extends { eventDate: string | null }>(sets: T[], q: string): T[] {
  if (q) return sets;
  // The device's own day: in UTC, a set from last night was still "upcoming" after midnight in Europe.
  const today = todayIso();
  const rank = (set: T) => (!set.eventDate ? 2 : set.eventDate >= today ? 0 : 1);
  return [...sets].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    if (!a.eventDate || !b.eventDate) return 0;
    return rank(a) === 0 ? a.eventDate.localeCompare(b.eventDate) : b.eventDate.localeCompare(a.eventDate);
  });
}
