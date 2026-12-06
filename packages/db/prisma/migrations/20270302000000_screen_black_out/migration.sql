-- Black covers the audience's screens only (issue #637): stage displays and band charts keep showing.
ALTER TABLE "Screen" ADD COLUMN "blackOut" BOOLEAN NOT NULL DEFAULT true;
UPDATE "Screen" SET "blackOut" = false WHERE "themeTemplate" IN ('stage-display', 'band-chart');
