-- Aditiva: cria tabela RestService (agrupamento de endpoints REST por serviço/app) e vincula RestEndpoint.serviceId.
CREATE TABLE "RestService" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "baseUrl" TEXT,
    "docsUrl" TEXT,
    "sourceFormat" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestService_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestService_userId_slug_key" ON "RestService"("userId", "slug");
CREATE UNIQUE INDEX "RestService_userId_id_key" ON "RestService"("userId", "id");
CREATE INDEX "RestService_userId_idx" ON "RestService"("userId");

ALTER TABLE "RestService" ADD CONSTRAINT "RestService_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RestEndpoint" ADD COLUMN "serviceId" TEXT;
CREATE INDEX "RestEndpoint_userId_serviceId_idx" ON "RestEndpoint"("userId", "serviceId");
ALTER TABLE "RestEndpoint" ADD CONSTRAINT "RestEndpoint_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "RestService"("id") ON DELETE SET NULL ON UPDATE CASCADE;
