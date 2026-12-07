-- A feature not ready for everyone: who has it (Admin > Features).
CREATE TABLE "FeatureSetting" (
    "key" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureSetting_pkey" PRIMARY KEY ("key")
);
