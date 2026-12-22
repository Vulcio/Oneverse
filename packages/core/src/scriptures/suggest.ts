/**
 * What someone typing in a search box may mean in the Bible (issue #803):
 * "Exode 14" is a passage, "exo" the start of one. Read as it's typed, so
 * more forgiving than `parseBibleReference`: a reference left unfinished
 * ("Exode 14:", "Jn 3:16-") is read up to there.
 */
import { BIBLE_BOOKS, bibleBook, bibleBookChapters, bibleBookVerses, bookKey, type BibleBookLocale } from "./books.js";
import { formatBibleReference, parseBibleReference } from "./references.js";

/** A book as a version has it: its name there, how many chapters, and each one's verses (none when not known). */
export interface PassageBook {
  number: number;
  name: string;
  chapters: number;
  verses: readonly number[];
}

export interface PassageSuggestion {
  book: number;
  /** The book's name in the version. */
  name: string;
  /** The book's chapters. */
  chapters: number;
  /** The passage, written with the version's name for the book; null while only the book is known. */
  reference: string | null;
  /** The one chapter it's in, whose verses can be picked; null for several chapters, or only a book. */
  chapter: number | null;
  /** That chapter's verses; 0 when not known. */
  verses: number;
  /** The verses in it, first and last; null for the whole chapter, or a list of verses. */
  range: { from: number; to: number } | null;
}

/** The Protestant canon's books, named in `locale`: where no version is picked. */
export function defaultPassageBooks(locale: BibleBookLocale): PassageBook[] {
  return BIBLE_BOOKS.filter((book) => book.number <= 66).map((book) => ({
    number: book.number,
    name: book.names[locale],
    chapters: bibleBookChapters(book.number) ?? 1,
    verses: bibleBookVerses(book.number) ?? [],
  }));
}

/** `from` to `to` in a chapter, as people write it: "Exode 14:13-14", "Jude 3". */
export function versesReference(book: Pick<PassageBook, "number" | "name">, chapter: number, from: number, to: number): string {
  return formatBibleReference({ book: book.number, ranges: [{ start: { chapter, verse: from }, end: { chapter, verse: to } }] }, { bookName: () => book.name });
}

/**
 * The passage `text` names among a version's books, or, while it's only the
 * start of a name, the books it may be (two letters at least), in the
 * Bible's order. Empty for anything else, a chapter the book doesn't have
 * included.
 */
export function suggestPassages(text: string, books: readonly PassageBook[], limit = 3): PassageSuggestion[] {
  const typed = text.trim().replace(/[\s:.,;\-–—]+$/u, "");
  if (!/\p{L}/u.test(typed)) return [];
  const names = books.map((book) => ({ number: book.number, names: [book.name] }));
  // "Jn 3:16-1", on the way to 3:16-18: verse 16 meanwhile.
  const parsed = parseBibleReference(typed, { books: names }) ?? parseBibleReference(typed.replace(/\s*[-–—]\s*\d+$/u, ""), { books: names });
  const book = parsed && books.find((one) => one.number === parsed.book);
  if (parsed && parsed.ranges.length > 0) {
    if (!book || parsed.ranges.some((range) => range.end.chapter > book.chapters)) return [];
    const [range] = parsed.ranges;
    const { start, end } = range!;
    const chapter = parsed.ranges.every((one) => one.start.chapter === start.chapter && one.end.chapter === start.chapter) ? start.chapter : null;
    return [
      {
        book: book.number,
        name: book.name,
        chapters: book.chapters,
        reference: formatBibleReference(parsed, { bookName: () => book.name }),
        chapter,
        verses: chapter ? (book.verses[chapter - 1] ?? 0) : 0,
        range: parsed.ranges.length === 1 && chapter && start.verse !== null && end.verse !== null ? { from: start.verse, to: end.verse } : null,
      },
    ];
  }
  const key = bookKey(typed);
  if (/\p{L}\s*\d/u.test(typed) || key.replace(/^\d/, "").length < 2) return [];
  const starts = (one: PassageBook) => {
    const info = bibleBook(one.number);
    return [one.name, ...(info ? [info.names.en, info.names.fr] : [])].some((name) => bookKey(name).startsWith(key));
  };
  // The book an abbreviation means ("jn") first, then those whose name starts so.
  const found = [...(book ? [book] : []), ...books.filter((one) => one !== book && starts(one))];
  return found.slice(0, limit).map((one) => {
    const whole = one.chapters === 1;
    return { book: one.number, name: one.name, chapters: one.chapters, reference: whole ? one.name : null, chapter: whole ? 1 : null, verses: whole ? (one.verses[0] ?? 0) : 0, range: null };
  });
}
