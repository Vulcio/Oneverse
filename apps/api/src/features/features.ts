import { FEATURE_AUDIENCES, FEATURE_KEYS, FEATURES, type FeatureAudience, type FeatureKey, type FeatureSettingsSummary, type SaveFeatureSettingsRequest } from "@oneverse/core";
import type { PrismaClient } from "@oneverse/db";

const ENV = "FEATURES_FOR_EVERYONE";

/**
 * Features not ready for everyone (FEATURES in core): Admin > Features' row
 * first, then FEATURES_FOR_EVERYONE (a comma-separated list of features open
 * to everyone), then the feature's own default (admins). Resolved fresh on
 * each use (CLAUDE.md): an admin's save holds on every API instance at once.
 */
function resolve(key: FeatureKey, stored: string | undefined): { audience: FeatureAudience; source: "database" | "env" | "default" } {
  if (stored && (FEATURE_AUDIENCES as readonly string[]).includes(stored)) return { audience: stored as FeatureAudience, source: "database" };
  const listed = (process.env[ENV] ?? "")
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
  if (listed.includes(key) || listed.includes("all")) return { audience: "everyone", source: "env" };
  return { audience: FEATURES[key].audience, source: "default" };
}

async function stored(db: PrismaClient): Promise<Map<string, string>> {
  const rows = await db.featureSetting.findMany({ select: { key: true, audience: true } });
  return new Map(rows.map((row) => [row.key, row.audience]));
}

/** The features someone has: all of them for a global admin, else those open to everyone. */
export async function openFeatures(db: PrismaClient, user: { isGlobalAdmin: boolean }): Promise<FeatureKey[]> {
  if (user.isGlobalAdmin) return [...FEATURE_KEYS];
  const rows = await stored(db);
  return FEATURE_KEYS.filter((key) => resolve(key, rows.get(key)).audience === "everyone");
}

export async function hasFeature(db: PrismaClient, user: { isGlobalAdmin: boolean }, key: FeatureKey): Promise<boolean> {
  return (await openFeatures(db, user)).includes(key);
}

/** For Admin > Features: each feature's audience, and where it comes from. */
export async function getFeatureSettingsSummary(db: PrismaClient): Promise<FeatureSettingsSummary> {
  const rows = await stored(db);
  return { features: FEATURE_KEYS.map((key) => ({ key, ...resolve(key, rows.get(key)) })), env: ENV };
}

/** Left out keeps its audience; null clears it (back to FEATURES_FOR_EVERYONE, then admins). */
export async function saveFeatureSettings(db: PrismaClient, input: SaveFeatureSettingsRequest): Promise<void> {
  for (const key of FEATURE_KEYS) {
    const audience = input[key];
    if (audience === undefined) continue;
    if (audience === null) await db.featureSetting.deleteMany({ where: { key } });
    else await db.featureSetting.upsert({ where: { key }, create: { key, audience }, update: { audience } });
  }
}

/** Every feature back to the environment variable. */
export async function clearFeatureSettings(db: PrismaClient): Promise<void> {
  await db.featureSetting.deleteMany({});
}
