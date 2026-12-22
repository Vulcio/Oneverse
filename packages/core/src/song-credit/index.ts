/**
 * Who a song is shown with, under its title: its artists or, when it has
 * none (issue #791: a translation, say), who wrote it, so songs with the
 * same title can be told apart. The song's data never mixes the two: an
 * artist's page, the filters and the exports know its artists alone.
 */

interface Credit {
  source: string | null;
  roles: readonly string[];
}

/** The roles `artistsAndWriters` reads, for a query's `where`. */
export const SHOWN_CREDIT_ROLES = ["PERFORMER", "COMPOSER", "AUTHOR", "LYRICIST"] as const;

/**
 * A song's credits as lists have them: its artists and, only when none is
 * named, `writtenBy`: its composers (or who wrote words and music), else
 * its lyricists.
 */
export function artistsAndWriters<T extends Credit>(contributors: readonly T[]): { artists: T[]; writtenBy?: string[] } {
  const named = (...roles: string[]) => contributors.filter((one) => one.roles.some((role) => roles.includes(role))).flatMap((one) => one.source?.trim() || []);
  const artists = contributors.filter((one) => one.roles.includes("PERFORMER"));
  if (named("PERFORMER").length > 0) return { artists };
  const composers = named("COMPOSER", "AUTHOR");
  const writtenBy = composers.length > 0 ? composers : named("LYRICIST");
  return { artists, ...(writtenBy.length > 0 && { writtenBy }) };
}

/** Everyone a search finds the song by (issue #795), as the API's does: its artists, composers and lyricists. */
export function searchedCredits(contributors: readonly Credit[]): string[] {
  return contributors.filter((one) => one.source && one.roles.some((role) => (SHOWN_CREDIT_ROLES as readonly string[]).includes(role))).map((one) => one.source!);
}

/** The line under a song's title: its artists, else who wrote it; null when nobody's known. */
export function songCredit(song: { artists?: readonly (string | { source: string | null })[] | null; writtenBy?: readonly string[] | null }): string | null {
  const artists = (song.artists ?? []).map((one) => (typeof one === "string" ? one : one.source)?.trim()).filter(Boolean);
  return (artists.length > 0 ? artists : (song.writtenBy ?? [])).join(", ") || null;
}
