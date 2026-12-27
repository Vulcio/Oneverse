-- Something unplanned put up from the operator's console, and a screen's templates for one set (issue #1025).
ALTER TABLE "SetlistItem" ADD COLUMN "unplanned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Screen" ADD COLUMN "tempLook" JSONB;
