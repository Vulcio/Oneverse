import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { BrandsModule } from "../brands/brands.module.js";
import { ScripturesModule } from "../scriptures/scriptures.module.js";
import { QuizzesModule } from "../quizzes/quizzes.module.js";
import { DECKS_QUEUE } from "../jobs/jobs.constants.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { MediaModule } from "../media/media.module.js";
import { PeopleModule } from "../people/people.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { DeckCalendarsController } from "./deck-calendars.controller.js";
import { DeckCalendarsService } from "./deck-calendars.service.js";
import { DeckLinksController, PublicDecksController } from "./deck-links.controller.js";
import { DeckLinksService } from "./deck-links.service.js";
import { DeckSharesController } from "./deck-shares.controller.js";
import { DeckSharesService } from "./deck-shares.service.js";
import { DecksController } from "./decks.controller.js";
import { DecksProcessor } from "./decks.processor.js";
import { DecksService } from "./decks.service.js";
import { FreePicturesController } from "./free-pictures.controller.js";
import { FreePicturesService } from "./free-pictures.service.js";

/** Decks of slides (Oneverse Slides, issue #646). */
@Module({
  imports: [StorageModule, PeopleModule, MediaModule, BrandsModule, ScripturesModule, QuizzesModule, BullModule.registerQueue({ name: DECKS_QUEUE })],
  controllers: [DecksController, DeckCalendarsController, DeckLinksController, DeckSharesController, PublicDecksController, FreePicturesController],
  // SetlistAccessService: who changes a presentation shared in a set (issue #898).
  providers: [DecksService, DeckCalendarsService, DeckLinksService, DeckSharesService, SetlistAccessService, DecksProcessor, FreePicturesService],
  exports: [DecksService, DeckCalendarsService, FreePicturesService],
})
export class DecksModule {}
