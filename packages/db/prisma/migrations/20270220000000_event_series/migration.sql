-- Issue #612: a series is a theme some events share (a sermon series,
-- Advent), an organisation's or a team's; an event date is in one or none.
-- A new one can be asked for a date, for the event's admins to make.

CREATE TABLE "EventSeries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "teamId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "avatarUrl" TEXT,
    "avatarStorageKey" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EventSeries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EventSeries_one_owner" CHECK (("organizationId" IS NULL) <> ("teamId" IS NULL))
);

CREATE UNIQUE INDEX "EventSeries_organizationId_name_key" ON "EventSeries"("organizationId", "name");
CREATE UNIQUE INDEX "EventSeries_teamId_name_key" ON "EventSeries"("teamId", "name");

ALTER TABLE "EventSeries" ADD CONSTRAINT "EventSeries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSeries" ADD CONSTRAINT "EventSeries_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSeries" ADD CONSTRAINT "EventSeries_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "EventSeriesRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "teamId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "eventId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventSeriesRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EventSeriesRequest_organizationId_idx" ON "EventSeriesRequest"("organizationId");
CREATE INDEX "EventSeriesRequest_teamId_idx" ON "EventSeriesRequest"("teamId");

ALTER TABLE "EventSeriesRequest" ADD CONSTRAINT "EventSeriesRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSeriesRequest" ADD CONSTRAINT "EventSeriesRequest_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSeriesRequest" ADD CONSTRAINT "EventSeriesRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TeamEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventSeriesRequest" ADD CONSTRAINT "EventSeriesRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TeamEventDate"
  ADD COLUMN "seriesId" TEXT,
  ADD COLUMN "seriesPart" TEXT;

CREATE INDEX "TeamEventDate_seriesId_idx" ON "TeamEventDate"("seriesId");

ALTER TABLE "TeamEventDate" ADD CONSTRAINT "TeamEventDate_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "EventSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
