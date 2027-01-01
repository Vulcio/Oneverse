-- AlterTable: each of Songverse Sonic's features on its own (issue #1091).
ALTER TABLE "StemSeparationSettings" ADD COLUMN     "stemsEnabled" BOOLEAN,
ADD COLUMN     "sheetsEnabled" BOOLEAN;
ALTER TABLE "SonicServer" ADD COLUMN     "stemsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sheetsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Role" ADD COLUMN     "canConvertSheets" BOOLEAN NOT NULL DEFAULT false;

-- Making sheet music from PDFs is a role's: a built-in one (named apart if an
-- admin already has a role of that name), given to who has made some before.
INSERT INTO "Role" ("id", "name", "description", "builtIn", "canConvertSheets", "updatedAt")
SELECT 'role_sheet_conversion',
  CASE WHEN EXISTS (SELECT 1 FROM "Role" WHERE "ownerKey" = '' AND "name" = 'Sheet music from PDFs') THEN 'Sheet music from PDFs (built in)' ELSE 'Sheet music from PDFs' END,
  'Makes sheet music (MusicXML) from PDFs.', 'SHEET_CONVERSION', true, CURRENT_TIMESTAMP;

INSERT INTO "RoleAssignment" ("id", "roleId", "userId")
SELECT DISTINCT 'ra_' || md5('sheets' || "requestedByUserId"), 'role_sheet_conversion', "requestedByUserId"
FROM "SheetConversion" WHERE "requestedByUserId" IS NOT NULL;
