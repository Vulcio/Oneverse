/**
 * The path autoscroll takes down the page (issue #414, smoothed in #963):
 * where the page is at each moment, from where its lines are and when each
 * is due. A line due when it's played makes a page that stops at an intro
 * and rushes at the next lines; the path averages that over some seconds, so
 * the page speeds up and slows down gently, and goes from one song to the
 * next as it goes from line to line.
 */

/** Something on the page (`y`, in pixels) and when it's due (`t`, in seconds); both only ever go on. */
export interface PathPoint {
  t: number;
  y: number;
}

export interface ScrollPath {
  /** How long it takes, in seconds. */
  duration: number;
  /** Where the page is then, in pixels. */
  yAt: (t: number) => number;
  /** How fast it goes then, in pixels a second. */
  speedAt: (t: number) => number;
  /** When the page is there: the earliest, where it stands still. */
  timeAt: (y: number) => number;
}

/** How far around each moment the path is averaged, in seconds, either way: twice over, so about double. */
const SMOOTH_SECONDS = 4;
/** No more than this share of the whole path, for a short one. */
const SMOOTH_SHARE = 1 / 8;
/** How finely the path is worked out, in seconds. */
const STEP_SECONDS = 0.25;

export function scrollPath(points: readonly PathPoint[]): ScrollPath {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return { duration: 0, yAt: () => 0, speedAt: () => 0, timeAt: () => 0 };
  const duration = last.t - first.t;
  if (!(duration > 0)) return { duration: 0, yAt: () => last.y, speedAt: () => 0, timeAt: () => 0 };
  const count = Math.max(8, Math.ceil(duration / STEP_SECONDS));
  const step = duration / count;
  let ys: number[] = [];
  let at = 0;
  for (let i = 0; i <= count; i++) {
    const t = first.t + i * step;
    while (at < points.length - 2 && points[at + 1]!.t <= t) at++;
    const from = points[at]!;
    const to = points[at + 1]!;
    ys.push(to.t > from.t ? from.y + Math.min(1, (t - from.t) / (to.t - from.t)) * (to.y - from.y) : to.y);
  }
  const reach = Math.round(Math.min(SMOOTH_SECONDS, duration * SMOOTH_SHARE) / step);
  if (reach > 0) ys = averaged(averaged(ys, reach), reach);
  const clamp = (t: number) => Math.min(duration, Math.max(0, t));
  const partOf = (t: number) => {
    const place = clamp(t) / step;
    const index = Math.min(count - 1, Math.floor(place));
    return { index, share: place - index };
  };
  return {
    duration,
    yAt: (t) => {
      const { index, share } = partOf(t);
      return ys[index]! + share * (ys[index + 1]! - ys[index]!);
    },
    speedAt: (t) => {
      if (t < 0 || t >= duration) return 0;
      const { index } = partOf(t);
      return (ys[index + 1]! - ys[index]!) / step;
    },
    timeAt: (y) => {
      if (y <= ys[0]!) return 0;
      let low = 0;
      let high = count;
      if (y > ys[count]!) return duration;
      // The first place as far down as `y`.
      while (low < high) {
        const middle = (low + high) >> 1;
        if (ys[middle]! >= y) high = middle;
        else low = middle + 1;
      }
      const before = ys[low - 1]!;
      return (low - 1 + (y - before) / (ys[low]! - before)) * step;
    },
  };
}

/**
 * Each value averaged with the `reach` before it and after it. Past the ends
 * the path goes on as it came, turned about the end: it starts and ends
 * exactly where it did.
 */
function averaged(values: readonly number[], reach: number): number[] {
  const end = values.length - 1;
  const valueAt = (i: number) => (i < 0 ? 2 * values[0]! - values[Math.min(end, -i)]! : i > end ? 2 * values[end]! - values[Math.max(0, 2 * end - i)]! : values[i]!);
  const out: number[] = [];
  let sum = 0;
  for (let i = -reach; i <= reach; i++) sum += valueAt(i);
  for (let i = 0; i <= end; i++) {
    out.push(sum / (2 * reach + 1));
    sum += valueAt(i + reach + 1) - valueAt(i - reach);
  }
  return out;
}
