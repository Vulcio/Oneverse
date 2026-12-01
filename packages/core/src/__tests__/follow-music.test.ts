import { describe, expect, it } from "vite-plus/test";
import { CONFORMANCE } from "../conformance/suites.js";
import { barBeatPlaces, chartBars, followMusicAt, lyricSlideLines, readSongDocument, renderChart, slideAtPosition } from "../index.js";

// The song the screens' conformance cases follow (a verse of two lines, then a chorus, on beats).
const song = CONFORMANCE.flatMap((area) => Object.values(area.functions)).find((one) => one.about.startsWith("The slide showing the words sung"))!.cases[0]!.args[0];

function setUp() {
  const doc = readSongDocument(song);
  const chart = renderChart(doc);
  const bars = chartBars(chart, doc);
  return { chart, bars, places: barBeatPlaces(chart, bars) };
}

describe("followMusicAt", () => {
  it("shows the slide a couple of beats ahead, and the line sung now on it", () => {
    const { chart, bars, places } = setUp();
    expect(followMusicAt(chart, bars, places, 0, 2)).toEqual({ slide: 0, line: 0 });
    expect(followMusicAt(chart, bars, places, 13, 2)).toEqual({ slide: 0, line: 1 });
  });

  it("goes on to the next slide before its words, with no line sung on it yet", () => {
    const { chart, bars, places } = setUp();
    const slides = lyricSlideLines(chart);
    // The last beat before the chorus's slide comes into view.
    let position = 0;
    while (slideAtPosition(chart, bars, places, position + 2) === 0) position += 0.25;
    const ahead = followMusicAt(chart, bars, places, position, 2, slides);
    expect(ahead?.slide).toBe(1);
    expect(ahead?.line).toBeNull();
  });

  it("is nowhere past the end of the song", () => {
    const { chart, bars, places } = setUp();
    expect(followMusicAt(chart, bars, places, 1000, 2)).toBeNull();
  });
});
