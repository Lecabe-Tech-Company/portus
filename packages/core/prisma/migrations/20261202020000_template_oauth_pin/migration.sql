-- OC-01 / RN-OC-001: servidor de autorização fixado para o app OAuth do template.
ALTER TABLE "Template" ADD COLUMN "oauthIssuer" TEXT;
ALTER TABLE "Template" ADD COLUMN "oauthAuthorizationEndpoint" TEXT;
ALTER TABLE "Template" ADD COLUMN "oauthTokenEndpoint" TEXT;
