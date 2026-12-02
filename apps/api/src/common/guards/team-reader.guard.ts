import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { AccessPolicyService } from "../../access/access-policy.service.js";
import type { AuthenticatedRequest } from "../types/authenticated-request.js";
import { stringParam } from "../utils/route-param.js";

/**
 * Requires the authenticated user to see the team named by the route's `:teamId`
 * param: a member, or someone who runs it from its organisation (issue #619).
 * Global admins always pass. For what only its members do (answering,
 * taking a place, leaving), TeamMemberGuard.
 */
@Injectable()
export class TeamReaderGuard implements CanActivate {
  constructor(private readonly access: AccessPolicyService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    if (request.user.isGlobalAdmin) return true;

    const teamId = stringParam(request.params.teamId);
    if (!teamId) {
      throw new ForbiddenException("Route is missing a teamId param");
    }
    if (!(await this.access.seesTeam(request.user, teamId))) {
      throw new ForbiddenException("Not a member of this team");
    }
    return true;
  }
}
