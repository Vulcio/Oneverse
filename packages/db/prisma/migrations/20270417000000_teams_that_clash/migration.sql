-- The teams of an organisation's event one person can't serve in as well the same day (issue #949), said on either of the two.
ALTER TABLE "TeamEvent" ADD COLUMN "clashesWith" TEXT[] DEFAULT ARRAY[]::TEXT[];
