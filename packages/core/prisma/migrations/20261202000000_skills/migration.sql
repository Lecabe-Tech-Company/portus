-- CreateTable
CREATE TABLE "SkillPackage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publishedRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkillPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Skill" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "key" TEXT NOT NULL,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillRevision" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "provenance" JSONB NOT NULL,
    "manifest" JSONB NOT NULL,
    "selectedSkillIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkillRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessGrantSkill" (
    "grantId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,

    CONSTRAINT "AccessGrantSkill_pkey" PRIMARY KEY ("grantId","skillId")
);

-- CreateTable
CREATE TABLE "SkillImportJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "leaseUntil" TIMESTAMP(3),
    "attemptId" TEXT,
    "error" TEXT,
    "packageId" TEXT,
    "revisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkillImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkillCheck" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "clientVersion" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "installer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkillCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SkillPackage_publishedRevisionId_key" ON "SkillPackage"("publishedRevisionId");

-- CreateIndex
CREATE UNIQUE INDEX "SkillPackage_userId_sourceKey_key" ON "SkillPackage"("userId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_packageId_key_key" ON "Skill"("packageId", "key");

-- CreateIndex
CREATE INDEX "SkillRevision_packageId_createdAt_idx" ON "SkillRevision"("packageId", "createdAt");

-- CreateIndex
CREATE INDEX "AccessGrantSkill_skillId_idx" ON "AccessGrantSkill"("skillId");

-- CreateIndex
CREATE INDEX "SkillImportJob_status_leaseUntil_idx" ON "SkillImportJob"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "SkillImportJob_userId_createdAt_idx" ON "SkillImportJob"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SkillCheck_revisionId_idx" ON "SkillCheck"("revisionId");

-- AddForeignKey
ALTER TABLE "SkillPackage" ADD CONSTRAINT "SkillPackage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillPackage" ADD CONSTRAINT "SkillPackage_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "SkillRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SkillPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillRevision" ADD CONSTRAINT "SkillRevision_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SkillPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrantSkill" ADD CONSTRAINT "AccessGrantSkill_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "AccessGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrantSkill" ADD CONSTRAINT "AccessGrantSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillImportJob" ADD CONSTRAINT "SkillImportJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillCheck" ADD CONSTRAINT "SkillCheck_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "SkillRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "SkillRevision_packageId_revision_key" ON "SkillRevision"("packageId", "revision");
