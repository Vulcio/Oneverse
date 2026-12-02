import type { PrismaClient } from "@oneverse/db";
import { getEffectiveOrganizationSettings } from "../organizations/organization-settings.js";
import { requestMemo } from "../common/request-memo.js";

/**
 * Why someone has Songverse (issue #622), or null when they haven't: everyone
 * on a server without organisations (Songverse on its own, unchanged), a
 * global admin, a member of a team that uses it, or someone who turned on a
 * Songverse of their own.
 */
export type SongverseReason = "everyone" | "admin" | "team" | "personal";

export interface SongverseAccess {
  has: boolean;
  /** How they have it; null without it. */
  from: SongverseReason | null;
  /** Turned on for themselves, whatever else gives it. */
  personal: boolean;
}

export function songverseAccess(db: PrismaClient, user: { id: string; isGlobalAdmin: boolean }): Promise<SongverseAccess> {
  return requestMemo(`songverse:${user.id}`, async () => {
    const [{ mode }, row, inTeam] = await Promise.all([
      getEffectiveOrganizationSettings(),
      db.user.findUnique({ where: { id: user.id }, select: { personalSongverse: true } }),
      db.teamMembership.count({ where: { userId: user.id, team: { usesSongverse: true } } }),
    ]);
    const personal = !!row?.personalSongverse;
    const from: SongverseReason | null = mode === "NONE" ? "everyone" : user.isGlobalAdmin ? "admin" : inTeam > 0 ? "team" : personal ? "personal" : null;
    return { has: from !== null, from, personal };
  });
}
