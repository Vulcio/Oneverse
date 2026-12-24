-- Events a calendar on a slide may show (issue #650): marked "Shown on screens", off until someone says so;
-- and the type an organisation's event was made from, to show only some types.
ALTER TABLE "TeamEvent" ADD COLUMN "onScreens" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrganizationEvent" ADD COLUMN "onScreens" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrganizationEvent" ADD COLUMN "typeId" TEXT;
ALTER TABLE "TeamEventType" ADD COLUMN "onScreens" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrganizationEvent" ADD CONSTRAINT "OrganizationEvent_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "TeamEventType"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "OrganizationEvent_typeId_idx" ON "OrganizationEvent"("typeId");
