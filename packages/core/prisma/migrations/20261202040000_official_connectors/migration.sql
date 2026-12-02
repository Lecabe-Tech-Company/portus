-- OC-03 / RN-OC-043 e RN-OC-021: conectores oficiais definidos no código.
ALTER TABLE "Template" ADD COLUMN "official" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Template" ADD COLUMN "authorizationParams" JSONB;
CREATE INDEX "Template_official_idx" ON "Template"("official");
