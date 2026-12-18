-- AI agents connected through the MCP endpoint (issue #751): Admin > Agents.
CREATE TABLE "AgentSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "enabled" BOOLEAN,
    "allowedClientHosts" JSONB,
    "dynamicRegistration" BOOLEAN,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentSettings_pkey" PRIMARY KEY ("id")
);
