import { liveSessionAt, type LiveSessionState } from "@oneverse/core";
import { redis } from "../jobs/redis.js";
import { membersKey, PRESENCE_MS, sessionKey } from "../sync/sync-connection.js";
import { SCREEN_ONLINE_TTL_S, screenStandbyKey } from "./screen-channel.js";

// A screen paired several times (issues #284, #786) shows one of its pairings: what the others know of that.

/** The pairings a connected screen keeps but doesn't show, each marked with the one it shows; or no longer. */
export async function markStandby(others: readonly (string | null)[], shownId: string, online: boolean): Promise<void> {
  const ids = others.filter((id): id is string => !!id && id !== shownId);
  if (ids.length === 0) return;
  if (!online) return void (await redis().del(ids.map(screenStandbyKey)));
  const all = redis().pipeline();
  for (const id of ids) all.set(screenStandbyKey(id), shownId, "EX", SCREEN_ONLINE_TTL_S);
  await all.exec();
}

/** The pairing a connected screen shows instead of this one; null when it shows this one, or isn't connected. */
export const shownInstead = (screenId: string): Promise<string | null> => redis().get(screenStandbyKey(screenId));

/**
 * Whether someone other than the user presents a set now: something of it is
 * on the screens, and whoever leads it, runs its screens or was let present
 * is in it. A session everyone left hours ago holds no screen.
 */
export async function presentedByOther(setlistId: string, userId: string, now = Date.now()): Promise<boolean> {
  const raw = await redis().get(sessionKey(setlistId));
  const session = raw ? liveSessionAt(JSON.parse(raw) as LiveSessionState, now) : null;
  if (!session?.presenting) return false;
  const presents = new Set([session.leader.id, session.screens?.id, ...(session.presenters ?? []).map((one) => one.id)]);
  const members = Object.values(await redis().hgetall(membersKey(setlistId))).map((one) => JSON.parse(one) as { id: string; at: number; screen?: boolean });
  return members.some((one) => !one.screen && one.id !== userId && presents.has(one.id) && now - one.at < 2 * PRESENCE_MS);
}
