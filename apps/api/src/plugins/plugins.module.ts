import { Module } from "@nestjs/common";
import { AdminPluginsController } from "./plugins.controller.js";
import { PluginsService } from "./plugins.service.js";
import { SongProviderService } from "./song-provider/song-provider.service.js";

/** Plugins (issue #157): for 1.0, the built-in ones, the Song provider plugin and shir.fr. */
@Module({
  controllers: [AdminPluginsController],
  providers: [PluginsService, SongProviderService],
  exports: [SongProviderService],
})
export class PluginsModule {}
