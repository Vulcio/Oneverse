import { Module } from "@nestjs/common";
import { ConnectedAppsController } from "./connected-apps.controller.js";
import { ConnectedAppsService } from "./connected-apps.service.js";

/** AI agents someone connected (issue #751): their Connected apps. */
@Module({
  controllers: [ConnectedAppsController],
  providers: [ConnectedAppsService],
  exports: [ConnectedAppsService],
})
export class AgentsModule {}
