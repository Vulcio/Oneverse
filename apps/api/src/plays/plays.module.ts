import { Module } from "@nestjs/common";
import { SongVersionsModule } from "../song-versions/song-versions.module.js";
import { SetlistsModule } from "../setlists/setlists.module.js";
import { SongbooksModule } from "../songbooks/songbooks.module.js";
import { PlaysService } from "./plays.service.js";

/** The songs teams sang (issue #1028): the record, its imports and its counts. */
@Module({
  imports: [SongVersionsModule, SetlistsModule, SongbooksModule],
  providers: [PlaysService],
  exports: [PlaysService],
})
export class PlaysModule {}
