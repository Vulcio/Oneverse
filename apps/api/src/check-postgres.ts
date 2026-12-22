/**
 * Run before the migrations when the API's container starts (Dockerfile.api's
 * CMD, issue #772): a PostgreSQL server that's too old stops the start while
 * its database is still as the previous version left it.
 */
import { prismaClientFor } from "@oneverse/db";
import { requirePostgres } from "./common/postgres-version.js";

const client = prismaClientFor();
await requirePostgres(client);
await client.$disconnect();
