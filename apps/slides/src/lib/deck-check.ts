import { deckFont, deckFontFamiliesUsed, type DeckDocument, type DeckImporting, type DeckLeftOut, type DeckLeftOutPlace } from "@oneverse/core";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";

/** What an import can leave out, in the order it's listed. */
const LEFT_OUT = ["charts", "media", "pictures", "elements", "shapes", "text", "animations", "transitions", "fonts", "outside"] as const satisfies readonly (keyof DeckLeftOut)[];
/** Those whose place can be marked, or filled with a picture. */
const WITH_PLACE: ReadonlySet<string> = new Set(["charts", "media", "pictures", "elements"]);

/** One thing to check in a deck (issue #685): a font screens draw with another, or a kind of thing an import left out. */
export type DeckCheck = { key: string; slideIds: string[] } & ({ kind: "font"; font: string } | { kind: "leftOut"; what: keyof DeckLeftOut; count: number; places: { key: string; place: DeckLeftOutPlace }[] });

/** What to check in a deck: its fonts drawn with another, then what its import left out; what's in `settled` is dealt with. */
export function deckChecks(document: DeckDocument, importing: DeckImporting | null, settled: ReadonlySet<string>): DeckCheck[] {
  // A font the deck carries (a PowerPoint's embedded one) is drawn as itself.
  const carried = new Set((document.fonts ?? []).map((face) => face.family.trim().toLowerCase()));
  const fonts = deckFontFamiliesUsed(document).flatMap((use): DeckCheck[] => {
    const key = `font:${use.name.toLowerCase()}`;
    return deckFont(use.name).match === "itself" || carried.has(use.name.toLowerCase()) || settled.has(key) ? [] : [{ key, kind: "font", font: use.name, slideIds: use.slideIds }];
  });
  const leftOut = importing?.state === "done" ? importing.leftOut : undefined;
  const known = new Set(document.slides.map((slide) => slide.id));
  const kinds = LEFT_OUT.flatMap((what): DeckCheck[] => {
    const count = leftOut?.[what];
    if (!count || settled.has(what)) return [];
    const all = (importing?.leftOutAt ?? []).map((place, index) => ({ key: `${what}#${index}`, place })).filter(({ place }) => place.kind === what && known.has(place.slideId));
    const places = WITH_PLACE.has(what) ? all.filter(({ place }) => place.w && place.h) : [];
    const left = places.filter(({ key }) => !settled.has(key));
    // Each of them given a picture: nothing more to do.
    if (places.length && !left.length && places.length >= count) return [];
    const where = left.length ? left : all;
    return [{ key: what, kind: "leftOut", what, count: count - (places.length - left.length), places: left, slideIds: [...new Set(where.map(({ place }) => place.slideId))] }];
  });
  return [...fonts, ...kinds];
}

/** Decks whose settled things are remembered, the latest. */
const DECKS = 50;

/** What was dealt with, by deck: a font kept, a thing left out. On the device, so it isn't asked again there. */
const settledStore = createDeviceStore<Record<string, string[]>>("slides.checked", {
  fallback: {},
  parse: (raw) => {
    const value: unknown = raw ? JSON.parse(raw) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))) : {};
  },
  format: (value) => (Object.keys(value).length ? JSON.stringify(value) : null),
});
export const useSettledChecks = (deckId: string): string[] | undefined => settledStore.use()[deckId];

export function settleChecks(deckId: string, keys: readonly string[]) {
  const { [deckId]: had = [], ...others } = settledStore.get();
  settledStore.set(Object.fromEntries([...Object.entries(others).slice(1 - DECKS), [deckId, [...new Set([...had, ...keys])]]]));
}

/** Asked again: its fonts (looked at on purpose), or what an import left out (another import). */
export function unsettleChecks(deckId: string, of: "fonts" | "leftOut") {
  const { [deckId]: had = [], ...others } = settledStore.get();
  const kept = had.filter((key) => key.startsWith("font:") !== (of === "fonts"));
  settledStore.set(kept.length ? { ...others, [deckId]: kept } : others);
}
