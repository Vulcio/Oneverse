/** A song's artists as one line, or null when it has none. */
export function artistNames(artists: { userId: string | null; source: string | null }[]): string | null {
  return artists.map((a) => a.source ?? a.userId).filter(Boolean).join(", ") || null;
}
