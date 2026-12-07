import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { DECKS_QUEUE } from "../jobs/jobs.constants.js";
import { StorageModule } from "../storage/storage.module.js";
import { DecksController } from "./decks.controller.js";
import { DecksProcessor } from "./decks.processor.js";
import { DecksService } from "./decks.service.js";

/** Decks of slides (Oneverse Slides, issue #646). */
@Module({
  imports: [StorageModule, BullModule.registerQueue({ name: DECKS_QUEUE })],
  controllers: [DecksController],
  providers: [DecksService, DecksProcessor],
  exports: [DecksService],
})
export class DecksModule {}
