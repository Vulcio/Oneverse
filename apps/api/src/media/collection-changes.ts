/** A slide of a set's photos or audio, by the stored file it shows. */
export interface FileSlide {
  id: string;
  key: string | null;
}

export interface CollectionDiff {
  /** The files added to the collection that the item hasn't got. */
  added: string[];
  /** The item's slides of those taken out of it. */
  removed: string[];
  reordered: boolean;
}

/**
 * What changed in a collection of Media (issue #910) since a set's item took
 * it: `had`, its files then; `now`, its files; `slides`, what the item shows.
 * What was changed in the set isn't a change: a photo taken out there while
 * the collection keeps it stays out, and one added there stays.
 */
export function collectionChanges(had: readonly string[], now: readonly string[], slides: readonly FileSlide[]): CollectionDiff {
  const [was, is, there] = [new Set(had), new Set(now), new Set(slides.map((slide) => slide.key))];
  const both = had.filter((key) => is.has(key) && there.has(key));
  const inOrder = now.filter((key) => was.has(key) && there.has(key));
  return {
    added: now.filter((key) => !was.has(key) && !there.has(key)),
    removed: slides.filter(({ key }) => key !== null && was.has(key) && !is.has(key)).map((slide) => slide.id),
    reordered: both.some((key, index) => key !== inOrder[index]),
  };
}

/**
 * The slides' ids once the changes are in, those added being last in
 * `slides`: in the collection's order when that changed, what's only the
 * set's after them; else as the set has them, each new one after the one
 * it follows in the collection.
 */
export function withCollectionOrder(slides: readonly FileSlide[], now: readonly string[], { added, reordered }: Pick<CollectionDiff, "added" | "reordered">): string[] {
  const place = new Map(now.map((key, index) => [key, index]));
  const at = ({ key }: FileSlide) => (key === null ? undefined : place.get(key)) ?? Infinity;
  if (reordered) return [...slides].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))).map((slide) => slide.id);
  const isNew = new Set(added);
  const order = slides.filter(({ key }) => key === null || !isNew.has(key));
  for (const slide of slides.filter(({ key }) => key !== null && isNew.has(key)).sort((a, b) => at(a) - at(b))) {
    const keys = order.map((one) => one.key);
    const before = now.slice(0, at(slide)).filter((key) => keys.includes(key)).at(-1);
    order.splice(before === undefined ? 0 : keys.lastIndexOf(before) + 1, 0, slide);
  }
  return order.map((slide) => slide.id);
}
