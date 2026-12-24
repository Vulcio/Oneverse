import { describe, expect, it } from "vite-plus/test";
import { readXml } from "./office-xml.js";
import { PptFile } from "./ppt-records.js";
import { newerParts, newerTimingXml } from "./ppt-timing.js";
import { motionOf } from "./pptx-motion.js";

/** Records written as PowerPoint 2002 writes them. */
const record = (type: number, instance: number, inside: Buffer | Buffer[]) => {
  const data = Array.isArray(inside) ? Buffer.concat(inside) : inside;
  const head = Buffer.alloc(8);
  head.writeUInt16LE((instance << 4) | (Array.isArray(inside) ? 0xf : 0), 0);
  head.writeUInt16LE(type, 2);
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data]);
};
const ints = (...values: number[]) => {
  const data = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => data.writeInt32LE(value, index * 4));
  return data;
};
const floats = (...values: number[]) => {
  const data = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => data.writeFloatLE(value, index * 4));
  return data;
};
const words = (text: string) => Buffer.concat([Buffer.from([3]), Buffer.from(`${text}\0`, "utf16le")]);
const number = (instance: number, value: number) => record(0xf142, instance, Buffer.concat([Buffer.from([1]), ints(value)]));

const wait = (delay: number) => record(0xf125, 1, [record(0xf128, 0, ints(0, 0, 0, delay))]);
const atom = (duration: number) => record(0xf127, 0, ints(0, 0, 0, 3, 0, 0, duration, 0x19));
const node = (says: [number, number][], ...inside: Buffer[]) => record(0xf144, 1, [atom(0), record(0xf13d, 0, says.map(([id, value]) => number(id, value))), ...inside]);
/** A behaviour (its record, what's in it) on a shape, some of its letters when `letters` says which. */
const does = (type: number, shape: number, duration: number, inside: Buffer[], letters?: [number, number], ...more: Buffer[]) =>
  record(0xf144, 1, [atom(duration), record(type, 0, [...inside, record(0xf12a, 0, [record(0xf13c, 0, [record(0x2afb, 0, ints(letters ? 2 : 0, 1, shape, ...(letters ?? [-1, -1])))])])]), ...more]);
const effect = (kind: number, preset: number, side: number, role: number, delay: number, ...inside: Buffer[]) => node([[9, preset], [10, side], [11, kind], [20, role]], wait(delay), ...inside);
const click = (...effects: Buffer[]) => node([], wait(-1), node([], wait(0), ...effects));
const slide = (...clicks: Buffer[]) => record(0x1388, 0, [record(0x138a, 0, [record(0xfba, 0, Buffer.from("___PPT10", "utf16le")), record(0x138b, 0, Buffer.concat([record(0x2eeb, 0, ints(0, 0)), node([[20, 9]], node([[20, 4]], ...clicks))]))])]);

const file = Object.assign(Object.create(PptFile.prototype), { count: 0 }) as PptFile;
const motion = (tags: Buffer, starts = new Map([[5, [0]], [6, [0]]])) => motionOf(readXml(`<p:sld>${newerTimingXml(file, newerParts(file, file.records(tags), "___PPT10"), starts)}</p:sld>`));

describe("animations made in PowerPoint 2002 and 2003 (issue #847)", () => {
  const appears = (shape: number, letters?: [number, number]) => does(0xf131, shape, 1, [], letters);
  const filtered = (shape: number, filter: string, out: 0 | 1, letters?: [number, number]) => does(0xf12d, shape, 500, [record(0xf136, 0, ints(3, out)), record(0xf142, 1, words(filter))], letters);

  it("come in as a .pptx's do: what starts them, how long they take, the side they come from", () => {
    const { effects, skipped } = motion(slide(click(effect(1, 22, 8, 1, 0, appears(5), filtered(5, "wipe(left)", 0)), effect(1, 10, 0, 2, 250, appears(6), filtered(6, "fade", 0))), click(effect(2, 10, 0, 1, 0, filtered(5, "fade", 1)))));
    expect(skipped).toBe(0);
    expect(effects).toEqual([
      { target: { spid: "5" }, kind: "entrance", effect: "wipe", start: "click", delay: 0, duration: 0.5 },
      { target: { spid: "6" }, kind: "entrance", effect: "fade", start: "with", delay: 0.25, duration: 0.5 },
      { target: { spid: "5" }, kind: "exit", effect: "fade", start: "click", delay: 0, duration: 0.5 },
    ]);
  });

  it("finds the paragraphs its letters are in", () => {
    const starts = new Map([[5, [0, 6, 13]]]);
    const { effects } = motion(slide(click(effect(1, 1, 0, 1, 0, appears(5, [6, 13]))), click(effect(1, 1, 0, 1, 0, appears(5, [13, 20])))), starts);
    expect(effects.map((one) => one.target.paragraphs)).toEqual([[1, 1], [2, 2]]);
  });

  it("leaves out what moves a shape that isn't drawn: an empty placeholder", () => {
    expect(motion(slide(click(effect(1, 1, 0, 1, 0, appears(7)))))).toMatchObject({ effects: [], skipped: 0 });
  });

  it("reads a path, a turn there and back, and how much bigger", () => {
    const back = record(0xf129, 0, Buffer.concat([ints(5), floats(1)]));
    const { effects } = motion(
      slide(
        click(effect(4, 35, 0, 1, 0, does(0xf12e, 5, 2000, [record(0xf142, 1, words("M 0 0 L 0.25 -0.1 "))]))),
        click(effect(3, 8, 0, 1, 0, does(0xf12f, 5, 1000, [record(0xf138, 0, Buffer.concat([ints(1), floats(180, 0, 0)]))], undefined, back))),
        click(effect(3, 6, 0, 1, 0, does(0xf130, 5, 1000, [record(0xf139, 0, Buffer.concat([ints(1), floats(60, 60, 0, 0, 100, 100)]))]))),
      ),
    );
    expect(effects.map(({ kind, effect: name, duration, amount, to }) => ({ kind, name, duration, amount, to }))).toEqual([
      { kind: "path", name: "line", duration: 2, amount: undefined, to: [0.25, -0.1] },
      { kind: "emphasis", name: "spin", duration: 2, amount: 180, to: undefined },
      { kind: "emphasis", name: "grow", duration: 1, amount: 0.6, to: undefined },
    ]);
  });

  it("is nothing for a slide where nothing moves, and never fails on a damaged one", () => {
    expect(newerTimingXml(file, newerParts(file, file.records(slide()), "___PPT10"), new Map())).toBe("");
    const whole = slide(click(effect(1, 22, 8, 1, 0, appears(5, [0, 3]), filtered(5, "wipe(left)", 0))));
    for (let size = 8; size < whole.length; size += 3) expect(() => motion(whole.subarray(0, size))).not.toThrow();
  });
});
