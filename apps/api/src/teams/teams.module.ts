import { Module } from "@nestjs/common";
import { StorageModule } from "../storage/storage.module.js";
import { TeamsController } from "./teams.controller.js";
import { TeamJoiningService } from "./team-joining.service.js";
import { TeamMemberInvitationsController } from "./team-member-invitations.controller.js";
import { TeamMemberInvitationsService } from "./team-member-invitations.service.js";
import { TeamsService } from "./teams.service.js";

@Module({
  imports: [StorageModule],
  controllers: [TeamsController, TeamMemberInvitationsController],
  providers: [TeamsService, TeamJoiningService, TeamMemberInvitationsService],
})
export class TeamsModule {}
