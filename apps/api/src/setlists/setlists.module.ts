import { Module } from "@nestjs/common";
import { ArrangementsModule } from "../arrangements/arrangements.module.js";
import { OwnershipRequestsController } from "./ownership-requests.controller.js";
import { SetInvitesController } from "./set-invites.controller.js";
import { SetlistAccessService } from "./setlist-access.service.js";
import { SetlistSharingService } from "./setlist-sharing.service.js";
import { SetlistsController } from "./setlists.controller.js";
import { SetlistsService } from "./setlists.service.js";
import { SetMediaService } from "./set-media.service.js";
import { SongRequests } from "./song-requests.js";
import { SongRequestLibraryService } from "./song-request-library.service.js";
import { SongRequestsController } from "./song-requests.controller.js";
import { QuickSelectionController } from "./quick-selection.controller.js";
import { QuickSelectionService } from "./quick-selection.service.js";
import { SongOwnershipService } from "./song-ownership.service.js";
import { SongTeamsController } from "./song-teams.controller.js";
import { OperatorPresetsController } from "./operator-presets.controller.js";
import { OperatorPresetsService } from "./operator-presets.service.js";
import { NotesService } from "../notes/notes.service.js";
import { PeopleModule } from "../people/people.module.js";
import { ScripturesModule } from "../scriptures/scriptures.module.js";
import { SungModule } from "../plays/sung.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { MediaModule } from "../media/media.module.js";
import { DecksModule } from "../decks/decks.module.js";
import { QuizzesModule } from "../quizzes/quizzes.module.js";
import { TeamEventsModule } from "../team-events/team-events.module.js";
import { SetAvailabilityService } from "./set-availability.service.js";
import { SetEditRequestsService } from "./set-edit-requests.service.js";

@Module({
  imports: [StorageModule, PeopleModule, ArrangementsModule, ScripturesModule, TeamEventsModule, DecksModule, MediaModule, QuizzesModule, SungModule],
  controllers: [SetlistsController, SetInvitesController, OwnershipRequestsController, SongTeamsController, QuickSelectionController, OperatorPresetsController, SongRequestsController],
  // Notes (issue #256) live with sets: who sees a set's notes is the set's to say, and its offline copy carries them.
  providers: [SetlistAccessService, SetAvailabilityService, SetEditRequestsService, OperatorPresetsService, SetlistsService, SetMediaService, SongRequests, SongRequestLibraryService, QuickSelectionService, SetlistSharingService, SongOwnershipService, NotesService],
  exports: [SetlistsService, SetlistAccessService, NotesService, SongRequestLibraryService],
})
export class SetlistsModule {}
