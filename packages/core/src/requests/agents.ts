import "../zod-config.js";
import { z } from "zod";

/** A host name, as an app's Client ID Metadata Document lives on it: "claude.ai". */
const hostName = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/, "allowedClientHosts must hold host names, like claude.ai");

/**
 * PUT /admin/agents (issue #751): AI agents connected through the MCP
 * endpoint. Left out keeps its value; null goes back to the env var
 * (AGENTS_ENABLED, AGENT_CLIENT_HOSTS, AGENT_DYNAMIC_REGISTRATION), then the default.
 */
export const SaveAgentSettingsSchema = z.strictObject({
  enabled: z.boolean().nullable().optional().describe("Agents may connect at all"),
  allowedClientHosts: z
    .array(hostName)
    .max(50)
    .nullable()
    .optional()
    .describe("Only apps whose metadata document is on these hosts may sign in; an empty list or null for any"),
  dynamicRegistration: z.boolean().nullable().optional().describe("Apps without a metadata document may register themselves (OAuth dynamic client registration)"),
});
export type SaveAgentSettingsRequest = z.input<typeof SaveAgentSettingsSchema>;
