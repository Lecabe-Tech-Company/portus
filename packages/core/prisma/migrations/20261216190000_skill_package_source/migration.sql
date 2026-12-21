ALTER TABLE "SkillPackage" ADD COLUMN "source" TEXT;

UPDATE "SkillPackage" AS package
SET "source" = latest."source"
FROM (
  SELECT DISTINCT ON ("userId", "packageId") "userId", "packageId", "source"
  FROM "SkillImportJob"
  WHERE status = 'ready' AND "packageId" IS NOT NULL
  ORDER BY "userId", "packageId", "updatedAt" DESC, id DESC
) AS latest
WHERE package.id = latest."packageId" AND package."userId" = latest."userId";
