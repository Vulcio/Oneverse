import { chartSeconds, formatDuration, positionAtSeconds, scrollPath, scrollStops, secondsAtPosition, type ChartBar, type PathPoint, type RenderedChart, type SongDocumentV2 } from "@oneverse/core";
import { useEffect, useRef } from "react";
import { sheetLeads } from "#/lib/sheet-pages";
import { passSelector } from "@oneverse/screen/components/song-chart";

/**
 * Autoscroll (issue #414), in Live and in Practice: the page moves through a
 * song as it's played, in its time - its duration, or what its bars and tempo
 * make - keeping the line due now about a third of the way down the screen.
 * An intro or an instrumental takes its own time; the page slows down for it
 * and picks up again gently, and goes on into the next song the same way
 * (`scrollPath`, issue #963). While the song's stems, its recording or its
 * metronome play, it follows them instead of its own clock.
 *
 * It ends with the last song's end at the bottom of what's seen, not further
 * (`endLine`, issue #972): the last lines are read where they are.
 *
 * Anything that would make the page jump (the text size, a new time, the
 * music moved) is caught up with smoothly instead.
 *
 * Scrolled by hand (issue #508), it lets go: while a finger, a trackpad, a
 * wheel, the keys or the scrollbar move the page, and while it glides on
 * after a flick, autoscroll doesn't touch it. Then it eases back in from where
 * the page was left. Following the music, the nudge moves where the line
 * played sits on the screen, for the rest of that song; scrolled away from
 * it (reading ahead), the page comes back to the music a little later.
 */

/** One song on the page, as autoscroll goes through it. */
export interface AutoscrollSong {
  /** Where its chart is: its lines are found in it by `data-pass` and `data-line-id`. Without them (a PDF), it moves through it evenly. */
  element: HTMLElement | null;
  bars: readonly ChartBar[];
  /** How long each bar lasts, in seconds (`barSeconds`). */
  seconds: readonly number[];
}

export interface AutoscrollOptions {
  /** What scrolls: an element, or the page (`document.scrollingElement`). */
  scroller: () => HTMLElement | null;
  /** The songs, top to bottom, on into the next. */
  songs: () => AutoscrollSong[];
  playing: boolean;
  /** The music playing one of the songs: the song's index, and where it is, in beats from its start. Followed rather than the clock. */
  music: { song: number; position: () => number } | null;
  /** Where the line due now is kept, in pixels from the top of what's seen. */
  readingLine: (scroller: HTMLElement) => number;
  /** Where the last song's end stops, in pixels from the top of what's seen: its bottom, above what floats over it. */
  endLine: (scroller: HTMLElement) => number;
  /** On its own clock, the song it's in now (its index): told as it changes. */
  onSong?: (song: number) => void;
  /** The last song's end reached. */
  onEnd: () => void;
}

interface Clock {
  song: number;
  /** Beats from the song's start. */
  beat: number;
}

/** How fast the page catches up with a jump, per second: within a pixel or so of it in about a second. */
const CATCH_UP = 5;
/** The same, coming back to the music from further down or up. */
const RETURN = 3;
/** Further than this from where it was going, in pixels, is a jump: caught up with, not made at once. */
const JUMP = 1;
/** How long the page must be still, after a hand scroll and its glide, before autoscroll takes it back, in ms. */
const SETTLE_MS = 250;
/** Read ahead by hand while the music plays: how long before the page comes back to the music, in ms. */
const LOOK_AHEAD_MS = 3000;
/** How much of the screen's height, at its top and bottom, doesn't count as the line played being seen. */
const SEEN_MARGIN = 0.05;
/** How often the lines are measured again, in ms (text size, columns, a window resized). */
const MEASURE_MS = 500;
/** This close to a song's top, in pixels, the page is at its start. */
const AT_TOP = 24;

export function useAutoscroll(options: AutoscrollOptions): void {
  const latest = useRef(options);
  latest.current = options;
  // Where it was paused: started again there, it carries on rather than starting the line (or a long intro) again.
  const paused = useRef<{ clock: Clock; position: number; head: HTMLElement | null } | null>(null);
  const { playing } = options;
  useEffect(() => {
    if (!playing) return;
    const scroller = latest.current.scroller();
    if (!scroller) return;
    // The browser keeping a line in place as the page changes above it would look like a hand scrolling.
    const anchoring = scroller.style.overflowAnchor;
    scroller.style.overflowAnchor = "none";
    // The song it was started from: the page is at its top as it starts, whatever the reading line says.
    let from = 0;
    let points: PathPoint[] = [];
    let path = scrollPath(points);
    let starts: number[] = [];
    let timed: (readonly number[])[] = [];
    let measuredAt = -Infinity;
    const measure = (songs: readonly AutoscrollSong[]) => {
      timed = songs.map((song) => song.seconds);
      starts = songStarts(songs, from);
      const next = pathPoints(scroller, songs, from, starts, latest.current.readingLine(scroller), latest.current.endLine(scroller));
      if (next.length === points.length && next.every((point, i) => Math.abs(point.y - points[i]!.y) < 0.5 && Math.abs(point.t - points[i]!.t) < 0.001)) return;
      points = next;
      path = scrollPath(points);
    };
    const timeOf = (songs: readonly AutoscrollSong[], clock: Clock) => {
      const song = songs[clock.song];
      return song ? (starts[clock.song] ?? 0) + secondsAtPosition(song.bars, song.seconds, clock.beat) : path.duration;
    };
    const clockOf = (songs: readonly AutoscrollSong[], time: number): Clock => {
      let song = from;
      while (song < songs.length - 1 && starts[song + 1]! <= time) song++;
      const one = songs[song];
      return { song, beat: one ? positionAtSeconds(one.bars, one.seconds, time - starts[song]!) : 0 };
    };
    /** The song the page is at the top of, or else the moment the page is at. */
    const clockHere = (songs: readonly AutoscrollSong[], at: number): Clock => {
      const top = songs.findIndex((song, index) => index > 0 && song.element && Math.abs(topOf(scroller, song.element) - at) <= AT_TOP);
      from = Math.max(0, top);
      points = [];
      measure(songs);
      return top > 0 ? { song: top, beat: 0 } : clockOf(songs, path.timeAt(at + latest.current.readingLine(scroller)));
    };
    let position = scroller.scrollTop;
    const opening = latest.current.songs();
    let clock = clockHere(opening, position);
    const before = paused.current;
    if (before && before.head === (opening[0]?.element ?? null) && before.clock.song >= from && Math.abs(before.position - position) <= 2) clock = before.clock;
    let last = performance.now();
    // Where it started, or a hand left it: past the song's end, the page isn't brought back up to it.
    let left = position;
    let told = -1;
    // Where it's going (the path, on the screen), and how far off it the page still is.
    let goal = NaN;
    let pace = 0;
    let off = 0;
    let offSpeed = 0;
    // A hand on the page: a finger moving it, the scrollbar held, or the page moved by something
    // other than autoscroll (a wheel, a trackpad, the keys, a glide after a flick) not long ago.
    let dragging = false;
    let handAt = -Infinity;
    let handled = false;
    // Following the music: where the line played sits, moved by a hand (pixels below the reading line), for that song.
    let nudge = { song: -1, by: 0 };
    // Read ahead while the music plays: when the page goes back to it (0: not reading ahead).
    let returnAt = 0;
    let returning = false;
    const target = page(scroller) ? window : scroller;
    const onScroll = () => {
      if (Math.abs(scroller.scrollTop - position) > 2) handAt = performance.now();
    };
    const onTouchMove = () => {
      dragging = true;
      handAt = performance.now();
    };
    const onRelease = () => {
      if (!dragging) return;
      dragging = false;
      handAt = performance.now();
    };
    // The scrollbar held: a press on the scroller itself, not on what's in it.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target === scroller || (page(scroller) && event.target === document.documentElement)) dragging = true;
    };
    const onWheel = () => {
      handAt = performance.now();
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onRelease, { passive: true });
    window.addEventListener("touchcancel", onRelease, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onRelease, { passive: true });
    let frame = requestAnimationFrame(function step(now) {
      const { songs: songsOf, music, readingLine, onEnd } = latest.current;
      const songs = songsOf();
      const elapsed = Math.max(0, Math.min(now - last, 250)) / 1000;
      last = now;
      if (now - measuredAt > MEASURE_MS || songs.length !== timed.length || songs.some((song, i) => song.seconds !== timed[i])) {
        measure(songs);
        measuredAt = now;
      }
      const line = readingLine(scroller);
      const following = music && songs[music.song] ? music : null;
      const beat = following ? following.position() : NaN;
      const played: Clock | null = following && Number.isFinite(beat) ? { song: following.song, beat: Math.max(0, beat) } : null;
      // A hand on the page, or a sheet turning its own pages with the music: leave it be.
      if (dragging || now - handAt < SETTLE_MS || sheetLeads()) {
        position = scroller.scrollTop;
        handled = true;
        frame = requestAnimationFrame(step);
        return;
      }
      if (handled) {
        // Let go: carry on from here.
        handled = false;
        position = scroller.scrollTop;
        goal = NaN;
        if (played) {
          const y = path.yAt(timeOf(songs, played)) - position;
          const seen = y >= scroller.clientHeight * SEEN_MARGIN && y <= scroller.clientHeight * (1 - SEEN_MARGIN);
          if (seen) {
            nudge = { song: played.song, by: y - line };
            left = position;
            returnAt = 0;
          } else returnAt = now + LOOK_AHEAD_MS;
        } else {
          clock = clockHere(songs, position);
          left = position;
        }
      }
      if (played) {
        if (now < returnAt) {
          // Reading ahead: the page stays where it was left until it's time to go back.
          frame = requestAnimationFrame(step);
          return;
        }
        if (returnAt) {
          returnAt = 0;
          returning = true;
          left = 0;
        }
        // The music is in a song before the one it was started from: the whole page counts.
        if (played.song < from) {
          from = 0;
          measure(songs);
        }
        clock = played;
      } else if (!following) clock = clockOf(songs, timeOf(songs, clock) + elapsed);
      if (played && nudge.song !== played.song) nudge = { song: played.song, by: 0 };
      if (!following && clock.song !== told) {
        told = clock.song;
        latest.current.onSong?.(told);
      }
      const time = timeOf(songs, clock);
      const distance = scroller.scrollHeight - scroller.clientHeight;
      const wanted = path.yAt(time) - line - (played ? nudge.by : 0);
      const end = path.yAt(path.duration) - line;
      const next = !played && left > end ? Math.min(distance, left) : Math.max(0, Math.min(distance, Math.max(end, left), wanted));
      const speed = next === wanted ? path.speedAt(time) : 0;
      if (Number.isNaN(goal)) {
        // Starting: from where the page is, picking up speed.
        off = position - next;
        offSpeed = -speed;
      } else {
        const expected = goal + pace * elapsed;
        if (Math.abs(next - expected) > JUMP) {
          off += expected - next;
          offSpeed += pace - speed;
        }
      }
      goal = next;
      pace = speed;
      // The rest of the way, slowing down as it gets there (a critically damped spring).
      const rate = returning ? RETURN : CATCH_UP;
      const pull = offSpeed + rate * off;
      const decay = Math.exp(-rate * elapsed);
      off = (off + pull * elapsed) * decay;
      offSpeed = (offSpeed - rate * pull * elapsed) * decay;
      if (Math.abs(off) < 0.5 && Math.abs(offSpeed) < 1) {
        off = 0;
        offSpeed = 0;
        returning = false;
      }
      position = Math.max(0, Math.min(distance, goal + off));
      scroller.scrollTop = position;
      const ended = !following && time >= path.duration && off === 0;
      if (ended) onEnd();
      else frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      paused.current = { clock, position, head: latest.current.songs()[0]?.element ?? null };
      scroller.style.overflowAnchor = anchoring;
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onRelease);
      window.removeEventListener("touchcancel", onRelease);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onRelease);
    };
  }, [playing]);
}

/** Whether what scrolls is the page itself. */
function page(scroller: HTMLElement): boolean {
  return scroller === document.scrollingElement;
}

/** Where on the page (in the scroller's content) a place on the screen is. */
function onPage(scroller: HTMLElement, screenY: number): number {
  return screenY - (page(scroller) ? 0 : scroller.getBoundingClientRect().top) + scroller.scrollTop;
}

/** Where the page is with a song at its top, a little room above it. */
function topOf(scroller: HTMLElement, element: HTMLElement): number {
  return onPage(scroller, element.getBoundingClientRect().top) - 8;
}

/** When each song starts, in seconds from the start of the one at `from`. */
function songStarts(songs: readonly AutoscrollSong[], from: number): number[] {
  let start = 0;
  return songs.map((song, index) => {
    const at = start;
    if (index >= from) start += song.seconds.reduce((sum, length) => sum + length, 0);
    return at;
  });
}

/**
 * Where the lines are on the page and when each is due, top to bottom, from
 * the song at `from`: a line's bars at the line, bars without words at their
 * pass. Never higher than the one before (columns), nor than the reading line
 * with that song's top at the top of what's seen (it starts there), nor lower
 * than where the reading line is with the last song's end at `endLine`, or
 * with the page at its bottom. A song ends as the next one starts; the last,
 * at the bottom of its chart.
 */
function pathPoints(scroller: HTMLElement, songs: readonly AutoscrollSong[], from: number, starts: readonly number[], line: number, endLine: number): PathPoint[] {
  const end = songs.at(-1)?.element?.getBoundingClientRect().bottom;
  const lowest = Math.min(scroller.scrollHeight - scroller.clientHeight, end === undefined ? Infinity : onPage(scroller, end) - endLine) + line;
  const head = songs[from]?.element;
  let floor = from > 0 && head ? topOf(scroller, head) + line : line;
  // It starts with the page as it is, the first line wherever that puts it, rather than rushing it up to the reading line.
  const points: PathPoint[] = [{ t: 0, y: floor }];
  const add = (t: number, y: number) => {
    if (t <= 0) return;
    floor = Math.max(floor, Math.min(lowest, y));
    points.push({ t, y: floor });
  };
  songs.forEach((song, index) => {
    const element = song.element;
    if (index < from || !element) return;
    const start = starts[index]!;
    const box = element.getBoundingClientRect();
    const seen = new Set<string>();
    let found = 0;
    for (const stop of scrollStops(song.bars)) {
      const pass = element.querySelector<HTMLElement>(passSelector(stop.passId));
      const firstOfPass = !seen.has(stop.passId);
      seen.add(stop.passId);
      const lineElement = stop.lineId && pass ? pass.querySelector<HTMLElement>(`[data-line-id="${CSS.escape(stop.lineId)}"]`) : null;
      // A line not shown (a chord grid, say): its pass, for the pass's first bars.
      const target = lineElement ?? (firstOfPass || !stop.lineId ? pass : null);
      if (!target || target.getClientRects().length === 0) continue;
      add(start + secondsAtPosition(song.bars, song.seconds, stop.start), onPage(scroller, target.getBoundingClientRect().top));
      found += 1;
    }
    if (found === 0) add(start, onPage(scroller, box.top));
    if (index === songs.length - 1) add(start + song.seconds.reduce((sum, length) => sum + length, 0), onPage(scroller, box.bottom));
  });
  return points;
}

/**
 * How long a song lasts, for its details (issue #414): its own duration
 * ("3:40"), or the one worked out from its bars and tempo, marked as a guess
 * ("~3:40"); null when there's nothing to play.
 */
export function songLengthText(chart: RenderedChart, durationSeconds: number | null | undefined, document?: Pick<SongDocumentV2, "sections"> | null): string | null {
  if (durationSeconds && durationSeconds > 0) return formatDuration(durationSeconds);
  const seconds = chartSeconds(chart, null, document);
  return seconds > 0 ? `~${formatDuration(seconds)}` : null;
}
