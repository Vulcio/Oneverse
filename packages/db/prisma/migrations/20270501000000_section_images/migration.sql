-- The pictures of a songbook's or a catalogue's sections (issue #1075): a section names its own by its file's key.
CREATE TABLE "SectionImage" (
    "id" TEXT NOT NULL,
    "songbookId" TEXT,
    "catalogId" TEXT,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SectionImage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SectionImage_one_owner" CHECK (num_nonnulls("songbookId", "catalogId") = 1)
);

CREATE UNIQUE INDEX "SectionImage_songbookId_storageKey_key" ON "SectionImage"("songbookId", "storageKey");
CREATE UNIQUE INDEX "SectionImage_catalogId_storageKey_key" ON "SectionImage"("catalogId", "storageKey");
CREATE INDEX "SectionImage_storageKey_idx" ON "SectionImage"("storageKey");

ALTER TABLE "SectionImage" ADD CONSTRAINT "SectionImage_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SectionImage" ADD CONSTRAINT "SectionImage_catalogId_fkey" FOREIGN KEY ("catalogId") REFERENCES "SongbookCatalog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
