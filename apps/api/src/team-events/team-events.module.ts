import { BullModule } from "@nestjs/bullmq";
import { DecksModule } from "../decks/decks.module.js";
import { LocationsModule } from "../locations/locations.module.js";
import { Module } from "@nestjs/common";
import { TEAM_EVENTS_QUEUE } from "../jobs/jobs.constants.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { AvailabilityService } from "./availability.service.js";
import { CalendarFeedController, MyCalendarFeedController } from "./calendar-feed.controller.js";
import { CalendarFeedService } from "./calendar-feed.service.js";
import { EventFilesController, SpeakerController } from "./event-files.controller.js";
import { EventFilesService } from "./event-files.service.js";
import { EventTypesService } from "./event-types.service.js";
import { JoinsService } from "./joins.service.js";
import { MyCalendarController } from "./my-calendar.controller.js";
import { LineupService } from "./lineup.service.js";
import { EmptyPlacesService } from "./empty-places.service.js";
import { SwitchesService } from "./switches.service.js";
import { RemindersService } from "./reminders.service.js";
import { RehearsalsController } from "./rehearsals.controller.js";
import { RehearsalsService } from "./rehearsals.service.js";
import { TeamEventsController } from "./team-events.controller.js";
import { TeamEventsProcessor, TeamEventsScheduler } from "./team-events.processor.js";
import { TeamEventsService } from "./team-events.service.js";
import { PlaysRecorder } from "../plays/plays-recorder.js";

@Module({
  imports: [BullModule.registerQueue({ name: TEAM_EVENTS_QUEUE }), NotificationsModule, LocationsModule, StorageModule, DecksModule],
  controllers: [TeamEventsController, RehearsalsController, MyCalendarController, MyCalendarFeedController, CalendarFeedController, EventFilesController, SpeakerController],
  providers: [TeamEventsService, RehearsalsService, EventTypesService, EventFilesService, AvailabilityService, RemindersService, JoinsService, LineupService, SwitchesService, EmptyPlacesService, CalendarFeedService, TeamEventsProcessor, TeamEventsScheduler, PlaysRecorder],
  // For an organisation's events (issue #241): each group's part is one of its team events.
  exports: [TeamEventsService, EventFilesService, AvailabilityService, LineupService, EventTypesService, CalendarFeedService],
})
export class TeamEventsModule {}
