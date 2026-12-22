import type { BibleSourceFormat } from "../../scriptures/bible.js";
import type { PassageChapter } from "../../scriptures/references.js";

/** YouVersion's App Key (issue #304): never the key, only whether the database has one; none: YouVersion off. */
export interface YouVersionSettings {
  source: "database" | "env" | "none";
  hasDatabaseKey: boolean;
  /** Whether passages are kept as long as YouVersion's Cache-Control allows (issue #485): yes by default. */
  cache: boolean;
  /** Where that comes from: the admin's, YOUVERSION_CACHE, or neither (yes). */
  cacheSource: "database" | "env" | "default";
}

/** One of YouVersion's last answers (issue #485), as Admin > Bibles lists it: its Cache-Control and what it allows. */
export interface YouVersionAnswer {
  at: string;
  /** The path and query asked (never the App Key). */
  asked: string;
  status: number;
  cacheControl: string | null;
  age: number | null;
  /** Seconds the server may keep it, and a screen; null when the header says nothing (not kept). */
  shared: number | null;
  private: number | null;
}

/** A YouVersion version (issue #304): its attribution goes with every passage shown. */
export interface YouVersionBible {
  id: number;
  abbreviation: string;
  title: string;
  languageTag: string;
  copyright: string | null;
  /** The copyright line, else the version's title and info (a text out of copyright). */
  attribution: string;
  info: string | null;
  link: string | null;
}

/**
 * A passage of a YouVersion version (issue #304): verses or whole chapters as
 * YouVersion gives them, never to be kept - `rights` says what else it may
 * be used for, nothing until a version's licence is read.
 */
export interface YouVersionPassage {
  reference: string;
  bible: YouVersionBible;
  parts: { id: string; reference: string; text: string }[];
  rights: { offline: boolean; projection: boolean; export: boolean };
}

/**
 * A version's book as the version names it (issue #507): its name and
 * abbreviation in the version's language, and each chapter's verses (index
 * 0: chapter 1) - for an imported Bible, what its file has; for YouVersion's,
 * what YouVersion lists.
 */
export interface BibleVersionBook {
  number: number;
  name: string;
  abbreviation: string | null;
  verses: number[];
}

/** A verse YouVersion's search found (issue #507): its USFM id ("JHN.3.16", "1CO.13.4-8") and its reference as the version names its books - never its text. */
export interface YouVersionSearchVerse {
  id: string;
  reference: string;
}

/** A topic YouVersion relates to a search: a theme to search for in turn, with narrower ones. */
export interface YouVersionSearchTopic {
  id: number | null;
  text: string;
  subtopics: string[];
}

/**
 * What a search in a YouVersion version found (issue #507): verses (as
 * references, read one at a time), related topics, and what YouVersion made
 * of the query - its intent, spellings it suggests, and the corrected query
 * it searched instead, if it did. `next`: the next page of verses, if any.
 */
export interface YouVersionSearchResult {
  verses: YouVersionSearchVerse[];
  topics: YouVersionSearchTopic[];
  userIntent: "unknown" | "text" | "topical" | "reference" | null;
  didYouMean: string[];
  searchInsteadFor: string | null;
  next: string | null;
}

/** What an imported Bible may be used for beyond being read (issue #301): the admin's to say, off until then. */
export interface BibleRights {
  projection: boolean;
  offline: boolean;
  export: boolean;
}

/** A Bible imported from a file (issue #301), with its books as it names them. */
export interface ImportedBible {
  id: string;
  name: string;
  abbreviation: string | null;
  language: string | null;
  copyright: string | null;
  books: { number: number; name: string; osisId?: string; chapters: number }[];
  rights: BibleRights;
}

/** As Admin > Bibles lists it: how its import went too. */
export interface AdminBible extends ImportedBible {
  status: "IMPORTING" | "READY" | "FAILED";
  error: string | null;
  sourceFormat: BibleSourceFormat | null;
  verseCount: number;
  createdAt: string;
}

/** A passage of an imported Bible (issue #301), chapter by chapter, with its copyright line. */
export interface BiblePassage {
  reference: string;
  bible: Pick<ImportedBible, "id" | "name" | "abbreviation" | "copyright">;
  chapters: PassageChapter[];
  rights: BibleRights;
}
