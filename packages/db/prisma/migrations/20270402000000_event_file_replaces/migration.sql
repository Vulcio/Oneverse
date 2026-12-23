-- A speaker's corrected file takes the first one's place in its sets once its slides are ready (issue #886).
ALTER TABLE "TeamEventFile" ADD COLUMN "replaces" JSONB;
