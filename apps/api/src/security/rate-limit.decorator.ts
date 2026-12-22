import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT_KEY = "rateLimit";

export type RateLimitKind = "heavy" | "none" | "quiz";

/**
 * How a route counts against the rate limits (issue #113): "heavy" - an
 * upload, a lookup at an outside service, a join by link - also counts
 * against the tighter limit; "none" - an address signed by the API (a file
 * link, an image), already allowed once - doesn't count at all; "quiz" -
 * looking up a quiz's code or joining it (issue #783) - counts against the
 * quiz limit alone, each route on its own: a room's phones share one address.
 */
export const RateLimit = (kind: RateLimitKind) => SetMetadata(RATE_LIMIT_KEY, kind);
