-- Aditiva: adiciona transporte builtin (tools nativas do Plugway) e tabela RestEndpoint.
ALTER TYPE "Transport" ADD VALUE IF NOT EXISTS 'builtin';

CREATE TYPE "HttpMethod" AS ENUM ('GET', 'POST', 'PUT', 'PATCH', 'DELETE');

CREATE TABLE "RestEndpoint" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "method" "HttpMethod" NOT NULL DEFAULT 'GET',
    "url" TEXT NOT NULL,
    "headers" TEXT NOT NULL,
    "urlParams" JSONB NOT NULL DEFAULT '[]',
    "inputSchema" JSONB,
    "outputSchema" JSONB,
    "timeoutMs" INTEGER NOT NULL DEFAULT 30000,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestEndpoint_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestEndpoint_userId_slug_key" ON "RestEndpoint"("userId", "slug");
CREATE INDEX "RestEndpoint_userId_enabled_idx" ON "RestEndpoint"("userId", "enabled");

ALTER TABLE "RestEndpoint" ADD CONSTRAINT "RestEndpoint_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
