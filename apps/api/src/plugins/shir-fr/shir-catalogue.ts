/**
 * shir.fr's songs (issue #925): the ZIP of every song sheet they offer for
 * use offline (http://shir.fr/wiki/Télécharger; about 1,200 songs, under
 * 1 MB), read into memory the first time someone looks for a song, and
 * asked for again once a day - sent only if it changed. Nothing of it is
 * kept in the database: a song enters Oneverse when someone takes it.
 *
 * The site answers over plain http only (its https certificate ended long
 * ago), so what comes back is read as text, by our own import, and nothing
 * is ever sent to it but the request.
 */
import { foldForMatch } from "@oneverse/core";
import { unzipSync } from "fflate";
import { providerFetch } from "../../metadata/provider-timeout.js";
import { readShirSong, type ShirSong } from "./shir-song.js";

const baseUrl = () => (process.env.SHIR_FR_URL ?? "http://shir.fr").replace(/\/$/, "");
/** The site's own address, for people, wherever its songs are read from. */
const SITE = "http://shir.fr";

const MAX_ZIP_BYTES = 10 * 1024 * 1024;
const MAX_SONG_BYTES = 100 * 1024;
const MAX_SONGS = 10_000;
const FRESH_MS = 24 * 60 * 60 * 1000;
/** After a failure: how long before it's asked again. */
const RETRY_MS = 60 * 1000;

interface Entry {
  song: ShirSong;
  title: string;
  /** Its title with what's in brackets, its other name, kept. */
  names: string;
  writers: string;
  words: string;
}

export interface ShirCatalogue {
  entries: Entry[];
  byId: Map<string, ShirSong>;
  /** When they last changed it. */
  updatedAt: Date | null;
}

export class ShirError extends Error {}

let kept: { catalogue: ShirCatalogue; etag: string | null } | null = null;
let askAgainAt = 0;
let failure: ShirError | null = null;
let asking: Promise<ShirCatalogue> | null = null;

const fold = (text: string) => foldForMatch(text.replace(/[()[\]]/g, " "));

export function readCatalogue(zip: Uint8Array, updatedAt: Date | null): ShirCatalogue {
  let count = 0;
  const files = unzipSync(zip, { filter: (file) => file.name.endsWith(".chordpro") && file.originalSize <= MAX_SONG_BYTES && ++count <= MAX_SONGS });
  const entries: Entry[] = [];
  for (const [name, bytes] of Object.entries(files)) {
    const id = name.slice(name.lastIndexOf("/") + 1, -".chordpro".length).normalize("NFC");
    const song = id && id.length <= 200 ? readShirSong(id, new TextDecoder().decode(bytes)) : null;
    if (!song) continue;
    const words = song.chart.replace(/\{[^}]*\}/g, " ").replace(/\[[^\]]*\]/g, "");
    entries.push({ song, title: foldForMatch(song.title), names: fold(song.title), writers: fold(song.writers.join(" ")), words: fold(words) });
  }
  if (!entries.length) throw new ShirError("Its ZIP has no song sheets");
  return { entries, byId: new Map(entries.map(({ song }) => [song.id, song])), updatedAt };
}

async function readCapped(response: Response): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > MAX_ZIP_BYTES) throw new ShirError("Its ZIP is larger than it can be");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function ask(): Promise<ShirCatalogue> {
  try {
    const response = await providerFetch(`${baseUrl()}/chant/chordpro.zip`, { redirect: "error", headers: kept?.etag ? { "If-None-Match": kept.etag } : {} });
    if (response.status === 304 && kept) return kept.catalogue;
    if (!response.ok) throw new ShirError(`It answered ${response.status}`);
    const changed = new Date(response.headers.get("last-modified") ?? "");
    const catalogue = readCatalogue(await readCapped(response), Number.isNaN(changed.getTime()) ? null : changed);
    kept = { catalogue, etag: response.headers.get("etag") };
    return catalogue;
  } catch (error) {
    if (error instanceof ShirError) throw error;
    if (error instanceof Error && error.name === "TimeoutError") throw new ShirError("It didn't answer in time");
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    throw new ShirError(`It couldn't be read: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

/**
 * The songs, asked for when there are none yet or they're a day old (`now`:
 * asked for again at once). When it doesn't answer, the ones already read
 * stay in use; with none, it throws a ShirError.
 */
export async function shirCatalogue({ now = false } = {}): Promise<ShirCatalogue> {
  if (!now && Date.now() < askAgainAt) {
    if (kept) return kept.catalogue;
    if (failure) throw failure;
  }
  asking ??= ask()
    .then((catalogue) => {
      askAgainAt = Date.now() + FRESH_MS;
      failure = null;
      return catalogue;
    })
    .catch((error: ShirError) => {
      askAgainAt = Date.now() + RETRY_MS;
      failure = error;
      throw error;
    })
    .finally(() => {
      asking = null;
    });
  try {
    return await asking;
  } catch (error) {
    if (kept && !now) return kept.catalogue;
    throw error;
  }
}

/** The songs a title finds, best first: that title, one that starts with it, one that has all its words, then its words in the song's own. */
export function searchShir(catalogue: ShirCatalogue, title: string, artist: string | null | undefined, limit: number): ShirSong[] {
  const wanted = fold(title);
  if (!wanted) return [];
  const bare = foldForMatch(title) || wanted;
  const terms = wanted.split(" ");
  const by = artist ? fold(artist) : "";
  const score = (entry: Entry) => {
    const names = ` ${entry.names} `;
    if (entry.title === bare || entry.names === wanted) return 5;
    if (entry.names.startsWith(`${wanted} `) || names.includes(` ${wanted} `)) return 4;
    if (terms.every((term) => names.includes(` ${term}`))) return 3;
    // A line of the song, as people remember it.
    if (terms.length >= 3 && ` ${entry.words} `.includes(` ${wanted} `)) return 2;
    return 0;
  };
  return catalogue.entries
    .map((entry) => ({ entry, score: score(entry), writer: by && ` ${entry.writers} `.includes(` ${by} `) ? 1 : 0 }))
    .filter((one) => one.score > 0)
    .sort((a, b) => b.score - a.score || b.writer - a.writer || a.entry.names.length - b.entry.names.length || a.entry.names.localeCompare(b.entry.names))
    .slice(0, limit)
    .map((one) => one.entry.song);
}

/** The song's page on shir.fr. */
export const shirSongUrl = (song: ShirSong) => `${SITE}/wiki/${encodeURIComponent(song.id.replace(/ /g, "_"))}`;
