import { z } from "zod";

/**
 * What a video file is heard in besides its own sound, and its subtitles
 * (issue #996). Browsers play only the first sound of a file, so each other
 * language is a file of its own beside the video, played with it.
 */

/** The most languages a video is heard in, and has subtitles in. */
export const VIDEO_AUDIO_MAX = 20;
export const VIDEO_CAPTIONS_MAX = 40;
/** How a playback names the video's own sound, when another is its original. */
export const VIDEO_OWN_AUDIO = "video";

const TAG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
export const trackLanguage = z.string().max(35).regex(TAG, "language must be a language's code, like fr or pt-BR");
const file = z.string().min(1).max(40);
const name = z.string().trim().min(1).max(60).optional().describe("What tells it from another in the same language: a commentary, for the hard of hearing");

export const VideoCaptionsSchema = z.strictObject({ file, language: trackLanguage, name });
export const VideoAudioSchema = z.strictObject({ file, language: trackLanguage, name, original: z.literal(true).optional().describe("It's the video's original language, played unless another is picked; else the video's own sound is") });
export type VideoTrack = z.output<typeof VideoCaptionsSchema>;
export type VideoAudio = z.output<typeof VideoAudioSchema>;

/** A video's languages, as its element has them. */
export const videoTracks = {
  language: trackLanguage.optional().describe("The language of the file's own sound, when it's known"),
  audio: z.array(VideoAudioSchema).max(VIDEO_AUDIO_MAX).optional().describe("The other languages it's heard in, each a sound file played with it"),
  captions: z.array(VideoCaptionsSchema).max(VIDEO_CAPTIONS_MAX).optional().describe("Its subtitles, each a WebVTT file"),
};
export const VideoTracksSchema = z.strictObject(videoTracks);
export type VideoTracks = z.output<typeof VideoTracksSchema>;

/** A language's code the short way, as files write it otherwise (`fre`, `fra` and `fr` are one); null for none or one that isn't known. */
export function trackLanguageCode(code: string | null | undefined): string | null {
  if (!code || !TAG.test(code)) return null;
  try {
    const [canonical] = Intl.getCanonicalLocales(code);
    return !canonical || ["und", "mul", "zxx", "mis"].includes(canonical) ? null : canonical;
  } catch {
    return null;
  }
}

/** The language a file's name says it's in: `Film.fr.srt`, `Film.pt-BR.vtt`; null when it says none. */
export function captionsFileLanguage(filename: string): string | null {
  const said = /[._ -]([a-z]{2,3}(?:-[a-z]{2,4})?)(?:[._ -](?:sdh|cc|forced|hi))?\.(?:srt|vtt)$/i.exec(filename)?.[1];
  const code = trackLanguageCode(said?.toLowerCase());
  if (!code) return null;
  // "Film the.srt" isn't in a language called "the": one Intl can name is one.
  return new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(code) ? code : null;
}

/** What it's heard in when nobody has picked: the original, else its own sound (null). */
export const originalAudio = ({ audio }: Pick<VideoTracks, "audio">): string | null => audio?.find((one) => one.original)?.file ?? null;

/** The file it's heard from as `picked` says (`MediaPlayback.audio`); null for its own sound. One that's gone is the original again. */
export function playedAudio(tracks: Pick<VideoTracks, "audio">, picked: string | undefined): string | null {
  if (picked === VIDEO_OWN_AUDIO) return null;
  return tracks.audio?.find((one) => one.file === picked)?.file ?? originalAudio(tracks);
}

/** The tracks with their files' ids changed, those without one left out. */
export function renameTracks<T extends Pick<VideoTracks, "audio" | "captions">>(tracks: T, rename: (file: string) => string | null | undefined): T {
  const renamed = <V extends { file: string }>(list: V[] | undefined) =>
    list?.flatMap((one) => {
      const file = rename(one.file);
      return file ? [{ ...one, file }] : [];
    });
  const [audio, captions] = [renamed(tracks.audio), renamed(tracks.captions)];
  const next = { ...tracks, audio, captions };
  if (!audio?.length) delete next.audio;
  if (!captions?.length) delete next.captions;
  return next;
}
