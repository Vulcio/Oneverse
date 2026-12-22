import type { PrismaClient } from "@oneverse/db";

/** The oldest PostgreSQL major Oneverse runs on (issue #772, ADR 0018). */
export const MIN_POSTGRES = 19;

/** server_version_num (190002) → 19. */
export function majorOf(versionNum: string | number | null | undefined): number | null {
  const value = Number(versionNum);
  return Number.isFinite(value) && value > 0 ? Math.floor(value / 10000) : null;
}

/** The database server's major version; throws when it can't be asked. */
export async function postgresMajor(client: Pick<PrismaClient, "$queryRaw">): Promise<number | null> {
  const rows = await client.$queryRaw<{ server_version_num: string }[]>`SHOW server_version_num`;
  return majorOf(rows[0]?.server_version_num);
}

/** Why this server can't be used, or null when it can. */
export function postgresTooOld(major: number | null): string | null {
  if (major === null || major >= MIN_POSTGRES) return null;
  return `Oneverse needs PostgreSQL ${MIN_POSTGRES} or newer, and this database's server is ${major}. Nothing was changed in it. Move it first: Deploy.md, "Moving to a new Postgres major".`;
}

/**
 * Stops the process on a server that's too old. One that doesn't answer isn't
 * judged here: what connects next says why. Nor is one whose address isn't in
 * the environment yet (development, where Nest reads the .env later).
 */
export async function requirePostgres(client: Pick<PrismaClient, "$queryRaw">): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const problem = postgresTooOld(await postgresMajor(client).catch(() => null));
  if (!problem) return;
  console.error(problem);
  process.exit(1);
}
