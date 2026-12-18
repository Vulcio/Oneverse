import { Module } from "@nestjs/common";
import { ArrangementsController } from "./arrangements.controller.js";
import { ArrangementsService } from "./arrangements.service.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";

@Module({
  controllers: [ArrangementsController],
  // SetlistAccessService: a set's own arrangement is seen and changed like its set (issue #752).
  providers: [ArrangementsService, SetlistAccessService],
  exports: [ArrangementsService],
})
export class ArrangementsModule {}
