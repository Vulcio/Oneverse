import { ProgressionsController } from "./progressions.controller.js";
import { ChordShapesController } from "./chord-shapes.controller.js";
import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { SONG_INFO_QUEUE, STEM_SEPARATION_QUEUE } from "../jobs/jobs.constants.js";
import { SongInfoProcessor, SongInfoService } from "./song-info.js";
import { SongbookSongInfoService } from "./songbook-song-info.service.js";
import { ArtworkModule } from "../artwork/artwork.module.js";
import { ArtistsModule } from "../artists/artists.module.js";
import { LookupsModule } from "../lookups/lookups.module.js";
import { MetadataModule } from "../metadata/metadata.module.js";
import { MusicBrainzModule } from "../musicbrainz/musicbrainz.module.js";
import { SungModule } from "../plays/sung.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { SongVersionsController } from "./song-versions.controller.js";
import { SongBinController, SongUsageController } from "./song-bin.controller.js";
import { SongBinService } from "./song-bin.service.js";
import { SongRepeatsService } from "./song-repeats.service.js";
import { SongHistoryService } from "./song-history.service.js";
import { SongVersionsService } from "./song-versions.service.js";
import { SongProgressionsService } from "./song-progressions.service.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";

@Module({
  imports: [BullModule.registerQueue({ name: SONG_INFO_QUEUE }, { name: STEM_SEPARATION_QUEUE }), MusicBrainzModule, StorageModule, ArtworkModule, MetadataModule, ArtistsModule, LookupsModule, SungModule],
  controllers: [SongVersionsController, SongUsageController, SongBinController, ChordShapesController, ProgressionsController],
  // SetlistAccessService: the songs that can go in a set, for its Add songs (issue #328).
  providers: [SongVersionsService, SongProgressionsService, SongHistoryService, SongRepeatsService, SetlistAccessService, SongBinService, SongInfoService, SongInfoProcessor, SongbookSongInfoService],
  exports: [SongVersionsService, SongHistoryService, SongRepeatsService, SetlistAccessService, SongInfoService, SongbookSongInfoService],
})
export class SongVersionsModule {}
