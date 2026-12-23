/**
 * A set in segments (issue #887): Welcome, Worship, Message… Each is a
 * heading in the running order, and what's under it is in it, down to the
 * next one. What's above the first is in none. A segment may be empty, and
 * two may have the same name.
 */
export interface SetSegment {
  id: string;
  name: string;
  /** Whose it is, if anyone's in particular: who edits that team's sets changes what's in it. */
  team?: { id: string; name: string } | null;
  /** After its last item, back to its first (issue #895). Left out by an older API: no. */
  repeats?: boolean;
  /** The viewer may change what's in it, with or without the rest of the set (its `canEdit`). */
  canEdit?: boolean;
}

interface InSegment {
  id: string;
  /** Null or left out: above the first segment. */
  segmentId?: string | null;
}

export type SetRow<T> = { kind: "segment"; id: string; segment: SetSegment } | { kind: "item"; id: string; item: T };

/** The set as it's read, top to bottom: its headings and, under each, its items. */
export function setRows<T extends InSegment>(set: { items: readonly T[]; segments?: readonly SetSegment[] }): SetRow<T>[] {
  const segments = set.segments ?? [];
  const known = new Set(segments.map((segment) => segment.id));
  const under = (segmentId: string | null) => set.items.filter((item) => (item.segmentId && known.has(item.segmentId) ? item.segmentId : null) === segmentId).map((item) => ({ kind: "item" as const, id: item.id, item }));
  return [...under(null), ...segments.flatMap((segment) => [{ kind: "segment" as const, id: segment.id, segment }, ...under(segment.id)])];
}

/** The set once its rows are in this order: each item in the segment of the heading above it. */
export function setFromRows<T extends InSegment>(rows: readonly SetRow<T>[]): { items: T[]; segments: SetSegment[] } {
  const items: T[] = [];
  const segments: SetSegment[] = [];
  for (const row of rows) {
    if (row.kind === "segment") segments.push(row.segment);
    else items.push({ ...row.item, segmentId: segments.at(-1)?.id ?? null });
  }
  return { items, segments };
}

/** Where a segment and what's in it end: the index after its last row. */
function endOf<T extends InSegment>(rows: readonly SetRow<T>[], index: number): number {
  let end = index + 1;
  while (rows[end]?.kind === "item") end++;
  return end;
}

/** The row to move `id` over to put it one place up (-1) or down (1): a segment with items passes a whole segment. Null at that end. */
export function setRowBeside<T extends InSegment>(rows: readonly SetRow<T>[], id: string, by: -1 | 1): string | null {
  const index = rows.findIndex((row) => row.id === id);
  const row = rows[index];
  if (!row) return null;
  const block = row.kind === "segment" && endOf(rows, index) > index + 1;
  const beside = rows[by === -1 ? index - 1 : block ? endOf(rows, index) : index + 1];
  // What's above the first segment stays there.
  if (block && by === -1 && !rows.slice(0, index).some((one) => one.kind === "segment")) return null;
  return beside?.id ?? null;
}

/**
 * A row moved: an item alone, or an empty segment, a line among the others
 * (what's under it goes in it); a segment with items goes with them, between
 * two others, never inside one.
 */
export function moveSetRow<T extends InSegment>(rows: readonly SetRow<T>[], id: string, overId: string): SetRow<T>[] {
  const from = rows.findIndex((row) => row.id === id);
  const over = rows.findIndex((row) => row.id === overId);
  const moved = rows[from];
  if (!moved || over === -1 || from === over) return [...rows];
  if (moved.kind === "item" || endOf(rows, from) === from + 1) {
    const rest = rows.filter((row) => row.id !== id);
    rest.splice(over, 0, moved);
    return rest;
  }
  // Blocks: what's above the first heading, then each heading with its items.
  const blocks: SetRow<T>[][] = [[]];
  for (const row of rows) {
    if (row.kind === "segment") blocks.push([row]);
    else blocks.at(-1)!.push(row);
  }
  const at = (rowId: string) => blocks.findIndex((block) => block.some((row) => row.id === rowId));
  const [start, end] = [at(id), Math.max(1, at(overId))];
  const [block] = blocks.splice(start, 1);
  blocks.splice(end, 0, block!);
  return blocks.flat();
}

/** The segments the viewer may add to: all of a set they edit, else their teams'. */
export function editableSegments(set: { canEdit: boolean; segments?: readonly SetSegment[] }): SetSegment[] {
  return (set.segments ?? []).filter((segment) => set.canEdit || segment.canEdit);
}

/** Whether the viewer may change an item: any of a set they edit, else one in their teams' segments. */
export function canEditSetItem(set: { canEdit: boolean; segments?: readonly SetSegment[] }, item: { segmentId?: string | null }): boolean {
  return set.canEdit || (!!item.segmentId && editableSegments(set).some((segment) => segment.id === item.segmentId));
}

interface SetOrder {
  items: readonly InSegment[];
  segments?: readonly { id: string }[];
}

/**
 * Whether an order can be given by someone who changes only some segments
 * (`theirs`): what's in them stays in them, and everything else stays as it is.
 */
export function reordersOnly(before: SetOrder, after: SetOrder, theirs: ReadonlySet<string>): boolean {
  const others = (set: SetOrder) => JSON.stringify([(set.segments ?? []).map((one) => one.id), set.items.filter((item) => !item.segmentId || !theirs.has(item.segmentId)).map((item) => [item.id, item.segmentId ?? null])]);
  return others(before) === others(after);
}

/**
 * The segments of items put in a new order by someone who only gave the
 * items (an older app, an AI app): as many as can keep theirs; those that
 * were moved past others go in the segment of the one before them.
 */
export function segmentsAfterReorder(items: readonly InSegment[], segments: readonly SetSegment[]): (string | null)[] {
  const rank = new Map(segments.map((segment, index) => [segment.id, index]));
  const ranks = items.map((item) => (item.segmentId ? (rank.get(item.segmentId) ?? -1) : -1));
  // The longest run of items whose segments are still in order.
  const best = ranks.map(() => 1);
  const before = ranks.map(() => -1);
  let last = -1;
  ranks.forEach((value, i) => {
    for (let j = 0; j < i; j++) {
      if (ranks[j]! <= value && best[j]! + 1 > best[i]!) {
        best[i] = best[j]! + 1;
        before[i] = j;
      }
    }
    if (last === -1 || best[i]! > best[last]!) last = i;
  });
  const kept = new Set<number>();
  for (let i = last; i !== -1; i = before[i]!) kept.add(i);
  let current = -1;
  return ranks.map((value, i) => {
    if (kept.has(i)) current = value;
    return current === -1 ? null : segments[current]!.id;
  });
}
