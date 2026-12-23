/** Why an old PowerPoint (.ppt) isn't read, as a sentence for whoever imports it. */
export class PptUnreadable extends Error {}

/** The first bytes of the container old Office files are kept in (OLE2, "compound file"). */
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** Whether a file is in that container (its name says which kind of Office file it is). */
export const isOldOffice = (start: Buffer) => start.subarray(0, 8).equals(OLE_SIGNATURE);

const FREE = 0xfffffffa;
const MOST_ENTRIES = 20_000;

/**
 * The streams of an old Office file's container (issue #841), by name: a small
 * file system of its own, published by Microsoft as MS-CFB. Only the streams
 * at its top are given (a PowerPoint's own; what's embedded sits in folders).
 * Nothing the file says is trusted: each chain of sectors is followed within
 * the file, never longer than the file itself.
 */
export function openContainer(file: Buffer): Map<string, () => Buffer> {
  if (file.length < 512 || !isOldOffice(file)) throw new PptUnreadable("This isn't a PowerPoint file");
  const sectorShift = file.readUInt16LE(0x1e);
  const miniShift = file.readUInt16LE(0x20);
  if ((sectorShift !== 9 && sectorShift !== 12) || miniShift !== 6) throw new PptUnreadable("This PowerPoint is damaged");
  const size = 1 << sectorShift;
  const most = Math.ceil(file.length / size);
  // Sector 0 comes right after the header's own; the last one may be cut short.
  const sector = (index: number) => file.subarray(Math.min(file.length, (index + 1) * size), Math.min(file.length, (index + 2) * size));
  const numbers = (index: number) => {
    const data = sector(index);
    return Array.from({ length: Math.floor(data.length / 4) }, (_, at) => data.readUInt32LE(at * 4));
  };

  // Where the table of sectors is: 109 of its parts named in the header, the rest in a chain.
  const parts: number[] = [];
  for (let at = 0x4c; at < 0x200; at += 4) parts.push(file.readUInt32LE(at));
  let more = file.readUInt32LE(0x44);
  for (let step = 0; more < most && step < most; step++) {
    const list = numbers(more);
    more = list.pop() ?? FREE;
    parts.push(...list);
  }
  const next: number[] = [];
  for (const part of parts) {
    if (part >= most || next.length > most) continue;
    for (const number of numbers(part)) next.push(number);
  }

  const chain = (start: number, links: number[], limit: number) => {
    const found: number[] = [];
    for (let at = start; at < limit && found.length < limit; at = links[at] ?? FREE) found.push(at);
    return found;
  };
  const whole = (start: number) => Buffer.concat(chain(start, next, most).map(sector));

  const directory = whole(file.readUInt32LE(0x30));
  const entries: { name: string; type: number; start: number; size: number; left: number; right: number; child: number }[] = [];
  for (let at = 0; at + 128 <= directory.length && entries.length < MOST_ENTRIES; at += 128) {
    const length = Math.max(0, Math.min(64, directory.readUInt16LE(at + 64)) - 2);
    entries.push({
      name: directory.toString("utf16le", at, at + length),
      type: directory[at + 66]!,
      left: directory.readUInt32LE(at + 68),
      right: directory.readUInt32LE(at + 72),
      child: directory.readUInt32LE(at + 76),
      start: directory.readUInt32LE(at + 116),
      size: directory.readUInt32LE(at + 120),
    });
  }
  const root = entries[0];
  if (root?.type !== 5) throw new PptUnreadable("This PowerPoint is damaged");

  // Small streams are kept together in one of the root's, in sectors of 64 bytes with a table of their own.
  const smallBelow = file.readUInt32LE(0x38);
  let small: { data: Buffer; links: number[] } | null = null;
  const read = (entry: (typeof entries)[number]) => {
    if (entry.size >= smallBelow) return whole(entry.start).subarray(0, entry.size);
    small ??= { data: whole(root.start), links: chain(file.readUInt32LE(0x3c), next, most).flatMap(numbers) };
    const { data, links } = small;
    return Buffer.concat(chain(entry.start, links, Math.ceil(data.length / 64)).map((index) => data.subarray(index * 64, index * 64 + 64))).subarray(0, entry.size);
  };

  const streams = new Map<string, () => Buffer>();
  const seen = new Set<number>();
  const waiting = [root.child];
  while (waiting.length) {
    const index = waiting.pop()!;
    const entry = entries[index];
    if (!entry || seen.has(index)) continue;
    seen.add(index);
    waiting.push(entry.left, entry.right);
    if (entry.type === 2) streams.set(entry.name, () => read(entry));
  }
  return streams;
}
