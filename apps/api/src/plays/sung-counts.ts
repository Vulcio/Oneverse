import type { SongSung, SungFilter } from "@oneverse/core";

/** What's read of a play to count it. */
export interface PlayCounted {
  workId: string | null;
  songVersionId: string | null;
  title: string;
  date: Date;
}

/** A song as sung: the dates, each once, and the version sung last. */
export interface SongDates {
  /** YYYY-MM-DD, oldest first. */
  dates: string[];
  title: string;
  songVersionId: string | null;
}

/** A song never sung is "New" only once the record covers this long before: in a record begun last week, everything would be. */
export const NEW_AFTER_DAYS = 60;
/** Not sung lately: not in this many months. */
export const LATELY_MONTHS = 6;
/** The songs sung most: over this many months. */
export const MOST_MONTHS = 12;

export const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** The day `months` months before (YYYY-MM-DD): a month too short for it, its last day. */
export function monthsBefore(day: string, months: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  const wanted = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  date.setUTCDate(Math.min(wanted, new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()));
  return dayOf(date);
}

const daysAfter = (day: string, days: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000));

/**
 * Plays put together by song: `rootOf` says which works are one song (copies
 * of one catalogue number); one that isn't in Songverse goes by its title.
 */
export function songDates(plays: PlayCounted[], rootOf: (workId: string) => string): Map<string, SongDates> {
  const songs = new Map<string, SongDates & { days: Set<string> }>();
  for (const play of [...plays].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const key = play.workId ? rootOf(play.workId) : `title:${play.title.trim().toLowerCase()}`;
    const song = songs.get(key) ?? { days: new Set<string>(), dates: [], title: play.title, songVersionId: null };
    songs.set(key, song);
    const day = dayOf(play.date);
    if (!song.days.has(day)) song.dates.push(day);
    song.days.add(day);
    song.title = play.title;
    song.songVersionId = play.songVersionId ?? song.songVersionId;
  }
  return songs;
}

/** How often a song was sung before `before`, in a record begun on `since`; `dates` are all before it, oldest first. */
export function sungCounts(dates: string[], before: string, since: string): SongSung {
  const from = (months: number) => {
    const start = monthsBefore(before, months);
    return dates.filter((day) => day >= start).length;
  };
  return {
    last6Months: from(6),
    last12Months: from(12),
    total: dates.length,
    first: dates[0] ?? null,
    last: dates.at(-1) ?? null,
    isNew: dates.length === 0 && daysAfter(since, NEW_AFTER_DAYS) <= before,
    since,
  };
}

/** The songs of a filter but "never", in its order: the most sung in 12 months, or those not sung in 6, most sung first. */
export function sungInOrder(songs: Map<string, SongDates>, filter: Exclude<SungFilter, "never">, before: string): string[] {
  const start = monthsBefore(before, filter === "most" ? MOST_MONTHS : LATELY_MONTHS);
  const counted = [...songs].map(([key, song]) => ({ key, song, recent: song.dates.filter((day) => day >= start).length }));
  const shown = counted.filter((one) => (filter === "most" ? one.recent > 0 : one.recent === 0));
  const score = (one: (typeof shown)[number]) => (filter === "most" ? one.recent : one.song.dates.length);
  return shown
    .sort((a, b) => score(b) - score(a) || b.song.dates.at(-1)!.localeCompare(a.song.dates.at(-1)!) || a.song.title.localeCompare(b.song.title))
    .map((one) => one.key);
}

/** First sung on or after `from`, and not merely because the record had just begun. */
export const firstSungIn = (song: SongDates, from: string, since: string) => song.dates[0]! >= from && song.dates[0]! >= daysAfter(since, NEW_AFTER_DAYS);
