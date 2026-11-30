-- Aditiva: adiciona autenticação gerenciada por serviço REST (OAuth 2.0 Client Credentials,
-- OAuth 2.0 Authorization Code e Custom Token Endpoint) e herança configurável por endpoint.
CREATE TYPE "RestServiceAuthType" AS ENUM ('none', 'oauth2_client_credentials', 'oauth2_authorization_code', 'custom_token');

ALTER TABLE "RestService"
  ADD COLUMN "authType" "RestServiceAuthType" NOT NULL DEFAULT 'none',
  ADD COLUMN "authConfig" TEXT,
  ADD COLUMN "authToken" TEXT,
  ADD COLUMN "authTokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "authStatus" TEXT NOT NULL DEFAULT 'idle',
  ADD COLUMN "authLastError" TEXT,
  ADD COLUMN "authUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "authCodeVerifier" TEXT;

ALTER TABLE "RestEndpoint"
  ADD COLUMN "useServiceAuth" BOOLEAN NOT NULL DEFAULT true;
