import { Injectable } from "@nestjs/common";
import type { SonicFeature } from "@oneverse/core";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { capabilitiesOf, ownCapabilities, type Capabilities } from "../roles/capabilities.js";
import { serverForTeam, type SeparationServer, type SonicServerOwner } from "./sonic-servers.js";

/** Why someone can't use one of Songverse Sonic's features for a song, if they can't. */
export type SonicRefusal = "not-configured" | "not-granted";

/** The right each feature needs (issue #1091): none gives another. A new feature gets its own here. */
const RIGHTS = { stems: "canSeparateStems", sheets: "canConvertSheets" } as const satisfies Record<SonicFeature, keyof Capabilities>;

/**
 * Who may use a Songverse Sonic server, feature by feature (issue #1091). On
 * the instance's: global admins, and someone with a role that allows that
 * feature - theirs or their team's (issue #160). On a team's or an
 * organisation's own (issue #300): the song's team's members with one of its
 * owner's own roles that allows it, and its owner's admins. What they may do
 * with the song itself is the caller's to check.
 */
@Injectable()
export class SonicAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
  ) {}

  /** The server a team's songs (null: those of no team) use for `feature`, and whether `viewer` may. */
  async check(viewer: Viewer, teamId: string | null, feature: SonicFeature): Promise<{ server: SeparationServer | null; refusal: SonicRefusal | null; teamMember: boolean }> {
    const server = await serverForTeam(teamId, feature);
    if (!server) return { server, refusal: "not-configured", teamMember: false };
    if (viewer.isGlobalAdmin) return { server, refusal: null, teamMember: false };
    const teamMember = teamId ? Boolean(await this.access.teamRole(viewer.id, teamId)) : false;
    const right = RIGHTS[feature];
    const granted = server.owner
      ? teamMember && ((await this.ownRoles(viewer.id, server.owner))[right] || (await this.ownerAdmin(viewer.id, server.owner)))
      : (await capabilitiesOf(this.prisma.client, viewer.id))[right];
    return { server, refusal: granted ? null : "not-granted", teamMember };
  }

  /** A team's or an organisation's own roles, for its own server: only those count there, as the server's do on the instance's. */
  ownRoles(userId: string, owner: SonicServerOwner): Promise<Capabilities> {
    return ownCapabilities(this.prisma.client, userId, owner.kind === "team" ? { teamId: owner.id } : { organizationId: owner.id });
  }

  /** Whether they're an admin of a server's owner: they run it, and give its roles. */
  private async ownerAdmin(userId: string, owner: SonicServerOwner): Promise<boolean> {
    if (owner.kind === "team") return (await this.access.teamRole(userId, owner.id)) === "ADMIN";
    const membership = await this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId: owner.id, userId } }, select: { role: true } });
    return membership?.role === "ADMIN";
  }
}
