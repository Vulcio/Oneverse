import { Module } from "@nestjs/common";
import { SungController } from "./sung.controller.js";
import { SungService } from "./sung.service.js";

/** How often songs are sung (issue #1077): on its own, for the songs' lists and the sets to read. */
@Module({
  controllers: [SungController],
  providers: [SungService],
  exports: [SungService],
})
export class SungModule {}
