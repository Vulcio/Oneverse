import type { PptRecord } from "./ppt-records.js";

const TRANSITIONS: Record<number, string> = { 1: "random", 2: "blinds", 3: "checker", 4: "cover", 5: "dissolve", 6: "fade", 7: "pull", 8: "randomBar", 9: "strips", 10: "wipe", 11: "zoom", 13: "split", 17: "diamond", 18: "plus", 19: "wedge", 20: "push", 21: "comb", 22: "newsflash", 23: "fade", 26: "wheel", 27: "circle" };
const SIDES = ["l", "u", "r", "d", "lu", "ru", "ld", "rd"];

/** How a slide comes in and moves on, and whether the show leaves it out (`SlideShowSlideInfoAtom`). */
export function transitionXml(atom: PptRecord | null): { xml: string; hidden: boolean } {
  if (!atom || atom.data.length < 13) return { xml: "", hidden: false };
  const { data } = atom;
  const flags = data.readUInt16LE(10);
  const name = TRANSITIONS[data[9]!];
  const effect = name ? `<p:${name}${["cover", "pull", "wipe", "push"].includes(name) ? ` dir="${SIDES[data[8]!] ?? "l"}"` : ""}/>` : "";
  const timed = flags & 0x400 ? ` advTm="${Math.max(0, Math.min(3600000, data.readInt32LE(0)))}"` : "";
  return { xml: effect || timed ? `<p:transition spd="${["slow", "med", "fast"][data[12]!] ?? "fast"}"${timed}>${effect}</p:transition>` : "", hidden: (flags & 0x4) !== 0 };
}

/** A shape coming in, as PowerPoint 97 to 2003 keeps it with the shape (`AnimationInfoAtom`). */
export interface PptEntrance {
  shape: number;
  order: number;
  /** By itself after the one before, so many milliseconds later; else on a click. */
  after: number | null;
  effect: number;
  direction: number;
  /** The levels of its paragraphs that come in one at a time (1 is the first only); 0 when it comes in whole. */
  paragraphs: number;
  /** Its paragraphs' levels. */
  levels: number[];
}

export function entranceOf(shape: number, atom: PptRecord | null, levels: number[]): PptEntrance | null {
  if (!atom || atom.data.length < 24) return null;
  const { data } = atom;
  const build = data[20]!;
  if (build === 0) return null;
  const flags = data.readUInt32LE(4);
  return { shape, order: data.readInt16LE(16), after: flags & 0x4 ? Math.max(0, Math.min(60000, data.readInt32LE(12))) : null, effect: data[21]!, direction: data[22]!, paragraphs: build >= 2 && build <= 6 ? build - 1 : 0, levels };
}

/** An entrance as the number and side a .pptx gives it: ours for those we have, a fade for the rest. */
function preset({ effect, direction }: PptEntrance): { id: number; side: number; length: number } {
  // Left, up, right, down, then the corners.
  const side = [8, 1, 2, 4, 9, 3, 12, 6];
  switch (effect) {
    case 0:
      return { id: 1, side: 0, length: 0 };
    case 10:
      // The way it moves here; the side it comes from there.
      return { id: 22, side: [2, 4, 8, 1][direction] ?? 8, length: 500 };
    case 11:
      return { id: 23, side: 0, length: 500 };
    case 12:
      return { id: direction >= 16 && direction < 28 ? 23 : 2, side: side[direction < 8 ? direction : direction & 3]!, length: 500 };
    default:
      return { id: 10, side: 0, length: 500 };
  }
}

/** A slide's entrances as a .pptx's timing: each a step of its main sequence. */
export function timingXml(entrances: PptEntrance[]): string {
  if (!entrances.length) return "";
  const steps = [...entrances]
    .sort((a, b) => a.order - b.order)
    .flatMap((entrance) => {
      const { id, side, length } = preset(entrance);
      const parts: ([number, number] | null)[] = [];
      if (entrance.paragraphs && entrance.levels.length > 1)
        entrance.levels.forEach((level, index) => {
          const last = parts.at(-1);
          if (level < entrance.paragraphs || !last) parts.push([index, index]);
          else last[1] = index;
        });
      else parts.push(null);
      return parts.map((part) => {
        const target = `<p:tgtEl><p:spTgt spid="${entrance.shape}">${part ? `<p:txEl><p:pRg st="${part[0]}" end="${part[1]}"/></p:txEl>` : ""}</p:spTgt></p:tgtEl>`;
        const moves = `<p:set><p:cBhvr><p:cTn dur="1"/>${target}</p:cBhvr></p:set>${length ? `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn dur="${length}"/>${target}</p:cBhvr></p:animEffect>` : ""}`;
        return `<p:par><p:cTn><p:childTnLst><p:par><p:cTn presetID="${id}" presetClass="entr" presetSubtype="${side}" nodeType="${entrance.after === null ? "clickEffect" : "afterEffect"}"><p:stCondLst><p:cond delay="${entrance.after ?? 0}"/></p:stCondLst><p:childTnLst>${moves}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
      });
    });
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst>${steps.join("")}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}
