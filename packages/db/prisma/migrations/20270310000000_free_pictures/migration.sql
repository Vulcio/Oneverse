-- Free pictures' keys (issue #648): Pexels's and Pixabay's, encrypted.
CREATE TABLE "FreePictureSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "pexelsKeyEnc" TEXT,
    "pixabayKeyEnc" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FreePictureSettings_pkey" PRIMARY KEY ("id")
);
