-- A deck's brand kit (issue #648): its brand colours and fonts come from it.
ALTER TABLE "Deck" ADD COLUMN "brandId" TEXT;

CREATE INDEX "Deck_brandId_idx" ON "Deck"("brandId");

ALTER TABLE "Deck" ADD CONSTRAINT "Deck_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;
