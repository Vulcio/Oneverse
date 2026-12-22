import { BIBLE_BOOKS, bibleBook, bibleBookChapters, bibleBookName, bibleBookVerses, type ApiClient, type BibleBookLocale, type BibleVersionBook, type ImportedBible, type SetItemPassage, type YouVersionBible } from "@oneverse/core";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

/** A version to read: a Bible imported on the server, or one of YouVersion's. */
export interface PickerVersion {
  key: string;
  kind: "imported" | "youversion";
  id: string;
  name: string;
  abbreviation: string | null;
  /** Its language's tag ("es"), when it says: its books are named and sorted in it. */
  language: string | null;
  /** Its books, numbered as BIBLE_BOOKS, with their chapters. */
  books: PickerBook[];
}

/** A book as the picker offers it: named as the version names it (issue #507), once its list has come. */
interface PickerBook {
  number: number;
  name: string;
  chapters: number;
  /** Each chapter's verses (index 0: chapter 1); empty when not known. */
  verses: number[];
}

/** A language: its tag ("fr") and its name in the reader's language ("French"). */
export interface PickerLanguage {
  tag: string;
  label: string;
}

/** Languages YouVersion has many versions in, offered besides the reader's and the imported Bibles'. Any other can be typed. */
const COMMON_LANGUAGES = ["en", "fr", "es", "pt", "de", "it", "nl", "ro", "pl", "ru", "uk", "el", "ar", "he", "tr", "fa", "hi", "zh", "ja", "ko", "vi", "th", "id", "tl", "sw", "am", "yo", "ig", "ha", "ht", "mg", "ln", "sv", "no", "da", "fi", "hu", "cs"];

/** A Bible's language as a tag: "fr" for "fr-FR", "FRA" or "fre". */
const THREE_LETTER: Record<string, string> = { eng: "en", fra: "fr", fre: "fr", spa: "es", por: "pt", deu: "de", ger: "de", ita: "it", nld: "nl", dut: "nl", ron: "ro", rum: "ro", pol: "pl", rus: "ru", ukr: "uk", ell: "el", gre: "el", ara: "ar", heb: "he", zho: "zh", chi: "zh", kor: "ko", jpn: "ja", swa: "sw", hat: "ht", mlg: "mg", lin: "ln" };
function languageTag(language: string | null): string | null {
  if (!language) return null;
  const primary = language.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return THREE_LETTER[primary] ?? (primary.length === 2 ? primary : null);
}

/** The languages to offer: the reader's first, then those of the server's Bibles, then the rest by name. */
function pickerLanguages(uiLanguage: string, imported: ImportedBible[]): PickerLanguage[] {
  const names = new Intl.DisplayNames([uiLanguage], { type: "language" });
  const label = (tag: string) => {
    try {
      const name = names.of(tag) ?? tag;
      return name.charAt(0).toLocaleUpperCase(uiLanguage) + name.slice(1);
    } catch {
      return tag;
    }
  };
  const ui = uiLanguage.split("-")[0] ?? "en";
  const server = imported.map((bible) => languageTag(bible.language)).filter((tag): tag is string => !!tag && tag !== ui);
  const rest = COMMON_LANGUAGES.filter((tag) => tag !== ui && !server.includes(tag)).map((tag) => ({ tag, label: label(tag) }));
  rest.sort((a, b) => a.label.localeCompare(b.label, uiLanguage));
  return [{ tag: ui, label: label(ui) }, ...[...new Set(server)].map((tag) => ({ tag, label: label(tag) })), ...rest];
}

/** A version as the picker shows it: an imported Bible with its own books, or a YouVersion one with every book. */
function importedVersion(bible: ImportedBible, locale: BibleBookLocale): PickerVersion {
  return {
    key: `imported:${bible.id}`,
    kind: "imported",
    id: bible.id,
    name: bible.name,
    abbreviation: bible.abbreviation,
    language: languageTag(bible.language),
    // Only books a reference can name, named as the Bible names them (issue #507); verses as most Bibles count them until its own count comes.
    books: bible.books.filter((book) => bibleBook(book.number)).map((book) => ({ number: book.number, name: book.name.trim() || bibleBookName(book.number, locale), chapters: book.chapters, verses: bibleBookVerses(book.number) ?? [] })),
  };
}
function youVersionVersion(bible: YouVersionBible, locale: BibleBookLocale): PickerVersion {
  return {
    key: `youversion:${bible.id}`,
    kind: "youversion",
    id: String(bible.id),
    name: bible.title,
    abbreviation: bible.abbreviation,
    language: languageTag(bible.languageTag),
    // In the reader's language until the version's own list comes (issue #507).
    books: BIBLE_BOOKS.filter((book) => book.number <= 66).map((book) => ({ number: book.number, name: book.names[locale], chapters: bibleBookChapters(book.number) ?? 1, verses: bibleBookVerses(book.number) ?? [] })),
  };
}

/**
 * A version with its own list of books (issue #507): named as it names them,
 * with its chapters and verses - for YouVersion's, only the books it has.
 */
function withVersionBooks(version: PickerVersion, own: BibleVersionBook[] | undefined): PickerVersion {
  if (!own?.length) return version;
  const byNumber = new Map(own.map((book) => [book.number, book]));
  const books = (version.kind === "youversion" ? own.filter((book) => bibleBook(book.number)).sort((a, b) => a.number - b.number) : version.books).flatMap((book): PickerBook[] => {
    const mine = byNumber.get(book.number);
    if (!mine) return version.kind === "youversion" ? [] : [book as PickerBook];
    const known = mine.verses.length > 0 && mine.verses.some((count) => count > 0);
    const before = version.books.find((one) => one.number === book.number);
    return [{ number: book.number, name: mine.name || before?.name || bibleBookName(book.number, "en"), chapters: known ? mine.verses.length : (before?.chapters ?? bibleBookChapters(book.number) ?? 1), verses: known ? mine.verses : (before?.verses ?? []) }];
  });
  return { ...version, books };
}

/** Where the last language and version read are kept on this device. */
const LANGUAGE_KEY = "oneverse.bible.language";
const VERSION_KEY = "oneverse.bible.version";

export function stored(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
export function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept: picked again next time.
  }
}

/** A set's passage's version, to pick it again when the passage is changed (issue #310). */
export function versionOfPassage(passage: Pick<SetItemPassage, "bibleId" | "youversionId" | "bible">, locale: BibleBookLocale): PickerVersion {
  if (passage.youversionId !== undefined) {
    return youVersionVersion({ id: passage.youversionId, abbreviation: passage.bible?.abbreviation ?? "", title: passage.bible?.name ?? `YouVersion ${passage.youversionId}`, languageTag: "", copyright: null, attribution: "", info: null, link: null }, locale);
  }
  return { key: `imported:${passage.bibleId}`, kind: "imported", id: passage.bibleId, name: passage.bible?.name ?? "", abbreviation: passage.bible?.abbreviation ?? null, language: null, books: [] };
}

/**
 * Each version's own list of books (issue #507), asked once a page load: the
 * server keeps YouVersion's as long as YouVersion allows, so a version is
 * asked of YouVersion once, whoever picks it.
 */
const bookLists = new Map<string, Promise<BibleVersionBook[]>>();
function versionBooks(api: ApiClient, version: Pick<PickerVersion, "key" | "kind" | "id">): Promise<BibleVersionBook[]> {
  let found = bookLists.get(version.key);
  if (!found) {
    found = (version.kind === "youversion" ? api.getYouVersionBooks(Number(version.id)) : api.getBibleBooks(version.id)).catch(() => {
      // Asked again next time; the built-in names and counts meanwhile.
      bookLists.delete(version.key);
      return [];
    });
    bookLists.set(version.key, found);
  }
  return found;
}

/**
 * The versions to read a passage in (issue #310): the Bibles imported on the
 * server and YouVersion's, in a language - the reader's to begin with, any
 * other picked - the language and version kept on this device. `current`, a
 * set's passage's version, stays offered whatever the language.
 */
export function useBibleVersions(api: ApiClient, current?: PickerVersion | null) {
  const { i18n } = useTranslation();
  const locale: BibleBookLocale = i18n.language.startsWith("fr") ? "fr" : "en";
  const [imported, setImported] = useState<ImportedBible[] | null>(null);
  const [hasYouVersion, setHasYouVersion] = useState(false);
  const [language, setLanguageState] = useState(() => stored(LANGUAGE_KEY) || i18n.language.split("-")[0] || "en");
  const [youversion, setYouversion] = useState<YouVersionBible[]>([]);
  const [versionKey, setVersionKey] = useState(() => current?.key ?? stored(VERSION_KEY));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([api.listBibles(), api.getScriptureProviders().catch(() => ({ youversion: false }))]).then(
      ([bibles, providers]) => {
        setImported(bibles);
        setHasYouVersion(providers.youversion);
      },
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  }, []);
  // YouVersion's versions in the language picked.
  useEffect(() => {
    if (!hasYouVersion) return;
    let live = true;
    void api
      .getYouVersionBibles(language)
      .catch(() => [])
      .then((found) => live && setYouversion(found));
    return () => {
      live = false;
    };
  }, [hasYouVersion, language]);

  const languages = useMemo(() => pickerLanguages(i18n.language, imported ?? []), [i18n.language, imported]);
  // The server's Bibles in that language (and those that don't say theirs), then YouVersion's.
  const versions = useMemo(() => {
    const listed = [
      ...(imported ?? []).filter((bible) => [language, null].includes(languageTag(bible.language))).map((bible) => importedVersion(bible, locale)),
      ...youversion.map((bible) => youVersionVersion(bible, locale)),
    ];
    // The passage's own, named as the server has it when it's listed.
    if (current && !listed.some((one) => one.key === current.key)) {
      const bible = current.kind === "imported" ? imported?.find((one) => one.id === current.id) : undefined;
      if (current.kind === "youversion" || bible) listed.unshift(bible ? importedVersion(bible, locale) : current);
    }
    return listed;
  }, [imported, youversion, language, locale, current]);
  const listed = versions.find((one) => one.key === versionKey) ?? versions[0] ?? null;
  // Its books as it names them, with its chapters' verses (issue #507), once they've come.
  const [ownBooks, setOwnBooks] = useState<{ key: string; books: BibleVersionBook[] } | null>(null);
  useEffect(() => {
    if (!listed) return;
    let live = true;
    void versionBooks(api, listed).then((books) => live && setOwnBooks({ key: listed.key, books }));
    return () => {
      live = false;
    };
  }, [listed]);
  const version = useMemo(() => (listed ? withVersionBooks(listed, ownBooks?.key === listed.key ? ownBooks.books : undefined) : null), [listed, ownBooks]);

  return {
    loaded: imported !== null,
    /** Nothing to read: no Bible imported, YouVersion off. */
    none: imported !== null && imported.length === 0 && !hasYouVersion,
    languages,
    language,
    setLanguage: (tag: string) => {
      setLanguageState(tag);
      store(LANGUAGE_KEY, tag);
      setYouversion([]);
    },
    versions,
    version,
    setVersion: (picked: PickerVersion) => {
      setVersionKey(picked.key);
      store(VERSION_KEY, picked.key);
    },
    error,
  };
}
