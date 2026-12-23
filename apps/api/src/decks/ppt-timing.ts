import { RT, type PptFile, type PptRecord } from "./ppt-records.js";
import { escapeXml } from "./ppt-xml.js";

/**
 * The animations PowerPoint 2002 and 2003 made (issue #847): a tree of time
 * nodes among a slide's newer parts, the same tree a .pptx writes as its
 * `p:timing`. Written as one, for `motionOf` to read as any .pptx's: only
 * what it looks at is kept.
 */

const TIME = {
  node: 0xf144,
  nodeAtom: 0xf127,
  properties: 0xf13d,
  value: 0xf142,
  condition: 0xf125,
  conditionAtom: 0xf128,
  modifier: 0xf129,
  behaviour: 0xf12a,
  names: 0xf13e,
  target: 0xf13c,
  targetShape: 0x2afb,
  animate: 0xf12b,
  color: 0xf12c,
  effect: 0xf12d,
  motion: 0xf12e,
  rotation: 0xf12f,
  scale: 0xf130,
  set: 0xf131,
  effectAtom: 0xf136,
  rotationAtom: 0xf138,
  scaleAtom: 0xf139,
} as const;

/** What a node says of itself, by number. */
const SAYS = { preset: 9, side: 10, kind: 11, role: 20 } as const;
const KINDS = ["", "entr", "exit", "emph", "path", "verb", "mediacall"];
const ROLES = ["", "clickEffect", "withEffect", "afterEffect", "mainSeq", "interactiveSeq", "clickPar", "withGroup", "afterGroup", "tmRoot"];
const BEHAVIOURS: Record<number, string> = { [TIME.animate]: "anim", [TIME.color]: "animClr", [TIME.effect]: "animEffect", [TIME.motion]: "animMotion", [TIME.rotation]: "animRot", [TIME.scale]: "animScale", [TIME.set]: "set" };
const DEEPEST = 40;

/**
 * A slide's time nodes as `p:timing`; empty when nothing moves there.
 * `starts` has the shapes drawn on the slide, each with where its words'
 * paragraphs begin, in letters; what moves another (an empty placeholder,
 * never shown) is left out.
 */
export function newerTimingXml(file: Pick<PptFile, "children" | "child">, parts: PptRecord[], starts: Map<number, number[]>): string {
  const root = parts.find((one) => one.type === TIME.node);
  if (!root) return "";
  let effects = 0;

  const values = (list: PptRecord | null) => new Map(file.children(list).filter((one) => one.type === TIME.value).map((one) => [one.instance, one.data] as const));
  const whole = (data: Buffer | undefined) => (data && data.length >= 5 && data[0] === 1 ? data.readInt32LE(1) : undefined);
  const words = (data: Buffer | undefined) => (data?.[0] === 3 ? data.subarray(1).toString("utf16le").split("\0")[0]!.trim() : "");
  const decimal = (record: PptRecord | null, at: number) => {
    const value = record && record.data.length >= at + 4 ? record.data.readFloatLE(at) : 0;
    return Number.isFinite(value) ? value : 0;
  };

  const target = (behaviour: PptRecord | null): string => {
    const shape = file.child(file.child(behaviour, TIME.target), TIME.targetShape)?.data;
    if (!shape || shape.length < 20) return "";
    const kind = shape.readUInt32LE(0);
    const id = shape.readUInt32LE(8);
    if (!starts.has(id)) return "";
    let part = "";
    // Only its fill and line, or only some of its words.
    if (kind === 6) part = "<p:bg/>";
    else if (kind === 2) {
      const at = starts.get(id)!;
      const paragraph = (letter: number) => Math.max(0, at.filter((start) => start <= letter).length - 1);
      const [from, to] = [shape.readInt32LE(12), shape.readInt32LE(16)];
      part = `<p:txEl><p:pRg st="${paragraph(from)}" end="${paragraph(Math.max(from, to - 1))}"/></p:txEl>`;
    }
    return `<p:tgtEl><p:spTgt spid="${id}">${part}</p:spTgt></p:tgtEl>`;
  };

  /** What a node's timing says: how long, whether it runs back, how long it waits. */
  const timing = (node: PptRecord): { attributes: string; waits: string } => {
    const atom = file.child(node, TIME.nodeAtom)?.data;
    const length = atom && atom.length >= 32 && atom.readUInt32LE(28) & 0x10 ? atom.readInt32LE(24) : 0;
    const back = file.children(node).some((one) => one.type === TIME.modifier && one.data.length >= 8 && one.data.readUInt32LE(0) === 5 && one.data.readFloatLE(4) !== 0);
    const wait = file
      .children(node)
      .filter((one) => one.type === TIME.condition && one.instance === 1)
      .map((one) => file.child(one, TIME.conditionAtom)?.data)
      .find((data) => data && data.length >= 16 && data.readUInt32LE(4) === 0);
    const delay = wait?.readInt32LE(12);
    return {
      attributes: `${length > 0 ? ` dur="${length}"` : length < 0 ? ' dur="indefinite"' : ""}${back ? ' autoRev="1"' : ""}`,
      waits: delay === undefined ? "" : `<p:stCondLst><p:cond delay="${delay < 0 ? "indefinite" : delay}"/></p:stCondLst>`,
    };
  };

  /** What a behaviour does to its shape, with its own node's timing. */
  const moves = (behaviour: PptRecord, node: PptRecord): string => {
    const name = BEHAVIOURS[behaviour.type]!;
    const common = file.child(behaviour, TIME.behaviour);
    const on = target(common);
    if (!on) return "";
    const said = values(behaviour);
    const names = file.children(file.child(common, TIME.names)).map((one) => words(one.data)).filter(Boolean);
    const { attributes, waits } = timing(node);
    let own = "";
    let inside = "";
    if (behaviour.type === TIME.effect) own = ` transition="${file.child(behaviour, TIME.effectAtom)?.data[4] === 1 ? "out" : "in"}" filter="${escapeXml(words(said.get(1)))}"`;
    if (behaviour.type === TIME.motion) own = ` path="${escapeXml(words(said.get(1)))}"`;
    if (behaviour.type === TIME.rotation) own = ` by="${Math.round(decimal(file.child(behaviour, TIME.rotationAtom), 4) * 60000)}"`;
    if (behaviour.type === TIME.scale) {
      const atom = file.child(behaviour, TIME.scaleAtom);
      // By how much, where it says so; else up to how much.
      const at = atom && atom.data.length >= 4 && atom.data.readUInt32LE(0) & 1 ? 4 : 20;
      inside = `<p:by x="${Math.round(decimal(atom, at) * 1000)}" y="${Math.round(decimal(atom, at + 4) * 1000)}"/>`;
    }
    const attrs = names.length ? `<p:attrNameLst>${names.map((one) => `<p:attrName>${escapeXml(one)}</p:attrName>`).join("")}</p:attrNameLst>` : "";
    return `<p:${name}${own}><p:cBhvr><p:cTn${attributes}>${waits}</p:cTn>${on}${attrs}</p:cBhvr>${inside}</p:${name}>`;
  };

  const write = (node: PptRecord, depth: number): string => {
    if (depth > DEEPEST) return "";
    const parts = file.children(node);
    const behaviour = parts.find((one) => BEHAVIOURS[one.type]);
    if (behaviour) return moves(behaviour, node);
    const said = values(file.child(node, TIME.properties));
    const kind = KINDS[whole(said.get(SAYS.kind)) ?? 0];
    const role = ROLES[whole(said.get(SAYS.role)) ?? 0];
    const { attributes, waits } = timing(node);
    const effect = kind ? ` presetID="${whole(said.get(SAYS.preset)) ?? 0}" presetClass="${kind}" presetSubtype="${whole(said.get(SAYS.side)) ?? 0}"` : "";
    const inside = parts.filter((one) => one.type === TIME.node).map((one) => write(one, depth + 1)).join("");
    if (kind && !inside) return "";
    // Playing a sound or a video isn't a shape moving.
    if (["entr", "exit", "emph", "path"].includes(kind ?? "")) effects += 1;
    const tag = role === "mainSeq" || role === "interactiveSeq" ? "seq" : "par";
    return `<p:${tag}><p:cTn${effect}${attributes}${role ? ` nodeType="${role}"` : ""}>${waits}${inside ? `<p:childTnLst>${inside}</p:childTnLst>` : ""}</p:cTn></p:${tag}>`;
  };

  const xml = write(root, 0);
  return effects ? `<p:timing><p:tnLst>${xml}</p:tnLst></p:timing>` : "";
}

/** What a later PowerPoint added to a page, kept apart so an older one passes over it: PowerPoint 2000's are tagged "___PPT9", 2002's "___PPT10". */
export function newerParts(file: PptFile, records: PptRecord[], tag: "___PPT9" | "___PPT10"): PptRecord[] {
  return records
    .filter((one) => one.type === RT.tags)
    .flatMap((tags) => file.children(tags))
    .filter((one) => one.type === RT.binaryTag)
    .flatMap((one) => {
      const name = file.child(one, RT.string);
      const data = file.child(one, RT.binaryTagData);
      return data && name && name.data.toString("utf16le").split("\0")[0] === tag ? file.records(data.data) : [];
    });
}
