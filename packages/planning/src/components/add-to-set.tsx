import { useBibleVersions } from "@oneverse/app/bible-versions";
import { foundSong, useSongSearch, type FoundSong } from "@oneverse/app/song-search";
import {
  ApiError,
  foldSearchWords,
  formatSongbookReference,
  searchedYouTubeLink,
  deckVideoTime,
  deckYouTubePicture,
  defaultPassageBooks, suggestPassages,
  versesReference,
  type ApiClient,
  type DeckSummary,
  type FeatureKey,
  type PassageSuggestion,
  type QuizSummary,
  type SetlistDetail,
  type SongSung,
  type SungFilter,
  type YouVersionSearchVerse,
  editableSegments,
} from "@oneverse/core";
import { BookOpen, Check, HandHelping, ListChecks, Music, Plus, Presentation, Search, Text, type LucideIcon } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Command, CommandDialog, CommandDialogClose, CommandDialogTrigger, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@oneverse/ui/components/command";
import { FieldError } from "@oneverse/ui/components/field";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { usePlanning } from "../host";
import { RequestSongDialog } from "./request-song-dialog";
import { NewSongBadge, SungLine } from "./sung-line";
import { SET_MEDIA_ICONS, SetMediaForm, type SetMediaKind } from "./set-media";
import { TextItemForm } from "./set-text-dialog";
import { TeamAccessDialog } from "@oneverse/app/components/team-access";

type Kind = "songs" | "text" | "bible" | SetMediaKind | "decks" | "quizzes";
type Filter = "all" | Kind;
const ICONS: Record<Kind, LucideIcon> = { songs: Music, text: Text, bible: BookOpen, ...SET_MEDIA_ICONS, decks: Presentation, quizzes: ListChecks };
type NewItem = Parameters<ApiClient["addSetlistItem"]>[1];
const SONG_LIMIT = 8;
/** The songs sung most, not lately or never (issue #1077): a list to look through. */
const SUNG_LIMIT = 50;
const SUNG_FILTERS = ["most", "notLately", "never"] as const;
const OTHER_LIMIT = 5;
/** Letters before a search of the Bible's words is offered. */
const WORDS_MIN = 3;

interface AddToSetProps {
  set: SetlistDetail;
  /** The features turned on for them: decks and quizzes aren't for everyone yet. */
  features?: readonly FeatureKey[];
  /** The set as it now is, after each thing added. */
  onAdded: (set: SetlistDetail) => void;
  /** A segment's own (issue #887): what's added goes at its end, opened by a small + beside its name. */
  segmentId?: string;
}

/**
 * Adding to a set (issue #803), the same in Songverse's set page and the
 * Oneverse app's running order: one button at the end of its list, and one
 * search for all it can hold - songs, text, Bible passages, decks, quizzes, photos and videos -
 * with a filter for each. It stays open, to add several in a row.
 */
export function AddToSet(props: AddToSetProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title={t("sets.addTo.button")}
      trigger={
        props.segmentId ? (
          <CommandDialogTrigger render={<Button variant="ghost" size="icon" className="size-7" aria-label={t("sets.segments.addTo", { name: segmentName(props.set, props.segmentId) })} title={t("sets.addTo.button")} data-testid="set-segment-add" />}>
            <Plus />
          </CommandDialogTrigger>
        ) : (
          <CommandDialogTrigger render={<Button className="self-start" data-testid="set-add" />}>
            <Plus />
            {t("sets.addTo.button")}
          </CommandDialogTrigger>
        )
      }
    >
      {open ? <AddPanel {...props} onClose={() => setOpen(false)} /> : null}
    </CommandDialog>
  );
}

const segmentName = (set: SetlistDetail, segmentId: string) => set.segments?.find((segment) => segment.id === segmentId)?.name ?? "";

function AddPanel({ set, features, onAdded, segmentId, onClose }: AddToSetProps & { onClose: () => void }) {
  const { api, slides } = usePlanning();
  const { t, i18n } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>("all");
  /** Under Songs: only those its team or organisation sang most, not lately, or never (issue #1077). */
  const [sungFilter, setSungFilter] = useState<SungFilter | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  // The segment it goes in (issue #887): the one it was opened from, else the last, as at the end of the set.
  const segments = editableSegments(set);
  const [picked, setPicked] = useState(segmentId ?? segments.at(-1)?.id);
  const into = segments.some((segment) => segment.id === picked) ? { segmentId: picked } : {};
  const [error, setError] = useState<string | null>(null);
  /** What was added last, said at the bottom. */
  const [added, setAdded] = useState<{ name: string; notProjected: boolean } | null>(null);
  const kinds: Kind[] = ["songs", "text", "bible", "photos", "video", "audio", ...(features?.includes("slides") ? (["decks"] as const) : []), ...(features?.includes("quizzes") ? (["quizzes"] as const) : [])];
  /** Written or chosen here, not searched for. */
  const writes = filter === "text" || filter === "photos" || filter === "video" || filter === "audio";
  const shows = (kind: Kind) => filter === "all" || filter === kind;

  // Songs (issues #328, #621): the library's search, among those that can go in this set.
  // A YouTube link pasted among the words (issue #997): its video.
  const tube = useMemo(() => searchedYouTubeLink(query), [query]);
  const sung = filter === "songs" && !tube ? (sungFilter ?? undefined) : undefined;
  const { q, songs, entries, lyrics, searching } = useSongSearch({ api }, shows("songs") && !tube ? query : "", { inLyrics: true, addableTo: set.id, sung, limit: sung ? SUNG_LIMIT : SONG_LIMIT });
  /** Nothing typed: the songs sung most in the set's team or organisation (issue #1077), else those edited last. */
  const [first, setFirst] = useState<{ songs: FoundSong[]; mostSung: boolean }>({ songs: [], mostSung: false });
  // Its team or organisation has a record of what it sang: then each song says so, and the filters are of use.
  const hasRecord = first.songs.some((song) => song.sung);
  // One's own song going into a team's set: shared with the team or moved to it first (issue #331).
  const [asking, setAsking] = useState<{ id: string; title: string } | null>(null);
  // One's own presentation there: shared with who changes the set, or moved to the team (issue #898).
  const [askingDeck, setAskingDeck] = useState<{ id: string; name: string; canMove: boolean } | null>(null);
  const [requesting, setRequesting] = useState(false);
  const limits = set.songRequests;
  const requestsLeft = limits?.limit == null ? null : Math.max(0, limits.limit - limits.count);

  // The Bible: a reference as it's typed, in the version picked; other words when they're asked for.
  const bible = useBibleVersions(api);
  const { version } = bible;
  const youversion = version?.kind === "youversion" ? Number(version.id) : null;
  const passages = useMemo(() => (version ? suggestPassages(query, version.books) : []), [query, version]);
  const passage = passages[0]?.reference ? passages[0] : null;
  // A passage the version picked doesn't have (a New Testament, a Bible of some books): said, for another to be picked.
  const missing = useMemo(
    () => (version && !passages.length ? (suggestPassages(query, defaultPassageBooks(i18n.language.startsWith("fr") ? "fr" : "en"))[0]?.reference ?? null) : null),
    [query, version, passages, i18n.language],
  );
  const [verses, setVerses] = useState<{ query: string; found: YouVersionSearchVerse[] } | null>(null);
  useEffect(() => setVerses(null), [query, version?.key]);

  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const hasDecks = kinds.includes("decks");
  const hasQuizzes = kinds.includes("quizzes");
  useEffect(() => {
    let live = true;
    const failed = (err: unknown) => live && setError(err instanceof Error ? err.message : String(err));
    const list = async (which?: SungFilter) => (await api.listSongVersions({ addableTo: set.id, sung: which, pageSize: SONG_LIMIT, references: true })).items.map(foundSong);
    list("most")
      .then(async (most) => (most.length > 0 ? { songs: most, mostSung: true } : { songs: await list(), mostSung: false }))
      .then((found) => live && setFirst(found), failed);
    // One shared with them by name (issue #921) isn't theirs to show to a set's people.
    if (hasDecks) api.listDecks().then((found) => live && setDecks(found.filter((deck) => !deck.sharedWithYou)), failed);
    if (hasQuizzes) api.listQuizzes().then((found) => live && setQuizzes(found), failed);
    return () => {
      live = false;
    };
  }, [api, set.id, hasDecks, hasQuizzes]);

  const typeOn = (text: string) => {
    setQuery(text);
    input.current?.focus();
  };
  /** Ready for the next one: what was typed is done with. */
  const done = (changed: SetlistDetail, name: string) => {
    onAdded(changed);
    const before = new Set(set.items.map((item) => item.id));
    setAdded({ name, notProjected: changed.items.find((item) => !before.has(item.id))?.passage?.projection === false });
    typeOn("");
  };
  const add = async (item: NewItem, name: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      done(await api.addSetlistItem(set.id, { ...item, ...into }), name);
      setAsking(null);
      setAskingDeck(null);
    } catch (err) {
      if (item.songVersionId && err instanceof ApiError && err.code === "SONG_NOT_SHARED") setAsking({ id: item.songVersionId, title: name });
      else if (item.deckId && err instanceof ApiError && err.code === "DECK_NOT_SHARED") setAskingDeck({ id: item.deckId, name, canMove: err.details?.canMove === true });
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const addPassage = (reference: string) =>
    version && void add({ passage: version.kind === "youversion" ? { youversionId: Number(version.id), reference } : { bibleId: version.id, reference } }, version.abbreviation ? `${reference} (${version.abbreviation})` : reference);

  /** Words, in the version's text: YouVersion's search, one request each time it's asked (it limits them). */
  const searchWords = async () => {
    if (!youversion || busy) return;
    setFilter("bible");
    setBusy(true);
    setError(null);
    try {
      const text = query.trim().slice(0, 100);
      setVerses({ query: text, found: (await api.searchYouVersion(youversion, { query: text, language: version?.language ?? bible.language, intent: "unknown" })).verses });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  /** A verse tapped: the first, then the last; the only one again, the whole chapter. */
  const pickVerse = (on: PassageSuggestion, verse: number) => {
    if (!on.chapter) return;
    const book = { number: on.book, name: on.name };
    const range = on.range;
    if (range && range.from === range.to && range.from === verse) typeOn(on.chapters === 1 ? on.name : `${on.name} ${on.chapter}`);
    else if (range && range.from === range.to && verse > range.from) typeOn(versesReference(book, on.chapter, range.from, verse));
    else typeOn(versesReference(book, on.chapter, verse, verse));
  };

  // Each song once: by its number, then its title, then its words.
  const seen = new Set<string>();
  const once = (id: string) => !seen.has(id) && !!seen.add(id);
  const labelOf = (song: { title: string; versionName: string | null }) => (song.versionName ? `${song.title} — ${song.versionName}` : song.title);
  const songRow = (id: string, label: string, detail: string | null, times?: SongSung) => (
    <Row key={id} icon={Music} label={label} detail={detail} sung={times} disabled={busy} testId="set-add-song" onSelect={() => void add({ songVersionId: id }, label)} />
  );
  const titled = !shows("songs")
    ? []
    : q || sung
      ? [
          ...entries.filter((entry) => once(entry.songVersionId)).map((entry) => songRow(entry.songVersionId, entry.title, formatSongbookReference(entry), entry.sung)),
          ...songs.filter((song) => once(song.id)).map((song) => songRow(song.id, labelOf(song), [song.artists, song.references.slice(0, 2).join(" · ")].filter(Boolean).join(" · ") || null, song.sung)),
        ]
      : first.songs.map((song) => songRow(song.id, labelOf(song), song.artists, song.sung));
  const worded = shows("songs") && q ? lyrics.filter((song) => once(song.id)).map((song) => songRow(song.id, labelOf(song), song.match.text, song.sung)) : [];

  const passageRows = shows("bible")
    ? passages.map((one) => (
        <Fragment key={one.book}>
          <Row
            icon={BookOpen}
            label={one.reference ?? one.name}
            detail={
              !one.reference
                ? t("sets.addTo.chapters", { count: one.chapters })
                : one.chapter && !one.range && one.verses > 0
                  ? t("sets.addTo.wholeChapter", { count: one.verses })
                  : (version?.name ?? null)
            }
            hint={one.reference ? undefined : t("sets.addTo.pickBook")}
            disabled={busy}
            testId="set-add-passage"
            onSelect={() => (one.reference ? addPassage(one.reference) : typeOn(`${one.name} `))}
          />
          {one.chapter && one.verses > 0 ? (
            <div role="group" aria-label={t("biblePage.verses")} className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1 px-2 pb-2 sm:pl-9" data-testid="set-add-verses">
              {Array.from({ length: one.verses }, (_, i) => i + 1).map((verse) => {
                const picked = !!one.range && verse >= one.range.from && verse <= one.range.to;
                return (
                  <Button key={verse} type="button" size="sm" variant={picked ? "default" : "outline"} aria-pressed={picked} className="h-8 px-0 tabular-nums" onClick={() => pickVerse(one, verse)}>
                    {verse}
                  </Button>
                );
              })}
            </div>
          ) : null}
        </Fragment>
      ))
    : [];

  const typed = foldSearchWords(query);
  const named = <T extends { name: string }>(all: T[] | null) => (all ?? []).filter((one) => !typed || foldSearchWords(one.name).includes(typed)).slice(0, filter === "all" ? OTHER_LIMIT : undefined);
  // With nothing typed, only under their own filter.
  const deckRows =
    hasDecks && shows("decks") && (typed || filter === "decks")
      ? named(decks).map((deck) => (
          <Row key={deck.id} icon={Presentation} label={deck.name} detail={[deck.ownerName, t("sets.deck.slides", { count: deck.slides })].filter(Boolean).join(" · ")} disabled={busy} testId="set-add-deck" onSelect={() => void add({ deckId: deck.id }, deck.name)} />
        ))
      : [];
  const quizRows =
    hasQuizzes && shows("quizzes") && (typed || filter === "quizzes")
      ? named(quizzes).map((quiz) => (
          <Row key={quiz.id} icon={ListChecks} label={quiz.name} detail={[quiz.ownerName, t("sets.quiz.questions", { count: quiz.questions })].filter(Boolean).join(" · ")} disabled={busy} testId="set-add-quiz" onSelect={() => void add({ quizId: quiz.id }, quiz.name)} />
        ))
      : [];

  const words = query.trim();
  const canSearchWords = shows("bible") && !!youversion && !passage && !missing && !verses && words.length >= WORDS_MIN;
  const groups: { key: string; heading: string; rows: ReactNode[] }[] = [
    {
      key: "youtube",
      heading: t("sets.addTo.video"),
      rows: tube
        ? [
            <Row
              key="youtube"
              icon={ICONS.video}
              picture={deckYouTubePicture(tube.video)}
              label={t("sets.media.youtubeName")}
              detail={tube.start ? t("sets.addTo.youtubeFrom", { time: deckVideoTime(tube.start) }) : t("sets.media.youtubeHint")}
              disabled={busy}
              testId="set-add-youtube"
              onSelect={() => void add({ media: { name: t("sets.media.youtubeName"), shown: { kind: "video", youtube: tube.video, ...(tube.start && { start: tube.start }) } } }, t("sets.media.youtubeName"))}
            />,
          ]
        : [],
    },
    // A passage named in full comes first; a book that only starts so, after the songs.
    { key: "passage", heading: t("sets.addTo.bible"), rows: passage || filter === "bible" ? passageRows : [] },
    { key: "songs", heading: sung ? t(`sung.filters.${sung}`) : q ? t("sets.addTo.songs") : first.mostSung ? t("sung.filters.most") : t("sets.addTo.recentSongs"), rows: tube ? [] : titled },
    { key: "lyrics", heading: t("search.lyrics"), rows: worded },
    { key: "books", heading: t("sets.addTo.bible"), rows: passage || filter === "bible" ? [] : passageRows },
    { key: "verses", heading: t("biblePage.searchVerses"), rows: (verses?.found ?? []).map((verse) => <Row key={verse.id} icon={BookOpen} label={verse.reference} detail={version?.name ?? null} disabled={busy} testId="set-add-verse" onSelect={() => addPassage(verse.reference)} />) },
    { key: "decks", heading: t("sets.addTo.decks"), rows: deckRows },
    { key: "quizzes", heading: t("sets.addTo.quizzes"), rows: quizRows },
    {
      key: "more",
      heading: t("sets.addTo.more"),
      rows: [
        ...(canSearchWords ? [<Row key="words" icon={Search} label={t("sets.addTo.searchBible", { query: words })} detail={version?.name ?? null} hint={null} disabled={busy} testId="set-add-search-bible" onSelect={() => void searchWords()} />] : []),
        ...(filter === "all" && words && !tube ? [<Row key="text" icon={Text} label={t("sets.addTo.writeText", { title: words })} detail={t("sets.text.addHint")} hint={null} disabled={busy} testId="set-add-write" onSelect={() => setFilter("text")} />] : []),
      ],
    },
  ].filter((group) => group.rows.length > 0);

  const makeOne = (text: string, path: string) =>
    slides ? (
      <a href={`${slides}${path}`} className="text-primary hover:underline">
        {text}
      </a>
    ) : (
      text
    );
  const nothing =
    filter === "bible" && bible.none
      ? t("sets.passage.noBibles")
      : filter === "decks" && decks?.length === 0
        ? makeOne(t("sets.deck.none"), "")
        : filter === "quizzes" && quizzes?.length === 0
          ? makeOne(t("sets.quiz.none"), "/quizzes")
          : words && !(shows("songs") && searching)
            ? t("search.noResults", { query: words })
            : filter === "bible" && !words
              ? t("sets.addTo.bibleHint")
              : sung && !searching
                ? t("sung.noneListed")
                : null;

  return (
    <Command resetOn={`${filter}|${sung ?? ""}|${query}|${verses?.query ?? ""}|${titled.length}`} className="flex-1" data-testid="set-add-panel">
      {writes ? (
        <div className="flex h-12 shrink-0 items-center justify-between border-b px-3">
          <h2 className="font-medium">{t(filter === "text" ? "sets.text.add" : filter === "photos" ? "sets.media.addPhotos" : filter === "audio" ? "sets.media.addAudio" : "sets.media.addVideo")}</h2>
          <CloseKey />
        </div>
      ) : (
        <CommandInput
          ref={input}
          autoFocus
          value={query}
          maxLength={200}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t(`sets.addTo.placeholder_${filter as Exclude<Filter, "text" | SetMediaKind>}`)}
          aria-label={t("sets.addTo.button")}
          data-testid="set-add-search"
        >
          <CloseKey />
        </CommandInput>
      )}
      <div role="group" aria-label={t("sets.addTo.filters")} className="flex shrink-0 gap-1.5 overflow-x-auto border-b px-3 py-2">
        {(["all", ...kinds] as const).map((kind) => {
          const Icon = kind === "all" ? null : ICONS[kind];
          return (
            <Button
              key={kind}
              type="button"
              size="sm"
              variant={filter === kind ? "default" : "outline"}
              aria-pressed={filter === kind}
              className="h-8 rounded-full"
              data-testid={`set-add-filter-${kind}`}
              onClick={() => {
                setFilter(kind);
                input.current?.focus();
              }}
            >
              {Icon ? <Icon /> : null}
              {t(`sets.addTo.${kind}`)}
            </Button>
          );
        })}
      </div>

      {filter === "songs" && hasRecord ? (
        <div role="group" aria-label={t("sung.filters.label")} className="flex shrink-0 gap-1.5 overflow-x-auto border-b px-3 py-2">
          {([null, ...SUNG_FILTERS] as const).map((one) => (
            <Button
              key={one ?? "all"}
              type="button"
              size="sm"
              variant={sungFilter === one ? "secondary" : "ghost"}
              aria-pressed={sungFilter === one}
              className="h-8 rounded-full"
              data-testid={`set-add-sung-${one ?? "all"}`}
              onClick={() => {
                setSungFilter(one);
                input.current?.focus();
              }}
            >
              {t(`sung.filters.${one ?? "all"}`)}
            </Button>
          ))}
        </div>
      ) : null}

      {filter === "text" ? (
        <div className="min-h-0 overflow-y-auto p-4" data-testid="set-add-text">
          <TextItemForm
            autoFocus
            text={{ title: words.slice(0, 120), body: "" }}
            submitLabel={t("sets.add")}
            onSave={async (text) => {
              const changed = await api.addSetlistItem(set.id, { text, ...into });
              setFilter("all");
              done(changed, text.title || t("sets.text.untitled"));
            }}
          />
        </div>
      ) : filter === "photos" || filter === "video" || filter === "audio" ? (
        <div className="min-h-0 overflow-y-auto p-4" data-testid={`set-add-${filter}`}>
          <SetMediaForm
            key={filter}
            set={set}
            kind={filter}
            {...into}
            onSaved={(changed, name, problem) => {
              setFilter("all");
              done(changed, name);
              setError(problem ?? null);
            }}
          />
        </div>
      ) : (
        <>
          {/* Which Bible, while it's about the Bible. */}
          {(filter === "bible" || (filter === "all" && (passage || missing))) && version ? (
            <div className="flex shrink-0 flex-wrap gap-2 border-b px-3 py-2">
              <NativeSelect aria-label={t("biblePage.language")} value={bible.language} className="w-32 shrink-0 text-sm" onChange={(event) => bible.setLanguage(event.target.value)} data-testid="set-add-language">
                {bible.languages.map((one) => (
                  <option key={one.tag} value={one.tag}>
                    {one.label}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label={t("biblePage.version")}
                value={version.key}
                className="min-w-0 flex-1 text-sm"
                onChange={(event) => {
                  const picked = bible.versions.find((one) => one.key === event.target.value);
                  if (picked) bible.setVersion(picked);
                }}
                data-testid="set-add-version"
              >
                {bible.versions.map((one) => (
                  <option key={one.key} value={one.key}>
                    {[one.abbreviation, one.name].filter(Boolean).join(" - ")}
                  </option>
                ))}
              </NativeSelect>
              {missing ? (
                <p role="status" className="w-full text-xs text-muted-foreground" data-testid="set-add-not-in-version">
                  {t("sets.addTo.notInVersion", { reference: missing, version: version.abbreviation ?? version.name })}
                </p>
              ) : null}
            </div>
          ) : null}
          <CommandList aria-label={t("sets.addTo.button")} data-testid="set-add-results">
            {groups.map((group) => (
              <CommandGroup key={group.key} heading={group.heading} data-testid={`set-add-group-${group.key}`}>
                {group.rows}
              </CommandGroup>
            ))}
            {groups.length === 0 && nothing ? <CommandEmpty data-testid="set-add-empty">{nothing}</CommandEmpty> : null}
          </CommandList>
        </>
      )}

      <div className="flex shrink-0 flex-col gap-2 border-t px-3 py-2">
        {segments.length > 0 ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">{t("sets.segments.into")}</span>
            <NativeSelect value={picked} onChange={(event) => setPicked(event.target.value)} className="min-w-0 flex-1 text-sm" data-testid="set-add-segment">
              {segments.map((segment) => (
                <option key={segment.id} value={segment.id}>
                  {segment.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
        {error && !asking && !askingDeck ? <FieldError>{error}</FieldError> : null}
        {/* A song that isn't there is asked for (issue #621). */}
        {limits && !tube && filter !== "text" && shows("songs") && words && !passage && !missing ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" data-testid="set-add-requests-left">
              {requestsLeft === null ? t("songRequests.notFound") : requestsLeft === 0 ? t("songRequests.noneLeft") : t("songRequests.left", { count: requestsLeft })}
            </p>
            <Button variant="outline" size="sm" disabled={requestsLeft === 0} onClick={() => setRequesting(true)} data-testid="set-add-request">
              <HandHelping />
              {t("songRequests.request")}
            </Button>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <p role="status" className={cn("min-w-0 text-xs", added ? "text-foreground" : "text-muted-foreground")} data-testid="set-add-status">
            {added ? (
              <>
                <Check className="mr-1 inline size-3.5 text-success" aria-hidden />
                {t("sets.addTo.added", { name: added.name })}
                {added.notProjected ? ` ${t("sets.passage.notProjected")}` : null}
              </>
            ) : filter === "songs" && set.teamId ? (
              t("sets.teamSongsOnly")
            ) : (
              t("sets.addTo.staysOpen")
            )}
          </p>
          <Button variant="secondary" size="sm" className="shrink-0" onClick={onClose} data-testid="set-add-done">
            {t("sets.addTo.done")}
          </Button>
        </div>
      </div>

      <TeamAccessDialog
        testId="set-team-access"
        song={asking?.title ?? null}
        team={set.teamName ?? ""}
        description={t("sets.teamAccess.description", { team: set.teamName ?? "" })}
        busy={busy}
        error={asking ? error : null}
        onChoose={(teamAccess) => asking && void add({ songVersionId: asking.id, teamAccess }, asking.title)}
        onCancel={() => (setAsking(null), setError(null))}
      />
      <TeamAccessDialog
        testId="set-deck-access"
        song={askingDeck?.name ?? null}
        team={set.teamName ?? ""}
        words={{ title: t("sets.deckAccess.title", { name: askingDeck?.name ?? "" }), share: t("sets.deckAccess.share"), shareHint: t("sets.deckAccess.shareHint"), moveHint: t("sets.deckAccess.moveHint") }}
        description={t("sets.deckAccess.description")}
        busy={busy}
        error={askingDeck ? error : null}
        canMove={!!askingDeck?.canMove}
        onChoose={(teamAccess) => askingDeck && void add({ deckId: askingDeck.id, teamAccess }, askingDeck.name)}
        onCancel={() => (setAskingDeck(null), setError(null))}
      />
      {requesting ? (
        <RequestSongDialog set={set} {...into} title={words} left={requestsLeft} onBack={() => setRequesting(false)} onClose={() => setRequesting(false)} onAdded={(changed) => done(changed, words)} />
      ) : null}
    </Command>
  );
}

function CloseKey() {
  return <CommandDialogClose className="rounded border px-1.5 text-xs text-muted-foreground hover:text-foreground">Esc</CommandDialogClose>;
}

/** One result: what it is, what it says of itself, and what picking it does (adds it, unless said otherwise). */
function Row({ icon: Icon, picture, label, detail, sung, hint, disabled, testId, onSelect }: { icon: LucideIcon; picture?: string; label: string; detail: string | null; sung?: SongSung; hint?: string | null; disabled: boolean; testId: string; onSelect: () => void }) {
  const { t } = useTranslation();
  return (
    <CommandItem
      disabled={disabled}
      // A key held down adds once.
      onSelect={(event) => !("key" in event && event.repeat) && onSelect()}
      className="group/row"
      data-testid={testId}
    >
      {picture ? <img src={picture} alt="" className="aspect-video w-20 shrink-0 rounded bg-muted object-cover" /> : <Icon />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{label}</span>
          <NewSongBadge sung={sung} />
        </span>
        {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
        {/* Never sung: "New" says it (unless the record is too short to). */}
        {sung && !sung.isNew ? <SungLine sung={sung} className="truncate" /> : null}
      </span>
      {hint === null ? null : <span className="shrink-0 text-xs text-muted-foreground opacity-0 group-data-selected/row:opacity-100">{hint ?? t("sets.add")}</span>}
    </CommandItem>
  );
}
