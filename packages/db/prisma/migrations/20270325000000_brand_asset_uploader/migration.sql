-- AlterTable
ALTER TABLE "BrandAsset" ADD COLUMN "uploadedByUserId" TEXT;

-- CreateIndex
CREATE INDEX "BrandAsset_uploadedByUserId_idx" ON "BrandAsset"("uploadedByUserId");

-- AddForeignKey
ALTER TABLE "BrandAsset" ADD CONSTRAINT "BrandAsset_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
