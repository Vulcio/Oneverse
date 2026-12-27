import { describe, expect, it } from "vite-plus/test";
import { captionsAt, captionsFileLanguage, deckCaptionFileIds, deckFileIds, deckPlayed, emptyDeckDocument, playedAudio, readCaptions, readDeckDocument, readMp4Captions, renameDeckFiles, SetMediaSchema, setMediaDocument, setMediaWithFile, setVideoTracks, trackLanguageCode, VIDEO_OWN_AUDIO, withVideoTracks, writeCaptions, type SetVideo } from "../index.js";

const SRT = "\uFEFF1\r\n00:00:01,000 --> 00:00:04,000\r\n<i>Bonjour</i> à tous\r\n\r\n2\r\n00:00:05,500 --> 00:00:09,000\r\n{\\an8}Deux\r\nlignes &amp; plus\r\n";
/** Two subtitles in French, and nothing else: made with ffmpeg (mov_text). */
const MP4 = "AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAAhmcmVlAAAAQm1kYXQAAAAPQm9uam91ciDDoCB0b3VzAAAAC0RldXgKbGlnbmVzAAAAFnN0eWwAAQAAAAQAAQIQ/////wAAAAACxW1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+gAACMoAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAIUdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAQAAAAAAACMoAAAAAAAAAAAAAAADAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAjKAAAAAAAAQAAAAABjG1kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAPQkAAiVRAGkUAAAAAADBoZGxyAAAAAAAAAABzYnRsAAAAAAAAAAAAAAAAU3VidGl0bGVIYW5kbGVyAAAAATRtaW5mAAAADG5taGQAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAA/HN0YmwAAABkc3RzZAAAAAAAAAABAAAAVHR4M2cAAAAAAAAAAQAAAAAB/wAAAP8AAAAAAAAAAAAAAAAAAQAQ/////wAAABJmdGFiAAEAAQVBcmlhbAAAABRidHJ0AAAAAAAAADMAAAAzAAAAOHN0dHMAAAAAAAAABQAAAAEAD0JAAAAAAQAtxsAAAAABABbjYAAAAAEANWfgAAAAAQAAAAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAUAAAABAAAAKHN0c3oAAAAAAAAAAAAAAAUAAAACAAAAEQAAAAIAAAAjAAAAAgAAABRzdGNvAAAAAAAAAAEAAAAsAAAAPXVkdGEAAAA1bWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAIaWxzdA==";

describe("subtitles", () => {
  it("are read from SubRip and WebVTT alike, without their marks", () => {
    const cues = [
      { from: 1, to: 4, text: "Bonjour à tous" },
      { from: 5.5, to: 9, text: "Deux\nlignes & plus" },
    ];
    expect(readCaptions(SRT)).toEqual(cues);
    expect(readCaptions("WEBVTT\n\nNOTE a note\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:04.000 line:90% align:center\n<v Ann>Bonjour</v> <c.loud>à tous</c>\n\n01:00:00.000 --> 01:00:02.500\nLate")).toEqual([cues[0], { from: 3600, to: 3602.5, text: "Late" }]);
    expect(readCaptions(writeCaptions(cues))).toEqual(cues);
  });

  it("keep a sign that isn't a mark, and one without its empty line before the next", () => {
    expect(readCaptions("00:01.000 --> 00:02.000\n1 < 2 & 3 > 2\n00:02.000 --> 00:03.000\nNext").map((cue) => cue.text)).toEqual(["1 < 2 & 3 > 2", "Next"]);
    expect(readCaptions(writeCaptions([{ from: 0, to: 1, text: "1 < 2 &lt; <b>" }]))[0]!.text).toBe("1 < 2 &lt; <b>");
  });

  it("aren't read from anything else", () => {
    expect(readCaptions("Just words\n\n1:2")).toEqual([]);
    expect(readCaptions("00:05.000 --> 00:01.000\nBackwards")).toEqual([]);
  });

  it("say what's written at a time, two at once too", () => {
    const cues = readCaptions("00:01.000 --> 00:04.000\nOne\n\n00:03.000 --> 00:05.000\nTwo");
    expect([0.9, 1, 3.5, 4, 5].map((at) => captionsAt(cues, at))).toEqual(["", "One", "One\nTwo", "Two", ""]);
  });

  it("are read out of an MP4", async () => {
    const bytes = Uint8Array.from(atob(MP4), (one) => one.charCodeAt(0));
    const read = async (from: number, to: number) => bytes.slice(from, to);
    expect(await readMp4Captions(bytes.length, read)).toEqual([{ language: "fr", cues: [{ from: 1, to: 4, text: "Bonjour à tous" }, { from: 5.5, to: 9, text: "Deux\nlignes" }] }]);
    // Cut short, or something else: none, and no error.
    expect(await readMp4Captions(600, read)).toEqual([]);
    expect(await readMp4Captions(3, async () => new Uint8Array([1, 2, 3]))).toEqual([]);
  });
});

describe("a track's language", () => {
  it("is written the short way, or isn't known", () => {
    expect(["fre", "fra", "FR", "pt-br", "und", "", "12", null].map(trackLanguageCode)).toEqual(["fr", "fr", "fr", "pt-BR", null, null, null, null]);
  });
  it("is read from a subtitles file's name", () => {
    expect(["Film.fr.srt", "Film.en.sdh.srt", "Film-pt-BR.vtt", "Film the.srt", "Film.srt", "fr.txt"].map(captionsFileLanguage)).toEqual(["fr", "en", "pt-BR", null, null, null]);
  });
});

describe("a set's video in several languages", () => {
  const media = SetMediaSchema.parse({ kind: "video", duration: 20 }) as SetVideo;
  const bare = setMediaWithFile(emptyDeckDocument({ width: 1920, height: 1080 }), media, { id: "f_video", filename: "Film.mp4", language: "en" });
  const tracks = { language: "en", audio: [{ file: "f_fr", language: "fr" }, { file: "f_he", language: "he", original: true as const }], captions: [{ file: "f_sub", language: "fr", name: "SDH" }] };
  const film = readDeckDocument(withVideoTracks(bare, tracks));

  it("keeps them as it's changed, and lets go of them with its file", () => {
    expect(setVideoTracks(bare)).toEqual({ language: "en" });
    const changed = setMediaDocument(film, { ...media, loop: true, start: 3 });
    expect(setVideoTracks(changed)).toEqual(tracks);
    expect(deckFileIds(changed)).toEqual(["f_video", "f_fr", "f_he", "f_sub"]);
    expect([...deckCaptionFileIds(changed)]).toEqual(["f_sub"]);
    expect(deckFileIds(setMediaWithFile(changed, media, { id: "f_new", filename: "Other.mp4" }))).toEqual(["f_new"]);
    expect(setVideoTracks(setMediaDocument(film, { ...media, youtube: "dQw4w9WgXcQ" }))).toBeNull();
  });

  it("is copied with them, but for a file that isn't there", () => {
    const copy = renameDeckFiles(film, (id) => (id === "f_fr" ? null : `copy_${id}`));
    expect(setVideoTracks(copy)).toEqual({ language: "en", audio: [{ file: "copy_f_he", language: "he", original: true }], captions: [{ file: "copy_f_sub", language: "fr", name: "SDH" }] });
  });

  it("plays its original unless another is picked", () => {
    expect(deckPlayed(film.slides[0]!)?.tracks).toEqual(tracks);
    expect(playedAudio(tracks, undefined)).toBe("f_he");
    expect(playedAudio(tracks, "f_fr")).toBe("f_fr");
    expect(playedAudio(tracks, VIDEO_OWN_AUDIO)).toBeNull();
    expect(playedAudio(tracks, "gone")).toBe("f_he");
    expect(playedAudio({ audio: [tracks.audio[0]!] }, undefined)).toBeNull();
    expect(playedAudio({}, "f_fr")).toBeNull();
  });
});
