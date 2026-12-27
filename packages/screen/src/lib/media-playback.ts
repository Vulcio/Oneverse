import { mediaPositionAt, MEDIA_PLAYED_EVERY_MS, type MediaPlayback, type MediaPlayed } from "@oneverse/core";
import { createContext, useContext, useEffect, useRef, type RefObject } from "react";
import { loadYouTubeApi, YT_BUFFERING, YT_PLAYING, type YTPlayer } from "./youtube-api";

/**
 * The video or the sound of the slide a screen shows, run by whoever presents
 * (issue #995): what they asked of it, and where to say how it goes. Null
 * where nobody runs it (an editor, Play in Slides).
 */
export interface MediaHere {
  slide: string;
  element: string;
  playback: MediaPlayback | null;
  /** The server's clock less this device's (ms). */
  offset: number;
  /** Left out where nobody watches it (a presenter's own view): it's followed there without a word. */
  report?: (played: MediaPlayed) => void;
}
export const MediaPlaybackHere = createContext<MediaHere | null>(null);

/** The same, for one element of a slide: null when it isn't the one run. */
export function useMediaHere(slide: string, element: string): MediaHere | null {
  const here = useContext(MediaPlaybackHere);
  return here && here.slide === slide && here.element === element ? here : null;
}

interface Part {
  start?: number;
  end?: number;
  loop: boolean;
}

const follows = ({ playback }: MediaHere) => (playback ? { follows: playback.at } : {});

/** Nearer than this (seconds) to where it should be, it's left there: moving it would be seen, being there isn't. */
const NEAR = 0.4;
/** A file the network failed is begun again this many times, waiting longer each time: some 25 seconds in all. */
const RETRIES = 4;
/** YouTube's state of a video there but not begun. */
const YT_CUED = 5;
/** YouTube's player is asked where it is this often (ms): it doesn't say by itself. */
const YOUTUBE_ASKED_MS = 500;
/** Its player does what it's told in its own frame, and says so a moment later (ms): until then it's still where it was. */
const YOUTUBE_DOES_MS = 700;

/**
 * A video or an audio file, playing as soon as it's there, with its sound
 * unless `muted`: a browser plays none until someone has clicked the page, so
 * it goes on without it until then, rather than not at all. Run by whoever
 * presents when there's `here`; `unheard`, whether the sound played beside it
 * was refused.
 */
export function useMediaPlayer(ref: RefObject<HTMLMediaElement | null>, url: string, muted: boolean, part: Part, here: MediaHere | null, unheard?: () => boolean) {
  const playback = here?.playback ?? null;
  const asked = playback ? JSON.stringify(playback) : null;
  const latest = useRef({ part, here });
  latest.current = { part, here };
  /** How many times it was begun again after the network failed it. */
  const retried = useRef({ url, times: 0 });
  if (retried.current.url !== url) retried.current = { url, times: 0 };

  useEffect(() => {
    const media = ref.current;
    if (!media) return;
    let live = true;
    const heard = () => (media.muted = false);
    const play = () =>
      media.play().catch((error: unknown) => {
        if (!live || muted || !(error instanceof DOMException) || error.name !== "NotAllowedError") return;
        media.muted = true;
        void media.play().catch(() => undefined);
        for (const name of ["pointerup", "keydown"]) window.addEventListener(name, heard, { once: true });
      });
    const follow = () => {
      if (!playback) return;
      media.playbackRate = playback.speed;
      const { part, here } = latest.current;
      const to = mediaPositionAt(playback, { ...part, duration: Number.isFinite(media.duration) ? media.duration : null }, Date.now() + (here?.offset ?? 0));
      if (Math.abs(media.currentTime - to) > NEAR) media.currentTime = to;
      if (!playback.playing) media.pause();
      // At its end already: it stays there.
      else if (to < Math.min(part.end ?? Infinity, media.duration || Infinity)) void play();
    };
    let retry: ReturnType<typeof setTimeout> | undefined;
    // A browser gives a file up for good once a part of it can't be read: begun again, it goes on from where it was.
    const failed = () => {
      if (media.error?.code !== MediaError.MEDIA_ERR_NETWORK || !url.startsWith("http") || retried.current.times >= RETRIES) return;
      const at = media.currentTime;
      const goesOn = () => {
        if (!live) return;
        if (playback) return follow();
        media.currentTime = at;
        void play();
      };
      retry = setTimeout(() => {
        media.addEventListener("loadedmetadata", goesOn, { once: true });
        // As another address: what the browser holds of this one is what failed.
        const again = new URL(url);
        again.searchParams.set("again", String(retried.current.times));
        media.src = again.href;
      }, 300 * 4 ** retried.current.times++);
    };
    media.addEventListener("error", failed);
    if (media.error) failed();
    if (!playback) {
      if (!muted) void play();
    } else if (media.readyState >= media.HAVE_METADATA) follow();
    else media.addEventListener("loadedmetadata", follow, { once: true });
    return () => {
      live = false;
      clearTimeout(retry);
      media.removeEventListener("error", failed);
      media.removeEventListener("loadedmetadata", follow);
      for (const name of ["pointerup", "keydown"]) window.removeEventListener(name, heard);
    };
  }, [url, muted, asked]);

  const says = !!here?.report;
  useEffect(() => {
    const media = ref.current;
    if (!media || !says) return;
    const say = () => {
      const { here } = latest.current;
      if (!here?.report || media.readyState < media.HAVE_METADATA) return;
      const { duration } = media;
      here.report({ slide: here.slide, element: here.element, playing: !media.paused && !media.ended, position: media.currentTime, duration: Number.isFinite(duration) ? duration : null, speed: media.playbackRate, ...follows(here), ...(((media.muted && !muted) || unheard?.()) && { silent: true as const }) });
    };
    const events = ["loadedmetadata", "play", "pause", "seeked", "ended", "ratechange", "volumechange"];
    for (const event of events) media.addEventListener(event, say);
    const every = setInterval(say, MEDIA_PLAYED_EVERY_MS);
    say();
    return () => {
      for (const event of events) media.removeEventListener(event, say);
      clearInterval(every);
    };
  }, [url, muted, says]);
}

/** The subtitles YouTube has for the video, once its captions module is there. */
function captionTracks(player: YTPlayer): { languageCode?: string; displayName?: string; languageName?: string }[] {
  try {
    const tracks = player.getOption("captions", "tracklist");
    return Array.isArray(tracks) ? (tracks as { languageCode?: string }[]).filter((one) => typeof one?.languageCode === "string") : [];
  } catch {
    return [];
  }
}

/** YouTube's subtitles in a language, or none: its player has no parameter to turn them off, only its captions module. */
function showCaptions(player: YTPlayer, language: string | undefined) {
  try {
    const track = language ? captionTracks(player).find((one) => one.languageCode === language) : undefined;
    player.setOption("captions", "track", track ?? {});
  } catch {
    // Not this video, or not any more: it shows what YouTube shows.
  }
}

/**
 * YouTube's player in `frame`, run by whoever presents through YouTube's own
 * API. Without it (YouTube's script not reached) the video plays by itself,
 * as it does where nobody runs it. The language it's heard in can't be picked:
 * that API has nothing for it, and plays the original.
 */
export function useYouTubePlayer(frame: RefObject<HTMLElement | null>, src: string | null, muted: boolean, part: Part, here: MediaHere | null) {
  const playback = here?.playback ?? null;
  const asked = playback ? JSON.stringify(playback) : null;
  const latest = useRef({ part, here, muted });
  latest.current = { part, here, muted };
  const running = useRef<{ player: YTPlayer; follow: () => void } | null>(null);
  const run = !!here;

  useEffect(() => {
    const target = frame.current;
    if (!target || !src || !run) return;
    let live = true;
    let player: YTPlayer | null = null;
    let ready = false;
    let silent = false;
    let settled = 0;
    /** Something to say, once it's settled. */
    let owes = false;
    let every: ReturnType<typeof setInterval> | null = null;
    let captions: MediaPlayed["captions"];
    const heard = () => {
      silent = false;
      if (!latest.current.muted) player?.unMute();
    };
    const say = () => {
      const { here } = latest.current;
      if (!player || !ready || !here?.report) return;
      owes = performance.now() < settled;
      if (owes) return;
      const state = player.getPlayerState();
      const playing = state === YT_PLAYING || state === YT_BUFFERING;
      here.report({ slide: here.slide, element: here.element, playing, position: Math.max(0, player.getCurrentTime() || 0), duration: player.getDuration() || null, speed: player.getPlaybackRate() || 1, ...follows(here), ...(silent && { silent: true as const }), ...(captions && { captions }) });
    };
    const follow = () => {
      const { here, part, muted } = latest.current;
      if (!player || !ready) return;
      if (muted || silent) player.mute();
      else player.unMute();
      showCaptions(player, here?.playback?.captions);
      const playback = here?.playback;
      if (!playback) return;
      settled = performance.now() + YOUTUBE_DOES_MS;
      owes = true;
      player.setPlaybackRate(playback.speed);
      const to = mediaPositionAt(playback, { ...part, duration: player.getDuration() || null }, Date.now() + here.offset);
      const away = Math.abs((player.getCurrentTime() || 0) - to) > NEAR;
      if (playback.playing) {
        if (away) player.seekTo(to, true);
        if (to < Math.min(part.end ?? Infinity, player.getDuration() || Infinity)) player.playVideo();
      } else {
        player.pauseVideo();
        // One that hasn't begun would begin by being moved: its address says where it starts.
        if (away && player.getPlayerState() >= 0 && player.getPlayerState() !== YT_CUED) player.seekTo(to, true);
      }
    };
    void loadYouTubeApi()
      .then((yt) => {
        if (!live) return;
        player = new yt.Player(target, {
          events: {
            onReady: () => {
              ready = true;
              // Asked for, so its languages are known; none is shown until one is picked.
              player!.loadModule("captions");
              running.current = { player: player!, follow };
              follow();
              say();
            },
            onStateChange: () => say(),
            onPlaybackRateChange: () => say(),
            // The captions module comes once the video plays, and again with each one.
            onApiChange: () => {
              if (!player) return;
              const tracks = captionTracks(player);
              if (tracks.length) captions = tracks.slice(0, 200).map((one) => ({ language: one.languageCode!.slice(0, 40), name: (one.displayName || one.languageName || one.languageCode!).slice(0, 100) }));
              showCaptions(player, latest.current.here?.playback?.captions);
              say();
            },
            // Nobody has clicked this page: it plays without its sound until then, as a file does.
            onAutoplayBlocked: () => {
              if (!player || latest.current.muted) return;
              silent = true;
              player.mute();
              player.playVideo();
              for (const name of ["pointerup", "keydown"]) window.addEventListener(name, heard, { once: true });
            },
          },
        });
        let ticks = 0;
        every = setInterval(() => {
          if (!player || !ready) return;
          // Moved, YouTube forgets where the part ends.
          const { end, start = 0, loop } = latest.current.part;
          if (end && player.getPlayerState() === YT_PLAYING && player.getCurrentTime() >= end) {
            if (loop) player.seekTo(start, true);
            else player.pauseVideo();
          }
          if (owes || ++ticks % Math.round(MEDIA_PLAYED_EVERY_MS / YOUTUBE_ASKED_MS) === 0) say();
        }, YOUTUBE_ASKED_MS);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      running.current = null;
      if (every) clearInterval(every);
      for (const name of ["pointerup", "keydown"]) window.removeEventListener(name, heard);
      player?.destroy();
    };
  }, [src, run]);

  useEffect(() => running.current?.follow(), [asked, muted]);
}
