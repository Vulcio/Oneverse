/**
 * How often a song was sung (issue #1077), any version of it, by a team or in
 * an organisation's services: a date it was sung on counts once.
 */
export interface SongSung {
  last6Months: number;
  last12Months: number;
  total: number;
  /** YYYY-MM-DD, null when it never was. */
  first: string | null;
  last: string | null;
  /** Never sung, in a record that goes back far enough to say so: marked "New". */
  isNew: boolean;
  /** When the record begins: before it, nobody knows. */
  since: string;
}

/** A team or an organisation whose sung songs one sees. */
export interface SungScope {
  kind: "team" | "organization";
  id: string;
  name: string;
}

/** A scope with something in its record, as Library > Statistics offers them. */
export interface SungScopeSummary extends SungScope {
  since: string;
  /** How many dates it covers. */
  dates: number;
}

/** GET /song-versions/{id}/sung: a song in one team's or organisation's sets. */
export interface SongSungBy extends SongSung {
  by: SungScope;
  last3Months: number;
  /** The last 12 months, oldest first ("2026-01"). */
  months: { month: string; count: number }[];
  /** By event type over the last 12 months, the most first; null: no type. */
  types: { name: string | null; count: number }[];
  /** The key it was sung in most, of the dates that say. */
  usualKey: string | null;
  /** The last dates, newest first; their set, when there is one the viewer opens. */
  dates: { date: string; setId: string | null }[];
}

/** A song in a team's or organisation's statistics. */
export interface SungSong {
  title: string;
  /** Null when it isn't in Songverse, or the viewer can't open it. */
  songVersionId: string | null;
  /** In the period. */
  count: number;
  total: number;
  first: string;
  last: string;
}

/** GET /sung/statistics: what a team or an organisation's services sang over a period. */
export interface SungStatistics {
  by: SungScope;
  /** When its record begins; null: nothing recorded yet. */
  since: string | null;
  /** The period's first day; null: all of it. */
  from: string | null;
  dates: number;
  /** Songs sung, all dates added up. */
  plays: number;
  /** Different songs. */
  songs: number;
  /** The event types' names in the record, to count one only. */
  types: string[];
  /** The most sung in the period, most first. */
  most: SungSong[];
  /** Sung for the first time in the period, newest first. */
  firstTimes: SungSong[];
  /** Not sung in the last 6 months, those sung most before first. */
  notLately: SungSong[];
}
