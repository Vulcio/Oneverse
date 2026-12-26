import { LocationsModule } from "../locations/locations.module.js";
import { Module } from "@nestjs/common";
import { OrganizationSignupController } from "./organization-signup.controller.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { TeamEventsModule } from "../team-events/team-events.module.js";
import { OrganizationEventsController } from "./organization-events.controller.js";
import { OrganizationEventsService } from "./organization-events.service.js";
import { TeamsService } from "../teams/teams.service.js";
import { AdminOrganizationsController, OrganizationsController, TeamOrganizationController } from "./organizations.controller.js";
import { GroupsController } from "./groups.controller.js";
import { GroupsService } from "./groups.service.js";
import { OrganizationsService } from "./organizations.service.js";

@Module({
  imports: [StorageModule, TeamEventsModule, NotificationsModule, LocationsModule],
  controllers: [OrganizationsController, OrganizationSignupController, TeamOrganizationController, AdminOrganizationsController, GroupsController, OrganizationEventsController],
  providers: [OrganizationsService, GroupsService, TeamsService, OrganizationEventsService],
  // For AI apps' organisation tools (issue #957).
  exports: [OrganizationsService, GroupsService, OrganizationEventsService],
})
export class OrganizationsModule {}
