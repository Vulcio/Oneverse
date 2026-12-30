/**
 * The choices a fold (issue #75) makes that need no database: what its
 * owner's arrangement is called and keeps, who sees its files after, and
 * where its cue points go.
 */

/** The song folded, as these rules read it. */
export interface FoldedSong {
  title: string;
  versionName: string | null;
  notes: string | null;
  ownerScope: string;
  ownerUser: { displayName: string | null; locale: string | null } | null;
  ownerTeam: { name: string } | null;
}

/** Its own notes, to keep as its owner's arrangement's description: none when the other song has the same. */
export function foldNotes(song: { notes: string | null }, target: { notes: string | null }): string | null {
  return song.notes?.trim() === target.notes?.trim() ? null : song.notes?.trim() || null;
}

/**
 * Whether how its owner had it becomes an arrangement: there's something to
 * keep (how it was played, or its notes), it has a chart, and it's a
 * person's or a team's (arrangements aren't an organisation's, issue #620).
 */
export function keepsOwnArrangement(song: Pick<FoldedSong, "ownerScope">, sections: number, played: boolean, notes: string | null): boolean {
  return (played || !!notes) && (song.ownerScope === "USER" || song.ownerScope === "TEAM") && sections > 0;
}

/** Its owner's arrangement's name: its version name, its team's, else "Name's" (French: "Version de Name"); the title when that's empty. */
export function ownArrangementName(song: FoldedSong): string {
  const french = song.ownerUser?.locale?.startsWith("fr");
  const name = song.versionName ?? song.ownerTeam?.name ?? (french ? `Version de ${song.ownerUser?.displayName ?? ""}` : `${song.ownerUser?.displayName ?? ""}'s`);
  return name.trim() || song.title;
}

/** Who sees its files and recordings after (#73): the same people (both songs one owner's), its team, or the person who added them. */
export function keptTo(song: { ownerScope: string; ownerTeamId: string | null }, sameOwner: boolean): "same" | "team" | "adder" {
  if (sameOwner) return "same";
  return song.ownerScope === "TEAM" && song.ownerTeamId ? "team" : "adder";
}

/** A file's cue points (issue #110) at the other song's sections; null when none maps. */
export function foldCuePoints(cuePoints: unknown, sections: ReadonlyMap<string, string>): { at: number; sectionId: string }[] | null {
  const cues = Array.isArray(cuePoints) ? (cuePoints as { at: number; sectionId: string }[]) : [];
  const mapped = cues.flatMap((cue) => (sections.has(cue.sectionId) ? [{ at: cue.at, sectionId: sections.get(cue.sectionId)! }] : []));
  return mapped.length ? mapped : null;
}
