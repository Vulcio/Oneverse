import { describe, expect, it } from "vite-plus/test";
import { artistsAndWriters, songCredit } from "../song-credit/index.js";

const credit = (source: string | null, ...roles: string[]) => ({ source, roles });
const line = (...credits: ReturnType<typeof credit>[]) => songCredit(artistsAndWriters(credits));

describe("who a song is shown with (issue #791)", () => {
  it("its artists alone, when it has some", () => {
    const shown = artistsAndWriters([credit("Band", "PERFORMER"), credit("Ann", "COMPOSER")]);
    expect(shown.writtenBy).toBeUndefined();
    expect(songCredit(shown)).toBe("Band");
  });

  it("with none, its composers, else its lyricists, else nobody", () => {
    expect(line(credit("Ann", "COMPOSER"), credit("Bob", "LYRICIST"), credit("Cat", "TRANSLATOR"))).toBe("Ann");
    expect(line(credit("Ann", "AUTHOR"), credit("Bob", "COMPOSER"))).toBe("Ann, Bob");
    expect(line(credit("Bob", "LYRICIST"))).toBe("Bob");
    expect(line(credit("Cat", "TRANSLATOR"))).toBeNull();
    expect(line(credit(null, "PERFORMER"), credit("Ann", "COMPOSER"))).toBe("Ann");
  });

  it("reads names as sets have them, and copies kept without any", () => {
    expect(songCredit({ artists: ["A", "B"] })).toBe("A, B");
    expect(songCredit({ artists: [], writtenBy: ["Ann"] })).toBe("Ann");
    expect(songCredit({})).toBeNull();
  });
});
