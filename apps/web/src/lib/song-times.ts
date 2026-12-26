import { createDeviceStore } from "@oneverse/ui/lib/device-store";

/**
 * The time a player gave a song (issue #963): how long autoscroll takes
 * through it, instead of its own duration or the one its tempo makes. Kept
 * on the device, by song, until it's saved to the song or put back.
 */

/** The shortest and longest time a song is given, in seconds. */
const SONG_TIME_RANGE = { min: 10, max: 36000 };

type Times = Record<string, number>;

const times = createDeviceStore<Times>("songverse.songTimes", {
  fallback: {},
  parse: (raw) => {
    const kept: unknown = raw ? JSON.parse(raw) : {};
    return Object.fromEntries(Object.entries(kept && typeof kept === "object" ? kept : {}).filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0));
  },
  format: (value) => (Object.keys(value).length > 0 ? JSON.stringify(value) : null),
});

/** Durations just saved to their songs from here, while the page's data still says what it did (`over`). */
const saved = new Map<string, { seconds: number; over: number | null }>();

export interface SongTime {
  /** The duration the page's data says, in seconds; null when there's none. */
  loaded: number | null;
  /** The song's own: the same, or one just saved from here. */
  own: number | null;
  /** The one this device goes by instead, when it isn't the song's. */
  here: number | null;
  /** What autoscroll goes by; null: worked out from the tempo. */
  seconds: number | null;
}

/** Each song's time, by its id and the duration its page's data says. */
export function useSongTimes(): (songVersionId: string | undefined, durationSeconds: number | null | undefined) => SongTime {
  const all = times.use();
  return (songVersionId, durationSeconds) => {
    const loaded = durationSeconds && durationSeconds > 0 ? durationSeconds : null;
    const just = songVersionId ? saved.get(songVersionId) : undefined;
    const own = just && just.over === loaded ? just.seconds : loaded;
    const kept = songVersionId ? all[songVersionId] : undefined;
    const here = kept && kept !== own ? kept : null;
    return { loaded, own, here, seconds: here ?? own };
  };
}

/** A song's time on this device; null puts its own back. */
export function setSongTime(songVersionId: string, seconds: number | null) {
  const next = { ...times.get() };
  if (seconds === null) delete next[songVersionId];
  else next[songVersionId] = Math.min(SONG_TIME_RANGE.max, Math.max(SONG_TIME_RANGE.min, Math.round(seconds)));
  times.set(next);
}

/** Saved to the song: its own from now on, over what the page loaded. */
export function songTimeSaved(songVersionId: string, seconds: number, over: number | null) {
  saved.set(songVersionId, { seconds, over });
  setSongTime(songVersionId, null);
}
