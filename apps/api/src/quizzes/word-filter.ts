import { createRequire } from "node:module";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

/**
 * Words people type into a quiz (issue #713), checked before they show on a
 * screen: English with `obscenity` (MIT; it sees through spacing, repeated
 * letters and look-alike characters, and leaves "Scunthorpe" alone), French
 * against `french-badwords-list` (MIT), word by word, accents and capitals
 * aside. A word that matches is kept with its answer but never shown.
 */
const english = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

const require = createRequire(import.meta.url);
const french = new Set((require("french-badwords-list") as { array: string[] }).array.map(fold));

function fold(word: string): string {
  return word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Whether words should be kept off the screens. */
export function isBadWords(text: string): boolean {
  if (english.hasMatch(text)) return true;
  const folded = fold(text);
  if (french.has(folded)) return true;
  return folded.split(/[^a-z0-9!@$]+/).some((word) => word.length > 1 && french.has(word));
}
