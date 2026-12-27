import { captionsFileLanguage, decodeSongFile, readCaptions, readMp4Captions, trackLanguageCode, writeCaptions, type VideoTracks } from "@oneverse/core";
import type { InputAudioTrack } from "mediabunny";
import { AUDIO_ACCEPT, audioFile } from "./audio-file";

/**
 * A video's other languages and its subtitles (issue #996), as they're chosen
 * for it: files of their own beside the video, read out of it here as it's
 * added - copied, not converted - or given with it.
 */
export interface VideoTrackEntry {
  key: string;
  kind: "audio" | "captions";
  /** Null until someone says it: it isn't kept without one. */
  language: string | null;
  name?: string;
  /** To be sent; or the file the item has already. */
  file?: File;
  fileId?: string;
}
export interface VideoTrackEntries {
  /** The language of the video's own sound, when it's known. */
  own: string | null;
  /** The entry that's the original language; null: the video's own sound. */
  original: string | null;
  tracks: VideoTrackEntry[];
}
export const NO_TRACKS: VideoTrackEntries = { own: null, original: null, tracks: [] };

export const CAPTIONS_ACCEPT = ".srt,.vtt,text/vtt,application/x-subrip";
export const TRACKS_ACCEPT = `${CAPTIONS_ACCEPT},${AUDIO_ACCEPT}`;

let made = 0;
const entry = (of: Omit<VideoTrackEntry, "key">): VideoTrackEntry => ({ key: `track-${++made}`, ...of });

/** What the item's video has already. */
export function keptTracks({ language, audio = [], captions = [] }: VideoTracks): VideoTrackEntries {
  const sounds = audio.map((one) => entry({ kind: "audio", language: one.language, name: one.name, fileId: one.file }));
  return {
    own: language ?? null,
    original: sounds[audio.findIndex((one) => one.original)]?.key ?? null,
    tracks: [...sounds, ...captions.map((one) => entry({ kind: "captions", language: one.language, name: one.name, fileId: one.file }))],
  };
}

/** Those of `entries` the item has already, as it's told which it keeps. */
export function tracksToKeep({ own, original, tracks }: VideoTrackEntries): VideoTracks {
  const kept = (kind: VideoTrackEntry["kind"]) => tracks.flatMap((one) => (one.kind === kind && one.fileId && one.language ? [{ ...one, fileId: one.fileId, language: one.language }] : []));
  return {
    ...(own && { language: own }),
    audio: kept("audio").map(({ key, fileId, language, name }) => ({ file: fileId, language, ...(name && { name }), ...(key === original && { original: true as const }) })),
    captions: kept("captions").map(({ fileId, language, name }) => ({ file: fileId, language, ...(name && { name }) })),
  };
}

/** A file given with the video: subtitles, their language as its name says, or another sound; null for anything else. */
export async function trackFile(file: File): Promise<VideoTrackEntry | null> {
  if (/\.(srt|vtt)$/i.test(file.name)) {
    const cues = readCaptions(decodeSongFile(new Uint8Array(await file.arrayBuffer())) ?? "");
    return cues.length ? entry({ kind: "captions", language: captionsFileLanguage(file.name), file }) : null;
  }
  const sound = audioFile(file);
  return sound && entry({ kind: "audio", language: null, name: sound.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 60), file: sound });
}

/** The kinds of sound browsers play, and the file each is copied into. */
const COPIED = { aac: "mp4", mp3: "mp4", flac: "mp4", opus: "webm", vorbis: "webm" } as const;

/** One of a video's sounds copied into a file of its own; null for a kind browsers don't play (AC-3, DTS). */
async function soundOf(track: InputAudioTrack, name: string): Promise<File | null> {
  const { BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, Mp4OutputFormat, Output, WebMOutputFormat } = await import("mediabunny");
  const codec = await track.getCodec();
  const decoderConfig = await track.getDecoderConfig();
  if (!codec || !decoderConfig || !(codec in COPIED)) return null;
  const kind = COPIED[codec as keyof typeof COPIED];
  const target = new BufferTarget();
  const output = new Output({ format: kind === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target });
  const source = new EncodedAudioPacketSource(codec);
  output.addAudioTrack(source);
  await output.start();
  for await (const packet of new EncodedPacketSink(track).packets()) await source.add(packet, { decoderConfig });
  await output.finalize();
  return target.buffer && new File([target.buffer], `${name}.${kind === "mp4" ? "m4a" : "weba"}`, { type: `audio/${kind}` });
}

/** The languages and subtitles inside a video. What can't be read is left out: the video itself plays all the same. */
export async function readVideoTracks(file: File): Promise<VideoTrackEntries> {
  const base = file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 150);
  const [sounds, captions] = await Promise.all([
    soundsIn(file, base).catch(() => NO_TRACKS),
    file.type === "video/webm" ? [] : readMp4Captions(file.size, async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer())),
  ]);
  const written = captions.map(({ language, cues }) => entry({ kind: "captions", language, file: new File([writeCaptions(cues)], `${base}.${language ?? "und"}.vtt`, { type: "text/vtt" }) }));
  return { ...sounds, tracks: [...sounds.tracks, ...written] };
}

async function soundsIn(file: File, base: string): Promise<VideoTrackEntries> {
  const { BlobSource, Input, MP4, QTFF, WEBM } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM] });
  try {
    // A browser plays the first.
    const [own, ...others] = await input.getAudioTracks();
    if (!own) return NO_TRACKS;
    const tracks: VideoTrackEntry[] = [];
    let original: string | null = null;
    for (const track of others) {
      const language = trackLanguageCode(await track.getLanguageCode());
      const sound = await soundOf(track, `${base}.${language ?? tracks.length + 2}`);
      if (!sound) continue;
      const one = entry({ kind: "audio", language, name: (await track.getName())?.trim().slice(0, 60) || undefined, file: sound });
      tracks.push(one);
      if (!own.disposition.original && track.disposition.original) original ??= one.key;
    }
    return { own: trackLanguageCode(await own.getLanguageCode()), original, tracks };
  } finally {
    input.dispose();
  }
}
