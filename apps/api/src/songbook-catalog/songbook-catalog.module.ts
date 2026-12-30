import { Module } from "@nestjs/common";
import { SectionImagesModule } from "../section-images/section-images.module.js";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { SongbookCatalogController } from "./songbook-catalog.controller.js";
import { SongbookCatalogService } from "./songbook-catalog.service.js";

@Module({
  // SongHistoryService: a correction reaches the songs started from an entry, in their history (issue #1039).
  imports: [SectionImagesModule, SongVersionsModule, StorageModule],
  controllers: [SongbookCatalogController],
  providers: [SongbookCatalogService],
  exports: [SongbookCatalogService],
})
export class SongbookCatalogModule {}
