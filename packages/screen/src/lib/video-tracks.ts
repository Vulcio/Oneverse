import { captionsAt, readCaptions, type CaptionCue } from "@oneverse/core";
import { useEffect, useRef, useState, type RefObject } from "react";

/** How often a video's other sound and its subtitles look where it is (ms). */
const SOUND_LOOKS_MS = 250;
const CAPTIONS_LOOK_MS = 100;
/** Nearer than this (seconds) the two are heard as one; further than the other, it's moved there rather than hurried. */
const TOGETHER = 0.04;
const APART = 0.3;
/** Moved there, it's given this long (ms) to play again before it's moved once more. */
const MOVES_EVERY_MS = 1_000;

/**
 * A video heard in another language (issue #996): the file in `sound` plays
 * with the one in `film`, itself silent, and follows whatever is done to it.
 * Answers whether the browser refuses to play it until someone clicks the page.
 */
export function useVideoSound(film: RefObject<HTMLVideoElement | null>, sound: RefObject<HTMLAudioElement | null>, url: string | null): RefObject<boolean> {
  const refused = useRef(false);
  useEffect(() => {
    const [video, audio] = [film.current, sound.current];
    refused.current = false;
    if (!url || !video || !audio) return;
    let moved = -Infinity;
    let starting = false;
    const follow = () => {
      if (video.paused || video.ended || video.seeking || video.readyState < video.HAVE_FUTURE_DATA) {
        if (!audio.paused) audio.pause();
        return;
      }
      const behind = video.currentTime - audio.currentTime;
      const now = performance.now();
      if (Math.abs(behind) > APART) {
        if (!audio.seeking && now - moved > MOVES_EVERY_MS) {
          moved = now;
          audio.currentTime = video.currentTime;
        }
        audio.playbackRate = video.playbackRate;
      } else audio.playbackRate = video.playbackRate * (Math.abs(behind) > TOGETHER ? 1 + Math.sign(behind) * 0.05 : 1);
      if (!audio.paused || audio.ended || refused.current || starting) return;
      starting = true;
      audio
        .play()
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "NotAllowedError") refused.current = true;
        })
        .finally(() => (starting = false));
    };
    const moves = () => {
      moved = -Infinity;
      follow();
    };
    const clicked = () => {
      refused.current = false;
      follow();
    };
    const events = ["play", "playing", "pause", "waiting", "ended", "ratechange"];
    for (const event of events) video.addEventListener(event, follow);
    video.addEventListener("seeked", moves);
    for (const name of ["pointerup", "keydown"]) window.addEventListener(name, clicked);
    const every = setInterval(follow, SOUND_LOOKS_MS);
    follow();
    return () => {
      for (const event of events) video.removeEventListener(event, follow);
      video.removeEventListener("seeked", moves);
      for (const name of ["pointerup", "keydown"]) window.removeEventListener(name, clicked);
      clearInterval(every);
      audio.pause();
    };
  }, [url]);
  return refused;
}

const read = new Map<string, Promise<CaptionCue[]>>();
function captionsOf(url: string): Promise<CaptionCue[]> {
  const known = read.get(url);
  if (known) return known;
  const fetched = fetch(url).then(async (response) => (response.ok ? readCaptions(await response.text()) : Promise.reject(new Error(String(response.status)))));
  read.set(url, fetched);
  // Tried again the next time they're asked for.
  fetched.catch(() => read.delete(url));
  return fetched;
}

/** What `film`'s subtitles say now; "" when nothing, or when there are none. */
export function useCaptions(film: RefObject<HTMLVideoElement | null>, url: string | null): string {
  const [said, setSaid] = useState("");
  useEffect(() => {
    setSaid("");
    if (!url) return;
    let every: ReturnType<typeof setInterval> | undefined;
    let live = true;
    captionsOf(url).then(
      (cues) => {
        const look = () => film.current && setSaid(captionsAt(cues, film.current.currentTime));
        if (!live) return;
        look();
        every = setInterval(look, CAPTIONS_LOOK_MS);
      },
      () => undefined,
    );
    return () => {
      live = false;
      clearInterval(every);
    };
  }, [url]);
  return said;
}
