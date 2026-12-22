import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../common/types/authenticated-request.js";
import { RATE_LIMIT_KEY, type RateLimitKind } from "./rate-limit.decorator.js";
import { countRequests, tooManyRequests } from "./rate-limit.js";
import { getEffectiveSecuritySettings } from "./security-settings.js";

/**
 * The client's address: the connection's, or - behind `trusted` proxies -
 * the one the outermost trusted proxy saw in X-Forwarded-For.
 */
export function clientAddress(req: Pick<Request, "headers" | "socket">, trusted: number): string {
  const socket = req.socket?.remoteAddress ?? "unknown";
  if (trusted <= 0) return socket;
  const header = req.headers["x-forwarded-for"];
  const hops = (Array.isArray(header) ? header.join(",") : (header ?? "")).split(",").map((part) => part.trim()).filter(Boolean);
  return hops[hops.length - trusted] ?? hops[0] ?? socket;
}

/**
 * Rate limits across the whole API (issue #113), after JwtAuthGuard: per
 * signed-in user - the web app's server calls for its users with their
 * token, so they never share its address's bucket - else per address; the
 * expensive routes (@RateLimit("heavy")) against a tighter limit too, and a
 * quiz's way in (@RateLimit("quiz")) against its own, higher one.
 * Counted in Redis, a minute at a time, so the API's instances share them;
 * without Redis, nothing's limited. Over: 429 with Retry-After.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== "http") return true;
    const kind = this.reflector.getAllAndOverride<RateLimitKind | undefined>(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]);
    if (kind === "none") return true;
    const settings = await getEffectiveSecuritySettings();
    if (!settings.rateLimitEnabled) return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest & Request>();
    const who = req.user ? `user:${req.user.id}` : `address:${clientAddress(req, settings.trustedProxies)}`;
    const checks: [string, number][] =
      kind === "quiz"
        ? [[`quiz:${context.getHandler().name}`, settings.rateLimitQuizJoinsPerMinute]]
        : [["all", req.user ? settings.rateLimitPerMinute : settings.rateLimitAnonymousPerMinute]];
    if (kind === "heavy") checks.push(["heavy", settings.rateLimitHeavyPerMinute]);
    for (const [bucket, limit] of checks) {
      const retryAfter = await countRequests(bucket, who, limit);
      if (retryAfter !== null) {
        const res = context.switchToHttp().getResponse<Response>();
        res.setHeader("Retry-After", String(retryAfter));
        // Readable by the web app (another origin), which waits that long and tries again.
        res.setHeader("Access-Control-Expose-Headers", "Retry-After");
        throw new HttpException(
          { statusCode: HttpStatus.TOO_MANY_REQUESTS, error: "Too Many Requests", message: [tooManyRequests(retryAfter)] },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    return true;
  }
}
