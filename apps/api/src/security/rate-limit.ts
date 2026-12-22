import { redis } from "../jobs/redis.js";

const WINDOW_MS = 60_000;

/**
 * Counts `amount` requests of `who` in a bucket (issue #113), a minute at a
 * time in Redis, so the API's instances share them. Over `limit`: the
 * seconds until the next minute; otherwise null, and always null without
 * Redis (not limited, rather than refused).
 */
export async function countRequests(bucket: string, who: string, limit: number, amount = 1): Promise<number | null> {
  const window = Math.floor(Date.now() / WINDOW_MS);
  const key = `songverse:rl:${bucket}:${who}:${window}`;
  try {
    const count = await redis().incrby(key, amount);
    if (count === amount) await redis().pexpire(key, WINDOW_MS);
    if (count <= limit) return null;
  } catch {
    return null;
  }
  return Math.max(1, Math.ceil(((window + 1) * WINDOW_MS - Date.now()) / 1000));
}

export const tooManyRequests = (retryAfter: number) => `Too many requests: try again in ${retryAfter} seconds`;
