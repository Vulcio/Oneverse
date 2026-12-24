import { describe, expect, it } from "vite-plus/test";
import { collectionChanges, withCollectionOrder } from "./collection-changes.js";

const slides = (keys: string) => [...keys].map((key) => ({ id: `s-${key}`, key }));
const shown = (ids: string[]) => ids.map((id) => id.slice(2)).join("");
/** What the item shows once it took what changed. */
const taken = (had: string, now: string, there: string) => {
  const diff = collectionChanges([...had], [...now], slides(there));
  const left = slides(there).filter((slide) => !diff.removed.includes(slide.id));
  return shown(withCollectionOrder([...left, ...slides(diff.added.join(""))], [...now], diff));
};

describe("a set's item and the collection it was made from", () => {
  it("says nothing when the collection is as it was, whatever the set did", () => {
    expect(collectionChanges([..."abc"], [..."abc"], slides("cxa"))).toEqual({ added: [], removed: [], reordered: false });
  });
  it("puts what's new where it is in the collection, and takes out what left it", () => {
    expect(taken("abc", "axcy", "abc")).toBe("axcy");
    expect(taken("abc", "nabc", "abc")).toBe("nabc");
  });
  it("keeps the set's own order, additions and removals", () => {
    expect(taken("abc", "abcd", "cbz")).toBe("cdbz");
  });
  it("follows a new order, what's only the set's last", () => {
    expect(collectionChanges([..."abc"], [..."cab"], slides("abc")).reordered).toBe(true);
    expect(taken("abc", "cadb", "azbc")).toBe("cadbz");
  });
  it("doesn't add again what the set has already", () => {
    expect(collectionChanges([..."ab"], [..."abz"], slides("abz")).added).toEqual([]);
  });
});
