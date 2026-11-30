-- E1-02: default seguro para endpoints novos e legados; não alterar ciphertext.
CREATE TYPE "RestResponsePolicy" AS ENUM ('metadata_only', 'redacted_body');
ALTER TABLE "RestEndpoint" ADD COLUMN "responsePolicy" "RestResponsePolicy" NOT NULL DEFAULT 'metadata_only';
