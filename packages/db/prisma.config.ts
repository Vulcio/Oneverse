import { defineConfig } from "prisma/config";

/**
 * Prisma 7's settings for its CLI (migrate, generate, seed), which no longer
 * reads the database's address from schema.prisma, nor a .env file on its
 * own (issue #617). DATABASE_URL comes from the environment, or from
 * packages/db/.env in development; `prisma generate` (builds, Docker) runs
 * without one.
 */
try {
  process.loadEnvFile(new URL(".env", import.meta.url));
} catch {
  // No .env: the environment has it (CI, Docker, production).
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx seeds/seed.ts",
  },
  datasource: { url: process.env.DATABASE_URL },
});
