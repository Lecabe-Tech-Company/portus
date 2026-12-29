CREATE TABLE "RestApiDefinition" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "baseUrl" TEXT,
    "docsUrl" TEXT,
    "sourceFormat" TEXT,
    "operations" JSONB NOT NULL,
    "headerFields" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RestApiDefinition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestApiDefinition_userId_slug_key" ON "RestApiDefinition"("userId", "slug");
CREATE UNIQUE INDEX "RestApiDefinition_userId_id_key" ON "RestApiDefinition"("userId", "id");

ALTER TABLE "RestApiDefinition" ADD CONSTRAINT "RestApiDefinition_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RestService" ADD COLUMN "definitionId" TEXT,
    ADD COLUMN "instanceHeaders" TEXT;
CREATE INDEX "RestService_userId_definitionId_idx" ON "RestService"("userId", "definitionId");
ALTER TABLE "RestService" ADD CONSTRAINT "RestService_userId_definitionId_fkey"
    FOREIGN KEY ("userId", "definitionId") REFERENCES "RestApiDefinition"("userId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
