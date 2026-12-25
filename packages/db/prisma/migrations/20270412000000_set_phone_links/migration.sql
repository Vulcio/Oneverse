-- A set followed on phones (issue #818): a link and a code for a meeting without a screen.
CREATE TABLE "SetPhoneLink" (
    "setlistId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SetPhoneLink_pkey" PRIMARY KEY ("setlistId")
);
CREATE UNIQUE INDEX "SetPhoneLink_code_key" ON "SetPhoneLink"("code");
CREATE UNIQUE INDEX "SetPhoneLink_token_key" ON "SetPhoneLink"("token");
CREATE INDEX "SetPhoneLink_createdByUserId_idx" ON "SetPhoneLink"("createdByUserId");
ALTER TABLE "SetPhoneLink" ADD CONSTRAINT "SetPhoneLink_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetPhoneLink" ADD CONSTRAINT "SetPhoneLink_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
