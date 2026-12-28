import { useBibleVersions, type PickerVersion } from "@oneverse/app/bible-versions";
import { useSongSearch, type FoundSong } from "@oneverse/app/song-search";
import { foldSearchWords, formatSongbookReference, passageChapters, parseBibleReference, songCredit, suggestPassages, type DeckSummary, type SetlistOfflineCopy, type SetlistSongView } from "@oneverse/core";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { NewSetItem, OperatorFinding } from "../host";

export type FoundKind = "songs" | "bible" | "decks";

/** Something found to show (issue #1025). */
export interface Found {
  key: string;
  kind: FoundKind;
  label: string;
  detail: string | null;
  /** What it is as an item of the set; null for a book, which only fills the field in. */
  item: NewSetItem | null;
  /** What's typed when it's picked, for a book. */
  types?: string;
}

const LIMIT = 8;

/**
 * What the console finds to show (issue #1025), as a set's own Add does
 * (issue #803): songs by name, songbook number or words, Bible passages as
 * their reference is typed, presentations by name - those that may go in this
 * set. With nothing typed, the songs changed last and the presentations.
 */
export function useFinding(finding: OperatorFinding, setId: string, query: string, kinds: readonly FoundKind[]) {
  const { t } = useTranslation();
  const { api } = finding;
  const shows = (kind: FoundKind) => kinds.includes(kind);
  const { q, songs, entries, lyrics, searching } = useSongSearch({ api }, shows("songs") ? query : "", { inLyrics: true, addableTo: setId, limit: LIMIT });
  const bible = useBibleVersions(api);
  const [recent, setRecent] = useState<FoundSong[]>([]);
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const hasDecks = !!finding.features?.includes("slides");
  const wantsSongs = shows("songs");
  const wantsDecks = hasDecks && shows("decks");
  useEffect(() => {
    let live = true;
    if (wantsSongs)
      api
        .listSongVersions({ addableTo: setId, pageSize: LIMIT, references: true })
        .then((page) => live && setRecent(page.items.map((song) => ({ id: song.id, title: song.title, versionName: song.versionName, artists: songCredit(song), references: song.songbookReferences ?? [] }))))
        .catch(() => undefined);
    // One shared with them by name (issue #921) isn't theirs to show to a set's people.
    if (wantsDecks)
      api
        .listDecks()
        .then((found) => live && setDecks(found.filter((deck) => !deck.sharedWithYou)))
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, setId, wantsSongs, wantsDecks]);

  const { version } = bible;
  const typed = foldSearchWords(query);
  const found = useMemo<Found[]>(() => {
    const seen = new Set<string>();
    const song = (id: string, title: string, detail: string | null): Found[] => (seen.has(id) || !seen.add(id) ? [] : [{ key: `song-${id}`, kind: "songs", label: title, detail, item: { songVersionId: id } }]);
    const named = (one: { title: string; versionName: string | null }) => (one.versionName ? `${one.title} — ${one.versionName}` : one.title);
    const songRows = !wantsSongs
      ? []
      : q
        ? [
            ...entries.flatMap((entry) => song(entry.songVersionId, entry.title, formatSongbookReference(entry))),
            ...songs.flatMap((one) => song(one.id, named(one), [one.artists, one.references.slice(0, 2).join(" · ")].filter(Boolean).join(" · ") || null)),
            ...lyrics.flatMap((one) => song(one.id, named(one), one.match.text)),
          ]
        : recent.flatMap((one) => song(one.id, named(one), one.artists));
    const passages = shows("bible") && version ? suggestPassages(query, version.books) : [];
    const passageRows = passages.map(
      (one): Found =>
        one.reference
          ? { key: `passage-${one.reference}`, kind: "bible", label: one.reference, detail: version!.abbreviation ?? version!.name, item: passageItem(version!, one.reference) }
          : { key: `book-${one.book}`, kind: "bible", label: one.name, detail: t("sets.addTo.chapters", { count: one.chapters }), item: null, types: `${one.name} ` },
    );
    const deckRows = wantsDecks && (typed || !wantsSongs) ? decks.filter((deck) => !typed || foldSearchWords(deck.name).includes(typed)).map((deck): Found => ({ key: `deck-${deck.id}`, kind: "decks", label: deck.name, detail: t("sets.deck.slides", { count: deck.slides }), item: { deckId: deck.id } })) : [];
    // A passage named in full first; a book that only starts so, after the songs.
    const whole = passages[0]?.reference ? passageRows : [];
    return [...whole, ...songRows, ...(whole.length ? [] : passageRows), ...deckRows];
  }, [q, songs, entries, lyrics, recent, decks, typed, query, version, wantsSongs, wantsDecks, kinds.join(), t]);
  return { found, searching, bible, hasDecks };
}

const passageItem = (version: PickerVersion, reference: string): NewSetItem => ({ passage: version.kind === "youversion" ? { youversionId: Number(version.id), reference } : { bibleId: version.id, reference } });

/** The id an item has in the set's copy while it's only looked at, before it's added. */
export const FOUND_ITEM = "found";

/**
 * What's found as an item of the set (issue #1025), to draw its slides before
 * it's added: only on this device, read with the person's own rights.
 */
export async function readFound({ api }: OperatorFinding, copy: SetlistOfflineCopy, { item }: Pick<Found, "item">): Promise<SetlistSongView | null> {
  if (!item) return null;
  const base: SetlistSongView = { set: copy.set, item: { id: FOUND_ITEM, position: copy.set.items.length, transposeSteps: 0, notes: null, arrangementId: null, unplanned: true }, song: null, arrangement: null, view: { preferences: null, chordNotation: "LETTERS", capoDisplayMode: "SOUNDING" }, inLibrary: false, sharedBy: null, previousItemId: null, nextItemId: null, songbookReferences: [], nextTitle: null };
  if (item.songVersionId) {
    const song = await api.getSongVersion(item.songVersionId);
    const document = song.documentJson;
    return { ...base, song: { id: song.id, title: song.title, versionName: song.versionName, workId: song.workId, key: document.defaults.key ?? null, ownerScope: song.ownerScope, teamName: null, tempo: document.defaults.tempo ?? null, sections: document.sections, flow: document.flow, document, suggestedCapo: song.capo } };
  }
  if (item.deckId) {
    const deck = await api.getDeck(item.deckId);
    return { ...base, deck: { id: deck.id, name: deck.name, document: deck.document, files: deck.files, brand: deck.brand, passages: deck.passages, calendars: deck.calendars, quizzes: deck.quizzes } };
  }
  if (!item.passage) return null;
  const { reference } = item.passage;
  if (item.passage.youversionId) {
    const found = await api.getYouVersionPassage(item.passage.youversionId, reference);
    const book = parseBibleReference(reference)?.book ?? 0;
    return { ...base, passage: { bibleId: "", youversionId: item.passage.youversionId, reference, bookName: bookNameIn(reference), bible: { name: found.bible.title, abbreviation: found.bible.abbreviation, copyright: found.bible.attribution }, chapters: passageChapters(book, found.parts), projection: found.rights.projection } };
  }
  const found = await api.getBiblePassage(item.passage.bibleId!, reference);
  return { ...base, passage: { bibleId: found.bible.id, reference: found.reference, bookName: bookNameIn(found.reference), bible: found.bible, chapters: found.chapters, projection: found.rights.projection } };
}

/** The book a reference names, as it's written: "1 John" of "1 John 4:7-8". */
const bookNameIn = (reference: string) => reference.replace(/\s*\d[\d:,.\s;-]*$/, "");
