import type { PrismaClient } from "@oneverse/db";
import { requestMemo } from "../common/request-memo.js";

/**
 * Whether Oneverse Plan is among someone's apps (issue #948): Plan is where
 * people organise, Oneverse is what's theirs. It's shown to those with
 * something to run in it: an admin of a team that uses it or of an
 * organisation, the organiser of an organisation's event, a global admin.
 * It only decides what's shown and where an email leads: anyone's link to
 * Plan still opens there.
 */
export function planShown(db: PrismaClient, user: { id: string; isGlobalAdmin: boolean }): Promise<boolean> {
  return requestMemo(`plan:${user.id}`, async () => {
    if (user.isGlobalAdmin) return true;
    const [teams, organizations, events] = await Promise.all([
      db.teamMembership.count({ where: { userId: user.id, role: "ADMIN", team: { usesPlan: true } } }),
      db.organizationMembership.count({ where: { userId: user.id, role: "ADMIN" } }),
      db.organizationEvent.count({ where: { hostUserId: user.id } }),
    ]);
    return teams + organizations + events > 0;
  });
}
