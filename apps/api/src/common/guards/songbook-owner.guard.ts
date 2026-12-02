import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { AccessPolicyService } from "../../access/access-policy.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { AuthenticatedRequest } from "../types/authenticated-request.js";
import { stringParam } from "../utils/route-param.js";

/**
 * Lets through only who may change the songbook named by the route's
 * `:songbookId` param - its entries and details: its owner (see
 * AccessPolicyService.canEdit), or someone it's shared with to edit
 * (canEditSongbook, issue #211). Deleting and sharing it check canEdit.
 */
@Injectable()
export class SongbookOwnerGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    const songbookId = stringParam(request.params.songbookId);
    if (!songbookId) throw new ForbiddenException("Route is missing a songbookId param");

    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (await this.access.canEditSongbook(request.user, songbook)) return true;
    await this.access.assertCanEdit(request.user, songbook, "songbook");
    return true;
  }
}
