import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { AccessPolicyService } from "../../access/access-policy.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { AuthenticatedRequest, AuthenticatedUser } from "../types/authenticated-request.js";
import { stringParam } from "../utils/route-param.js";

/**
 * Lets through who may change the song version's chart, details and
 * credits (the route's `:songVersionId`): who can edit it, and someone
 * it's shared with to edit (issue #77) - see AccessPolicyService.canEditContent.
 * Deleting, publishing and sharing it stay with SongVersionOwnerGuard.
 */
@Injectable()
export class SongVersionEditorGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    const songVersionId = stringParam(request.params.songVersionId);
    if (!songVersionId) throw new ForbiddenException("Route is missing a songVersionId param");
    await assertSongEditor(this.prisma, this.access, request.user, songVersionId);
    return true;
  }
}

/** Refuses who may not change the song's chart, details and credits: the guard's check, for callers without a route (the MCP tools, issue #751). */
export async function assertSongEditor(prisma: PrismaService, access: AccessPolicyService, user: AuthenticatedUser, songVersionId: string): Promise<void> {
  const song = await prisma.client.songVersion.findUnique({
    where: { id: songVersionId },
    select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
  });
  if (!song) throw new NotFoundException("Song version not found");
  if (await access.canEditContent(user, song)) return;
  await access.assertCanEdit(user, song, "song version");
}
