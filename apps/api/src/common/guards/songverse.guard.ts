import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { songverseAccess } from "../../access/songverse-access.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { AuthenticatedRequest } from "../types/authenticated-request.js";

/**
 * Songverse's own writes (issue #622) - making songs, songbooks and
 * arrangements, uploading their files - for those who have Songverse: a team
 * that uses it, their own turned on, a global admin, or everyone on a server
 * without organisations. Others are refused with SONGVERSE_OFF.
 */
@Injectable()
export class SongverseGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    const access = await songverseAccess(this.prisma.client, request.user);
    if (!access.has) throw new ForbiddenException({ code: "SONGVERSE_OFF", message: "Turn on your Songverse, or join a team that uses it, to do this" });
    return true;
  }
}
