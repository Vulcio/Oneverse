import { Module } from "@nestjs/common";
import { AgentsModule } from "../agents/agents.module.js";
import { DecksModule } from "../decks/decks.module.js";
import { LocationsModule } from "../locations/locations.module.js";
import { OrganizationsModule } from "../organizations/organizations.module.js";
import { ScripturesModule } from "../scriptures/scriptures.module.js";
import { SetlistsModule } from "../setlists/setlists.module.js";
import { SongbooksModule } from "../songbooks/songbooks.module.js";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { TeamEventsModule } from "../team-events/team-events.module.js";
import { UsersModule } from "../users/users.module.js";
import { McpTools } from "./mcp-tools.js";
import { McpWriteTools } from "./mcp-write-tools.js";
import { McpPlanTools } from "./mcp-plan-tools.js";
import { McpDeckTools } from "./mcp-deck-tools.js";
import { McpOrganizationTools } from "./mcp-organization-tools.js";
import { McpCatalogTools } from "./mcp-catalog-tools.js";
import { SongbookCatalogModule } from "../songbook-catalog/songbook-catalog.module.js";
import { McpPlayTools } from "./mcp-play-tools.js";
import { PlaysModule } from "../plays/plays.module.js";
import { McpService } from "./mcp.service.js";

/** The MCP endpoint for AI agents (issue #751), mounted at /mcp in main.ts. */
@Module({
  imports: [AgentsModule, SongVersionsModule, SetlistsModule, SongbooksModule, TeamEventsModule, DecksModule, ScripturesModule, UsersModule, OrganizationsModule, LocationsModule, SongbookCatalogModule, PlaysModule],
  providers: [McpTools, McpWriteTools, McpPlanTools, McpDeckTools, McpOrganizationTools, McpCatalogTools, McpPlayTools, McpService],
  exports: [McpService],
})
export class McpModule {}
