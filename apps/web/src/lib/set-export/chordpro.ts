import { chartToChordPro, setExportFileName, type RenderedChart, type RenderedPass } from "@oneverse/core";
import { strToU8, zipSync } from "fflate";

/** A song of the set to write as ChordPro: its chart as the set plays it, and its details. */
export interface ChordProSong {
  number: number;
  title: string;
  artists: string[];
  chart: RenderedChart;
  passName: (pass: RenderedPass) => string | null;
}

/**
 * The set's songs as ChordPro 6 files in a .zip (issue #34): one file per
 * song, numbered in the set's order, each in the set's key and the order
 * its version plays it.
 */
export function setChordProZip(songs: ChordProSong[]): Blob {
  const files: Record<string, Uint8Array> = {};
  for (const song of songs) {
    let name = setExportFileName(song.number, song.title, "cho");
    // Two songs can't share a name in the archive.
    for (let n = 2; files[name]; n++) name = setExportFileName(song.number, `${song.title} ${n}`, "cho");
    files[name] = strToU8(chartToChordPro(song.chart, { title: song.title, artists: song.artists }, song.passName));
  }
  return new Blob([zipSync(files, { level: 6 })], { type: "application/zip" });
}
