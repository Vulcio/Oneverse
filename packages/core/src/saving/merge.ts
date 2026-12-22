/**
 * Two people's changes to one document put together (issue #776): what each
 * changed since the version they both started from (`base`), part by part (a
 * deck's slides, a quiz's questions). A part only one of them changed is
 * taken as they made it; a part both changed is a clash, for the person
 * saving to settle: both kept, theirs in its place and a copy of mine after
 * it, or one of the two. A part one of them deleted and the other changed is
 * kept.
 */

/** What's kept of a part both changed. */
export type ClashChoice = "both" | "mine" | "theirs";

/** The versions put together. */
export interface MergeSides<D> {
  /** The one both started from. */
  base: D;
  mine: D;
  /** The one saved meanwhile. */
  theirs: D;
  /** What I last sent without hearing whether it was saved: what of it is in `theirs` is mine, not someone else's change. */
  sent?: D | null;
}

export interface Merged<D> {
  document: D;
  /** The parts both changed, by their id, in the merged order. */
  clashes: string[];
  /** Whether both changed something of the whole document (a deck's size, a quiz's settings): theirs, unless mine was chosen. */
  whole: boolean;
}

/** Alike whatever order their fields come in; one left out is one that's undefined. */
export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of Object.keys(left)) if (!sameContent(left[key], right[key])) return false;
  for (const key of Object.keys(right)) if (right[key] !== undefined && left[key] === undefined) return false;
  return true;
}

/** One value of the whole document: whoever changed it; both, theirs unless mine was chosen. */
export function mergeValue<T>({ base, mine, theirs, sent }: MergeSides<T>, choice: ClashChoice | undefined, clashed?: () => void): T {
  if (sameContent(mine, theirs) || sameContent(mine, base)) return theirs;
  if (sameContent(theirs, base) || (sent != null && sameContent(theirs, sent))) return mine;
  clashed?.();
  return choice === "mine" ? mine : theirs;
}

/** The parts in a list, matched by their id. `copy` makes mine a part of its own when both are kept. */
export function mergeParts<T extends { id: string }>(sides: { base: readonly T[]; mine: readonly T[]; theirs: readonly T[]; sent?: readonly T[] | null }, choice: ClashChoice | undefined, copy: (part: T) => T): { parts: T[]; clashes: string[] } {
  const { mine, theirs } = sides;
  const base = startedFrom(sides);
  const [was, my, their] = [base, mine, theirs].map((list) => new Map(list.map((one) => [one.id, one]))) as [Map<string, T>, Map<string, T>, Map<string, T>];
  const clashing = new Set<string>();
  const kept = new Map<string, T[]>();
  for (const id of new Set([...my.keys(), ...their.keys()])) {
    const [before, a, b] = [was.get(id), my.get(id), their.get(id)];
    if (a && b) {
      if (sameContent(a, b) || (before && sameContent(a, before))) kept.set(id, [b]);
      else if (before && sameContent(b, before)) kept.set(id, [a]);
      else {
        clashing.add(id);
        kept.set(id, choice === "mine" ? [a] : choice === "both" ? [b, copy(a)] : [b]);
      }
      continue;
    }
    // In one of them only: added there, or deleted in the other, which stands unless it was changed here.
    const one = (a ?? b)!;
    if (!before || !sameContent(one, before)) kept.set(id, [one]);
  }
  // In my order if I moved some, theirs otherwise; what only the other has goes after what it came after there.
  const moved = !sameOrder(base, mine);
  const [lead, other] = moved ? [mine, theirs] : [theirs, mine];
  const order = lead.map((one) => one.id).filter((id) => kept.has(id));
  const placed = new Set(order);
  let after = -1;
  for (const { id } of other) {
    if (!kept.has(id)) continue;
    if (placed.has(id)) {
      after = order.indexOf(id);
      continue;
    }
    after += 1;
    order.splice(after, 0, id);
    placed.add(id);
  }
  return { parts: order.flatMap((id) => kept.get(id)!), clashes: order.filter((id) => clashing.has(id)) };
}

/** What both started from: the base, but with what I sent where theirs has just that (it was saved, though I never heard). */
function startedFrom<T extends { id: string }>({ base, theirs, sent }: { base: readonly T[]; theirs: readonly T[]; sent?: readonly T[] | null }): readonly T[] {
  if (!sent) return base;
  const mine = new Map(sent.map((one) => [one.id, one]));
  const saved = new Map(theirs.flatMap((one) => (mine.has(one.id) && sameContent(one, mine.get(one.id)) ? [[one.id, one] as const] : [])));
  const known = new Set(base.map((one) => one.id));
  // In the order I sent them, when that's how they're saved.
  const list = sameOrder(theirs, sent) ? sent : base;
  const all = [...list, ...base.filter((one) => !list.includes(one)), ...saved.values()];
  const from = new Map(base.map((one) => [one.id, one]));
  return [...new Set(all.map((one) => one.id))].flatMap((id) => (saved.has(id) ? [saved.get(id)!] : known.has(id) ? [from.get(id)!] : []));
}

/** Whether the parts both have come in the same order. */
function sameOrder(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  const inB = new Set(b.map((one) => one.id));
  const inA = new Set(a.map((one) => one.id));
  const left = a.filter((one) => inB.has(one.id));
  const right = b.filter((one) => inA.has(one.id));
  return left.every((one, index) => one.id === right[index]!.id);
}
