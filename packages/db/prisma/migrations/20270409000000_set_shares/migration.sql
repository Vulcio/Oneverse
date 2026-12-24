-- Sets shared by name (issue #921): with a person, a team or an organisation, to view or to edit.
CREATE TABLE "SetlistShare" (
    "id" TEXT NOT NULL,
    "setlistId" TEXT NOT NULL,
    "userId" TEXT,
    "teamId" TEXT,
    "organizationId" TEXT,
    "canEdit" BOOLEAN NOT NULL DEFAULT false,
    "sharedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SetlistShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SetlistShare_setlistId_userId_key" ON "SetlistShare"("setlistId", "userId");
CREATE UNIQUE INDEX "SetlistShare_setlistId_teamId_key" ON "SetlistShare"("setlistId", "teamId");
CREATE UNIQUE INDEX "SetlistShare_setlistId_organizationId_key" ON "SetlistShare"("setlistId", "organizationId");
CREATE INDEX "SetlistShare_userId_idx" ON "SetlistShare"("userId");
CREATE INDEX "SetlistShare_teamId_idx" ON "SetlistShare"("teamId");
CREATE INDEX "SetlistShare_organizationId_idx" ON "SetlistShare"("organizationId");
CREATE INDEX "SetlistShare_sharedById_idx" ON "SetlistShare"("sharedById");
ALTER TABLE "SetlistShare" ADD CONSTRAINT "SetlistShare_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetlistShare" ADD CONSTRAINT "SetlistShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetlistShare" ADD CONSTRAINT "SetlistShare_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetlistShare" ADD CONSTRAINT "SetlistShare_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetlistShare" ADD CONSTRAINT "SetlistShare_sharedById_fkey" FOREIGN KEY ("sharedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
