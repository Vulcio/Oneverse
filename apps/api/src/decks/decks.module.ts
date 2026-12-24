import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { BrandsModule } from "../brands/brands.module.js";
import { ScripturesModule } from "../scriptures/scriptures.module.js";
import { QuizzesModule } from "../quizzes/quizzes.module.js";
import { DECKS_QUEUE } from "../jobs/jobs.constants.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { MediaModule } from "../media/media.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { DeckLinksController, PublicDecksController } from "./deck-links.controller.js";
import { DeckLinksService } from "./deck-links.service.js";
import { DecksController } from "./decks.controller.js";
import { DecksProcessor } from "./decks.processor.js";
import { DecksService } from "./decks.service.js";
import { FreePicturesController } from "./free-pictures.controller.js";
import { FreePicturesService } from "./free-pictures.service.js";

/** Decks of slides (Oneverse Slides, issue #646). */
@Module({
  imports: [StorageModule, MediaModule, BrandsModule, ScripturesModule, QuizzesModule, BullModule.registerQueue({ name: DECKS_QUEUE })],
  controllers: [DecksController, DeckLinksController, PublicDecksController, FreePicturesController],
  // SetlistAccessService: who changes a presentation shared in a set (issue #898).
  providers: [DecksService, DeckLinksService, SetlistAccessService, DecksProcessor, FreePicturesService],
  exports: [DecksService, FreePicturesService],
})
export class DecksModule {}
