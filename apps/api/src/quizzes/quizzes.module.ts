import { Module } from "@nestjs/common";
import { MediaModule } from "../media/media.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { QuizRunsController } from "./quiz-runs.controller.js";
import { QuizRunsService } from "./quiz-runs.service.js";
import { QuizzesController } from "./quizzes.controller.js";
import { QuizzesService } from "./quizzes.service.js";

/** Quizzes and polls (issue #649). */
@Module({
  imports: [StorageModule, MediaModule],
  controllers: [QuizzesController, QuizRunsController],
  providers: [QuizzesService, QuizRunsService],
  exports: [QuizzesService, QuizRunsService],
})
export class QuizzesModule {}
