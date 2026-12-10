-- A screen's look for decks of slides (issue #682): a saved template or a built-in one.
ALTER TABLE "Screen" ADD COLUMN "slidesThemeId" TEXT;
ALTER TABLE "Screen" ADD COLUMN "slidesThemeTemplate" TEXT;
CREATE INDEX "Screen_slidesThemeId_idx" ON "Screen"("slidesThemeId");
ALTER TABLE "Screen" ADD CONSTRAINT "Screen_slidesThemeId_fkey" FOREIGN KEY ("slidesThemeId") REFERENCES "ScreenTheme"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Stage screens show a deck to whoever presents it: its slide, the next one and its notes.
UPDATE "Screen" SET "slidesThemeTemplate" = 'presenter' WHERE "themeTemplate" = 'stage-display';
