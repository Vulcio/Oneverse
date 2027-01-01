import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { PluginsModule } from "./plugins/plugins.module.js";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ErrorReportingFilter } from "./error-reporting/error-reporting.filter.js";
import { ErrorReportsController } from "./error-reporting/error-reports.controller.js";
import { AdminModule } from "./admin/admin.module.js";
import { ArrangementsModule } from "./arrangements/arrangements.module.js";
import { AccessModule } from "./access/access.module.js";
import { McpModule } from "./mcp/mcp.module.js";
import { AgentsModule } from "./agents/agents.module.js";
import { AppController } from "./app.controller.js";
import { BackupsModule } from "./backups/backups.module.js";
import { ArchivesModule } from "./archives/archives.module.js";
import { UnusedFilesModule } from "./storage/unused-files.module.js";
import { OwnStorageModule } from "./own-storage/own-storage.module.js";
import { AttachmentsModule } from "./attachments/attachments.module.js";
import { SongLinksModule } from "./song-links/song-links.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BulkUploadModule } from "./bulk-upload/bulk-upload.module.js";
import { ChartReadingModule } from "./chart-reading/chart-reading.module.js";
import { DecksModule } from "./decks/decks.module.js";
import { MediaModule } from "./media/media.module.js";
import { QuizzesModule } from "./quizzes/quizzes.module.js";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard.js";
import { RateLimitGuard } from "./security/rate-limit.guard.js";
import { SecurityController } from "./security/security.controller.js";
import { SheetChartsModule } from "./sheet-charts/sheet-charts.module.js";
import { SheetConversionModule } from "./sheet-conversion/sheet-conversion.module.js";
import { StemSeparationModule } from "./stem-separation/stem-separation.module.js";
import { InstrumentsModule } from "./instruments/instruments.module.js";
import { NotesModule } from "./notes/notes.module.js";
import { RolesModule } from "./roles/roles.module.js";
import { UploadsModule } from "./uploads/uploads.module.js";
import { MusicBrainzModule } from "./musicbrainz/musicbrainz.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { SectionImagesModule } from "./section-images/section-images.module.js";
import { SongbookCatalogModule } from "./songbook-catalog/songbook-catalog.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { TasksModule } from "./tasks/tasks.module.js";
import { AnnouncementsModule } from "./announcements/announcements.module.js";
import { OfflineModule } from "./offline/offline.module.js";
import { SetlistsModule } from "./setlists/setlists.module.js";
import { SongbooksModule } from "./songbooks/songbooks.module.js";
import { SungModule } from "./plays/sung.module.js";
import { SongVersionsModule } from "./song-versions/song-versions.module.js";
import { TagsModule } from "./tags/tags.module.js";
import { SmartListsModule } from "./smart-lists/smart-lists.module.js";
import { TeamEventsModule } from "./team-events/team-events.module.js";
import { RegistrationsModule } from "./registrations/registrations.module.js";
import { TeamsModule } from "./teams/teams.module.js";
import { OrganizationsModule } from "./organizations/organizations.module.js";
import { SeriesModule } from "./series/series.module.js";
import { EventPicturesModule } from "./event-pictures/event-pictures.module.js";
import { UsersModule } from "./users/users.module.js";
import { WorksModule } from "./works/works.module.js";
import { PublishingModule } from "./publishing/publishing.module.js";
import { SuggestionsModule } from "./suggestions/suggestions.module.js";
import { SyncModule } from "./sync/sync.module.js";
import { ScreensModule } from "./screens/screens.module.js";
import { ScripturesModule } from "./scriptures/scriptures.module.js";
import { BrandsModule } from "./brands/brands.module.js";
import { LocationsModule } from "./locations/locations.module.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { PeopleModule } from "./people/people.module.js";
import { LibraryHomeModule } from "./library-home/library-home.module.js";
import { JobsModule } from "./jobs/jobs.module.js";
import { LookupsModule } from "./lookups/lookups.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: { url: config.getOrThrow<string>("REDIS_URL") },
        // BullMQ keeps every finished job in Redis unless told otherwise: the
        // schedulers alone (stem separations polled every 2 minutes, live
        // sessions recorded every minute) would add some 2,000 a day, forever.
        // The last ones are kept for Admin > Background jobs; a job's own
        // options still win.
        defaultJobOptions: { removeOnComplete: { count: 200 }, removeOnFail: { count: 500 } },
      }),
    }),
    PrismaModule,
    PluginsModule,
    BackupsModule,
    ArchivesModule,
    OwnStorageModule,
    UnusedFilesModule,
    AccessModule,
    JobsModule,
    LookupsModule,
    AuthModule,
    UsersModule,
    TeamsModule,
    OrganizationsModule,
    SeriesModule,
    EventPicturesModule,
    TeamEventsModule,
    RegistrationsModule,
    NotificationsModule,
    TasksModule,
    AnnouncementsModule,
    WorksModule,
    SongVersionsModule,
    SungModule,
    ArrangementsModule,
    SongbooksModule,
    SetlistsModule,
    OfflineModule,
    SectionImagesModule,
    SongbookCatalogModule,
    TagsModule,
    SmartListsModule,
    MusicBrainzModule,
    AttachmentsModule,
    SongLinksModule,
    BulkUploadModule,
    ChartReadingModule,
    DecksModule,
    MediaModule,
    QuizzesModule,
    AdminModule,
    PublishingModule,
    SuggestionsModule,
    PeopleModule,
    SyncModule,
    ScreensModule,
    ScripturesModule,
    McpModule,
    AgentsModule,
    BrandsModule,
    LocationsModule,
    InvitationsModule,
    LibraryHomeModule,
    StemSeparationModule,
    SheetConversionModule,
    SheetChartsModule,
    RolesModule,
    InstrumentsModule,
    NotesModule,
    UploadsModule,
  ],
  controllers: [AppController, SecurityController, ErrorReportsController],
  providers: [
    // JwtAuthGuard runs on every route by default; opt out with @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Then the rate limits (issue #113): after it, so a signed-in user is counted as themselves.
    { provide: APP_GUARD, useClass: RateLimitGuard },
    // A request's error that isn't an answer the code chose is reported (issue #469), then handled as Nest does.
    { provide: APP_FILTER, useClass: ErrorReportingFilter },
  ],
})
export class AppModule {}
