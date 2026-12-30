/**
 * The rules of a plays import (issue #1028) that need no database: when a
 * row is refused before any song is looked for, what a row comes to once its
 * song is found (or not), the rows the record already has, the counts, and
 * the songs to ask for in Library > Requests.
 */

/** One past play, as an import gives it: a song by id, or by songbook number, CCLI number or title (and artist). */
export interface PlayRow {
  date: string;
  songId?: string;
  songbook?: string;
  ccli?: string;
  title?: string;
  artist?: string;
  eventType?: string;
  key?: string;
  position?: number;
}

/** A number of a songbook made from a catalogue that no one has started yet. */
export interface PendingEntry {
  songbookId: string;
  songbook: string;
  catalogEntryId: string;
  number: string;
  title: string;
}

/** What a row came to: the song it matched, or why not. */
export interface RowResult {
  row: number;
  date: string;
  outcome: "matched" | "fromCatalog" | "unmatched" | "alreadyRecorded" | "refused";
  song?: { id: string; title: string; matchedBy: "id" | "songbook" | "ccli" | "title" };
  /** Unmatched: the songs it could be, to pick from and send again by id. */
  candidates?: { id: string; title: string; artists: string[] }[];
  /** fromCatalog: the songbook entry no one has started yet, which the import starts (a blank song, as Start does). */
  catalogEntry?: { songbookId: string; songbook: string; number: string; title: string };
  eventType?: { id: string | null; name: string };
  reason?: string;
}

export type MatchedSong = { id: string; title: string; workId: string; ccli: string | null };

/** What looking for a row's song found. */
export type SongMatch =
  | { refused: string }
  | { song: MatchedSong; by: "id" | "songbook" | "ccli" | "title"; candidates?: undefined; pending?: undefined }
  | { song: null; by?: undefined; candidates?: undefined; pending: PendingEntry }
  | { song: null; by?: undefined; candidates: { id: string; title: string; artists: string[] }[]; pending?: undefined };

/** A play to write, as the row gives it. */
export interface PlayData {
  songVersionId: string | null;
  workId: string | null;
  title: string;
  ccli: string | null;
  typeId: string | null;
  typeName: string | null;
  key: string | null;
  position: number | null;
  date: Date;
}

/** A row's result, with what's written for it and what a request would ask. */
export type ImportRow = RowResult & { data?: PlayData; asked?: { artist: string | null; songbook: string | null }; pending?: PendingEntry };

export const isoDate = (date: Date) => date.toISOString().slice(0, 10);

/** A title or a name compared loosely: no accents, case or punctuation. */
export const foldText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const digits = (ccli: string) => ccli.replace(/\D/g, "");

/**
 * A songbook number as people write it - "JEM0850", "JEM 850", "JEMK-135" - as
 * the songbook's abbreviation and its number without leading zeros; null when
 * it isn't one.
 */
export function songbookNumber(text: string): { abbreviation: string; code: string } | null {
  const match = /^\s*([\p{L}][\p{L}.]*)[\s\-#n°.]*0*(\d+[a-z]?)\s*$/iu.exec(text);
  return match ? { abbreviation: foldText(match[1]!).replace(/ /g, ""), code: match[2]!.toLowerCase() } : null;
}

/** A songbook entry's number as compared: no leading zeros, any case. */
export const entryCode = (code: string) => code.trim().toLowerCase().replace(/^0+(?=\d)/, "");

/** Why a row is refused before its song is looked for (its date, or nothing to find a song by); null when it isn't. */
export function rowRefusal(row: PlayRow, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || Number.isNaN(Date.parse(`${row.date}T00:00:00Z`))) return "date must be YYYY-MM-DD";
  if (row.date >= today) return "only past dates can be recorded";
  if (!row.songId && !row.songbook?.trim() && !row.ccli?.trim() && !row.title?.trim()) return "a row needs a songId, a songbook number, a ccli or a title";
  return null;
}

/** Rows asking for the same song the same way are looked up once. */
export const matchKey = (row: PlayRow) => JSON.stringify([row.songId, row.songbook && songbookNumber(row.songbook), row.ccli, row.title && foldText(row.title), row.artist && foldText(row.artist)]);

/** The team's event types by folded name: its own over its organisation's of the same name. */
export function eventTypesByName<T extends { name: string; teamId: string | null }>(types: T[]): Map<string, T> {
  const byName = new Map<string, T>();
  for (const type of [...types].sort((a, b) => Number(!!a.teamId) - Number(!!b.teamId))) byName.set(foldText(type.name), type);
  return byName;
}

/** What a row comes to once its song was looked for: the song, a catalogue entry to start, or the songs it could be - and the play to write. */
export function rowResult(result: ImportRow, row: PlayRow, match: SongMatch, typeByName: Map<string, { id: string; name: string }>): ImportRow {
  if ("refused" in match) return Object.assign(result, { outcome: "refused", reason: match.refused });
  const typeName = row.eventType?.trim() || null;
  const type = typeName ? typeByName.get(foldText(typeName)) : undefined;
  if (typeName) result.eventType = { id: type?.id ?? null, name: type?.name ?? typeName };
  if (match.song) result.song = { id: match.song.id, title: match.song.title, matchedBy: match.by };
  else if (match.pending) {
    result.outcome = "fromCatalog";
    result.pending = match.pending;
    result.catalogEntry = { songbookId: match.pending.songbookId, songbook: match.pending.songbook, number: match.pending.number, title: match.pending.title };
  } else Object.assign(result, { outcome: "unmatched", candidates: match.candidates, asked: { artist: row.artist?.trim() || null, songbook: row.songbook?.trim() || null } });
  result.data = {
    songVersionId: match.song?.id ?? null,
    workId: match.song?.workId ?? null,
    title: match.song?.title ?? match.pending?.title ?? (row.title?.trim() || row.songbook?.trim() || `CCLI ${digits(row.ccli ?? "")}`),
    ccli: match.song?.ccli ?? (row.ccli ? digits(row.ccli) || null : null),
    typeId: type?.id ?? null,
    typeName: type?.name ?? typeName,
    key: row.key?.trim() || null,
    position: row.position ?? null,
    date: new Date(`${row.date}T00:00:00Z`),
  };
  return result;
}

/** The dates the rows to write fall on, once each. */
export const datesOf = (results: ImportRow[]) => [...new Set(results.flatMap((result) => (result.data ? [result.data.date.getTime()] : [])))].map((time) => new Date(time));

/** Left out: what the record has already (the same song, or title, on the same day), or a row twice in this import. */
export function markAlreadyRecorded(results: ImportRow[], existing: { date: Date; workId: string | null; title: string }[]): void {
  const playKey = (date: Date, workId: string | null, title: string, pending?: PendingEntry) => `${isoDate(date)}|${pending ? `entry:${pending.catalogEntryId}` : (workId ?? `title:${foldText(title)}`)}`;
  const seen = new Set(existing.map((play) => playKey(play.date, play.workId, play.title)));
  for (const result of results) {
    if (!result.data) continue;
    const key = playKey(result.data.date, result.data.workId, result.data.title, result.pending);
    if (seen.has(key)) {
      result.outcome = "alreadyRecorded";
      delete result.data;
    } else seen.add(key);
  }
}

/** The rows written: those matched or from a catalogue, and those unmatched unless they're skipped. */
export const rowsToWrite = (results: ImportRow[], skipUnmatched: boolean | undefined) =>
  results.filter((result) => result.data && (result.outcome === "matched" || result.outcome === "fromCatalog" || (result.outcome === "unmatched" && !skipUnmatched)));

/** How many rows came to each outcome. */
export function outcomeCounts(results: RowResult[]) {
  const count = (outcome: RowResult["outcome"]) => results.filter((result) => result.outcome === outcome).length;
  return { matched: count("matched"), fromCatalog: count("fromCatalog"), unmatched: count("unmatched"), alreadyRecorded: count("alreadyRecorded"), refused: count("refused") };
}

/** A row as the answer gives it: without what was kept to write it. */
export const publicRow = ({ data: _data, asked: _asked, pending: _pending, ...rest }: ImportRow): RowResult => rest;

/** The catalogue entries to start, once each. */
export function entriesToStart(toWrite: ImportRow[]): Map<string, PendingEntry> {
  const toStart = new Map<string, PendingEntry>();
  for (const result of toWrite) if (result.pending) toStart.set(result.pending.catalogEntryId, result.pending);
  return toStart;
}

/** A song not in Songverse, once: what a request asks for, with how often it was sung. */
export interface MissingSong {
  title: string;
  artist: string | null;
  songbook: string | null;
  dates: string[];
  rows: ImportRow[];
}

/** The songs not in Songverse, once each by their folded title. */
export function missingSongs(results: ImportRow[]): Map<string, MissingSong> {
  const missing = new Map<string, MissingSong>();
  for (const result of results) {
    if (result.outcome !== "unmatched" || !result.data) continue;
    const key = foldText(result.data.title);
    const one = missing.get(key) ?? { title: result.data.title, artist: result.asked?.artist ?? null, songbook: result.asked?.songbook ?? null, dates: [], rows: [] };
    missing.set(key, one);
    one.dates.push(result.date);
    one.rows.push(result);
  }
  return missing;
}

/** A request's note for a missing song: its songbook number, and how often and when it was sung. */
export function missingSongNote(one: Pick<MissingSong, "songbook" | "dates">): string {
  const dates = [...one.dates].sort();
  return [one.songbook, `Sung ${dates.length} time${dates.length === 1 ? "" : "s"}, ${dates[0]}${dates.length > 1 ? ` to ${dates.at(-1)}` : ""} (imported past plays)`].filter(Boolean).join(" · ");
}
