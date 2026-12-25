import { redis } from "../jobs/redis.js";
import type { PrismaService } from "../prisma/prisma.service.js";

/** A set's public link (issue #818) was turned off: announced by the set's id to every API instance, each telling its own phones. */
export const PHONES_CHANNEL = "oneverse:phones:changed";

/** How many phones each API instance has following a set: instance -> "count:when". */
const followersKey = (setId: string) => `oneverse:phones:followers:${setId}`;
/** An instance that stopped saying so for this long has none. */
const FOLLOWERS_STALE_MS = 60_000;

/** This instance's phones on a set, said again every PRESENCE_MS while there are any. */
export async function keepFollowers(setId: string, instance: string, count: number): Promise<void> {
  if (count === 0) return void (await redis().hdel(followersKey(setId), instance));
  await redis().hset(followersKey(setId), instance, `${count}:${Date.now()}`);
  await redis().pexpire(followersKey(setId), FOLLOWERS_STALE_MS * 2);
}

export async function countFollowers(setId: string): Promise<number> {
  const counts = Object.values(await redis().hgetall(followersKey(setId))).map((one) => one.split(":").map(Number) as [number, number]);
  return counts.reduce((sum, [count, at]) => (Date.now() - at < FOLLOWERS_STALE_MS ? sum + count : sum), 0);
}

/** Turns a set's public link off, if it has one: it never works again. */
export async function endPhoneLink(prisma: PrismaService, setId: string): Promise<void> {
  const { count } = await prisma.client.setPhoneLink.deleteMany({ where: { setlistId: setId } });
  if (count > 0) await redis().publish(PHONES_CHANNEL, setId);
}
