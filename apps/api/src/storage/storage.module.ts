import { Module } from "@nestjs/common";
import { MediaLimitsService } from "./media-limits.service.js";
import { StorageQuotaService } from "./storage-quota.service.js";
import { StorageService } from "./storage.service.js";

@Module({
  providers: [StorageService, StorageQuotaService, MediaLimitsService],
  exports: [StorageService, StorageQuotaService, MediaLimitsService],
})
export class StorageModule {}
