ALTER TABLE "Template" ADD COLUMN "category" VARCHAR(80) NOT NULL DEFAULT 'Sem categoria';
ALTER TABLE "AccessGrant" ADD COLUMN "manageCategories" BOOLEAN NOT NULL DEFAULT false;
