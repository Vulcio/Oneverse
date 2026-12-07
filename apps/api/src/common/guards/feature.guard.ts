import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, UseGuards } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FeatureKey } from "@oneverse/core";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.js";
import { hasFeature } from "../../features/features.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { AuthenticatedRequest } from "../types/authenticated-request.js";

const FEATURE = "oneverse:feature";

/**
 * Routes of a feature not ready for everyone (FEATURES in core): refused with
 * FEATURE_OFF to someone it isn't open to yet (Admin > Features).
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<FeatureKey | undefined>(FEATURE, [context.getHandler(), context.getClass()]);
    // A public route (a signed file address a screen opens) stays as it is.
    if (!key || this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    if (!(await hasFeature(this.prisma.client, request.user, key))) throw new ForbiddenException({ code: "FEATURE_OFF", message: "This isn't open to you yet" });
    return true;
  }
}

/** A controller or route of a feature: only for those it's open to. */
export const Feature = (key: FeatureKey) => applyDecorators(SetMetadata(FEATURE, key), UseGuards(FeatureGuard));
