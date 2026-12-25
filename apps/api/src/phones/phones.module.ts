import { Module } from "@nestjs/common";
import { ScreensModule } from "../screens/screens.module.js";
import { SetlistsModule } from "../setlists/setlists.module.js";
import { PhonesController, SetPhonesController } from "./phones.controller.js";
import { PhonesService } from "./phones.service.js";

/** Following a set on phones (issue #818): its link and what they see; the sync server sends it to them. */
@Module({
  imports: [SetlistsModule, ScreensModule],
  controllers: [SetPhonesController, PhonesController],
  providers: [PhonesService],
  exports: [PhonesService],
})
export class PhonesModule {}
