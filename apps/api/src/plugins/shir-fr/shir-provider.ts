/** The built-in shir.fr plugin's hook (issue #925): its songs in Find chords, beside the Song provider plugin's servers. */
import { Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { songProviderSourceId, type ChordContent, type ProviderMatch, type ShirTest, type SongProviderSongSummary } from "@oneverse/core";
import { pluginState, SHIR_FR_PLUGIN } from "../built-in.js";
import { searchShir, shirCatalogue, ShirError, shirSongUrl } from "./shir-catalogue.js";
import type { ShirSong } from "./shir-song.js";

/** Stands where a Song provider server's ID does. */
export const SHIR_ID = SHIR_FR_PLUGIN.id;
export const shirName = SHIR_FR_PLUGIN.label;

/** What shir.fr asks of who uses its sheets (http://shir.fr/wiki/Télécharger), in the language of its songs. */
const RIGHTS = "Gardez la mention « shir.fr ». Projeter les paroles ou jouer ce chant en public, même à l'église, demande une autorisation (LTC, SACEM).";

const logger = new Logger("shir.fr");

export const shirEnabled = async (): Promise<boolean> => (await pluginState(SHIR_ID)).enabled;

const summaryOf = (song: ShirSong): SongProviderSongSummary => ({
  id: song.id,
  title: song.title,
  // It names who wrote a song, not who sings it: shown as its artists, so two songs of one title stay apart.
  artists: song.writers,
  album: null,
  releaseDate: null,
  key: song.key,
  language: "fr",
  thumbnailUrl: null,
  artworkUrl: null,
  url: shirSongUrl(song),
  hasContent: true,
  versions: [{ id: "chart", name: song.references, key: song.key, capo: null, author: null, rating: null, source: null, url: shirSongUrl(song) }],
});

/** The songs a title finds; null when shir.fr doesn't answer. */
export async function shirSearch(title: string, artist: string | null | undefined, limit: number): Promise<{ songs: SongProviderSongSummary[] | null }> {
  try {
    return { songs: searchShir(await shirCatalogue(), title, artist, limit).map(summaryOf) };
  } catch (error) {
    logger.warn(`Its songs couldn't be read: ${error instanceof Error ? error.message : String(error)}`);
    return { songs: null };
  }
}

async function songById(id: string): Promise<ShirSong> {
  if (!(await shirEnabled())) throw new NotFoundException("The shir.fr plugin is off");
  const catalogue = await shirCatalogue().catch((error: unknown) => {
    throw new ServiceUnavailableException(`${shirName}: ${error instanceof Error ? error.message : String(error)}`);
  });
  const song = catalogue.byId.get(id);
  if (!song) throw new NotFoundException(`${shirName} doesn't have that song anymore`);
  return song;
}

/** A song's chart, for Find chords' Use this chart: its writers as writers, no artist. */
export async function shirChart(id: string): Promise<ChordContent> {
  const song = await songById(id);
  return {
    providerId: SHIR_ID,
    providerName: shirName,
    id: song.id,
    versionId: "chart",
    versionName: song.references,
    title: song.title,
    artists: [],
    writers: song.writers,
    key: song.key,
    capo: null,
    tempo: song.tempo,
    timeSignature: null,
    ccli: null,
    copyright: song.copyright,
    rights: RIGHTS,
    source: null,
    url: shirSongUrl(song),
    content: song.chart,
  };
}

/** The song looked up again for Auto detect's review, beside the music services that have it. */
export async function shirMatch(id: string): Promise<ProviderMatch> {
  const song = await songById(id);
  return {
    title: song.title,
    artist: null,
    album: null,
    releaseDate: null,
    artworkUrl: null,
    thumbnailUrl: null,
    isrc: null,
    composers: song.writers.length ? song.writers : undefined,
    tempo: song.tempo,
    durationSeconds: null,
    source: { provider: "song_providers", id: songProviderSourceId(SHIR_ID, song.id), url: shirSongUrl(song), name: shirName },
  };
}

/** Admin > Plugins' Test connection: the songs asked for now. */
export async function testShir(): Promise<ShirTest> {
  try {
    const { entries, updatedAt } = await shirCatalogue({ now: true });
    return { ok: true, songs: entries.length, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (error) {
    if (error instanceof ShirError) return { ok: false, message: error.message };
    throw error;
  }
}
