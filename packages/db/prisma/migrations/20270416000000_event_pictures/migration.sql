-- Pictures for events (issue #947): a team's or an organisation's event's, one date's own, and an event type's.
ALTER TABLE "TeamEvent" ADD COLUMN "pictureStorageKey" TEXT, ADD COLUMN "pictureUse" JSONB;
ALTER TABLE "OrganizationEvent" ADD COLUMN "pictureStorageKey" TEXT, ADD COLUMN "pictureUse" JSONB;
ALTER TABLE "TeamEventDate" ADD COLUMN "pictureStorageKey" TEXT, ADD COLUMN "pictureUse" JSONB;
ALTER TABLE "TeamEventType" ADD COLUMN "pictureStorageKey" TEXT, ADD COLUMN "pictureUse" JSONB;
