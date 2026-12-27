import { tagMatcher } from "./match.js";
import { TAG_VOCABULARY } from "./vocabulary.js";

// Names the services give every song, which say nothing about its style.
const GENERIC = new Set(["music", "musique", "musica", "música", "musik"]);

const genres = () => (TAG_VOCABULARY.style ?? []).filter((tag) => !tag.retired);

/**
 * The built-in genres (issue #37) that the genres a music service gives a
 * song are, by slug, in the order given: "Christian & Gospel" is Gospel,
 * "Hip-Hop/Rap" Hip-hop, "Worship" Contemporary worship. Read as the tag
 * picker reads names (English, French, other words, ignoring case and
 * accents); a genre the list doesn't have is left out, never guessed.
 */
export function genreSlugsFor(names: readonly string[] | undefined): string[] {
  if (!names?.length) return [];
  const match = tagMatcher(genres().map((tag) => ({ id: tag.slug, slug: tag.slug, label: tag.en, translations: { fr: tag.fr }, aliases: tag.aliases ?? null, retired: false })));
  const found: string[] = [];
  for (const name of names) {
    if (GENERIC.has(name.trim().toLowerCase())) continue;
    // "Pop/Rock", "Rock; Pop": each part, when the whole isn't one.
    const slugs = [match(name)].concat(match(name) ? [] : name.split(/\s*[/;,]\s*/).map(match));
    for (const slug of slugs) if (slug && !found.includes(slug)) found.push(slug);
  }
  return found;
}

/** A built-in genre's name, by its slug. */
export function genreName(slug: string, locale: string): string {
  const tag = genres().find((one) => one.slug === slug);
  return tag ? (locale.startsWith("fr") ? tag.fr : tag.en) : slug;
}
