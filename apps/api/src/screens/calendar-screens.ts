import { Logger } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import { redis } from "../jobs/redis.js";
import { withGroupsAbove } from "../team-events/groups-above.js";
import { SCREEN_CHANNEL } from "./screen-channel.js";

/**
 * Tells the screens showing a calendar (issue #291) that a team's events, or
 * an organisation's, changed: those whose templates, or whose set's
 * presentations, hold a calendar of it, or of a team it's under. They read it
 * again at once, rather than at their next look every couple of minutes. It
 * never stops the change itself.
 */
export async function announceCalendars(db: Prisma.TransactionClient, of: { teamId: string } | { organizationId: string }): Promise<void> {
  try {
    // An organisation's event is on its calendar and on those of the teams it needs.
    const teams = "teamId" in of ? [of.teamId] : (await db.team.findMany({ where: { organizationId: of.organizationId }, select: { id: true } })).map((team) => team.id);
    const organizationId = "teamId" in of ? (await db.team.findUnique({ where: { id: of.teamId }, select: { organizationId: true } }))?.organizationId : of.organizationId;
    const owners = [...("teamId" in of ? await withGroupsAbove(db, teams) : teams), ...(organizationId ? [organizationId] : [])];
    const mentions = (document: Prisma.Sql) => Prisma.sql`(${document}::text LIKE '%"calendar"%' AND ${document}::text LIKE ANY (${owners.map((id) => `%"${id}"%`)}))`;
    const screens = await db.$queryRaw<{ id: string }[]>`
      SELECT screen."id" FROM "Screen" screen
      WHERE screen."kind" = 'SCREEN' AND (
        EXISTS (SELECT 1 FROM "ScreenTheme" theme WHERE theme."id" IN (screen."themeId", screen."scriptureThemeId", screen."slidesThemeId") AND ${mentions(Prisma.sql`theme."document"`)})
        OR EXISTS (SELECT 1 FROM "SetlistItem" item JOIN "Deck" deck ON deck."id" = item."deckId" WHERE item."setlistId" = screen."setlistId" AND ${mentions(Prisma.sql`deck."document"`)})
      )`;
    for (const screen of screens) await redis().publish(SCREEN_CHANNEL, screen.id);
  } catch (err) {
    new Logger("Screens").warn(`Screens weren't told of a calendar's change: ${err instanceof Error ? err.message : String(err)}`);
  }
}
