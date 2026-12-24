import { strFromU8, strToU8 } from "fflate";

/** A PowerPoint's radar charts (its files, unzipped) made surfaces, which PptxGenJS doesn't write: a kind Slides doesn't draw, so it's left out and counted. */
export function radarsAsSurfaces(files) {
  for (const name of Object.keys(files).filter((one) => /^ppt\/charts\/chart\d+\.xml$/.test(one))) files[name] = strToU8(strFromU8(files[name]).replaceAll("c:radarChart", "c:surfaceChart"));
}
