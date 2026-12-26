import { describe, expect, it } from "vite-plus/test";
import { scrollPath, type PathPoint } from "../song-document/scroll-path.js";

/** The fastest the path goes, and the most its speed changes in a quarter of a second. */
function pace(points: PathPoint[]) {
  const path = scrollPath(points);
  let fastest = 0;
  let change = 0;
  let before = path.speedAt(0);
  for (let t = 0; t < path.duration; t += 0.25) {
    const speed = path.speedAt(t);
    expect(speed).toBeGreaterThanOrEqual(-1e-6);
    fastest = Math.max(fastest, speed);
    change = Math.max(change, Math.abs(speed - before));
    before = speed;
  }
  return { fastest, change };
}

describe("scrollPath", () => {
  it("starts and ends where the lines do, never going back", () => {
    const points = [{ t: 0, y: 270 }, { t: 12, y: 270 }, { t: 16, y: 600 }, { t: 20, y: 640 }, { t: 60, y: 2400 }];
    const path = scrollPath(points);
    expect(path.duration).toBe(60);
    expect(path.yAt(0)).toBeCloseTo(270);
    expect(path.yAt(60)).toBeCloseTo(2400);
    expect(path.yAt(-5)).toBeCloseTo(270);
    expect(path.yAt(99)).toBeCloseTo(2400);
    pace(points);
  });

  it("goes evenly through even lines, at the pace they're sung", () => {
    const path = scrollPath(Array.from({ length: 41 }, (_, i) => ({ t: i * 4, y: 100 + i * 60 })));
    for (const t of [0, 10, 80, 150]) expect(path.speedAt(t)).toBeCloseTo(15);
    expect(path.yAt(80)).toBeCloseTo(1300);
  });

  it("never leaps where a page jumps from one song to the next", () => {
    // 300 px between the first song's end and the next one's start, at the same moment.
    const points = [...Array.from({ length: 11 }, (_, i) => ({ t: i * 4, y: 300 + i * 50 })), { t: 40, y: 1100 }, ...Array.from({ length: 10 }, (_, i) => ({ t: 44 + i * 4, y: 1150 + i * 50 }))];
    const { fastest, change } = pace(points);
    expect(fastest).toBeLessThan(60);
    expect(change).toBeLessThan(5);
  });

  it("finds when the page is somewhere: the earliest, where it stands still", () => {
    const path = scrollPath([{ t: 0, y: 300 }, { t: 40, y: 300 }, { t: 100, y: 1500 }]);
    expect(path.timeAt(0)).toBe(0);
    expect(path.timeAt(300)).toBe(0);
    expect(path.timeAt(9999)).toBe(100);
    for (const t of [50, 70, 95]) expect(path.timeAt(path.yAt(t))).toBeCloseTo(t);
  });

  it("holds with nothing to go through", () => {
    expect(scrollPath([]).duration).toBe(0);
    expect(scrollPath([{ t: 3, y: 40 }]).yAt(1)).toBe(40);
  });
});
