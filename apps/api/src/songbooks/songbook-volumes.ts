import type { SongbookSection } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";

/** What `sectionsOf` reads: select it wherever a songbook's sections are shown. */
export const SECTIONS_SELECT = { sections: true, sourceCatalog: { select: { sections: true } } } satisfies Prisma.SongbookSelect;

/**
 * A songbook's sections: its own, or, when it has none, the printed volumes
 * of the catalogue it was started from, as they are now (issue #1069).
 */
export function sectionsOf(songbook: { sections: unknown; sourceCatalog: { sections: unknown } | null }): SongbookSection[] | null {
  const own = songbook.sections as SongbookSection[] | null;
  if (own?.length) return own;
  const catalog = (songbook.sourceCatalog?.sections ?? null) as SongbookSection[] | null;
  return catalog?.length ? catalog : null;
}

/** Whether two lists are the same volumes, whatever order the database gives the keys. */
export function sameSections(a: SongbookSection[] | null, b: SongbookSection[] | null): boolean {
  const key = (list: SongbookSection[] | null) => JSON.stringify((list ?? []).map(({ label, start, end, image }) => [label, start, end, image ?? null]));
  return key(a) === key(b);
}
