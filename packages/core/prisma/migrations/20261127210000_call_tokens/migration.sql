-- Aditiva: não muda colunas existentes.
ALTER TABLE "CallLog" ADD COLUMN "inputTokens" INTEGER;
ALTER TABLE "CallLog" ADD COLUMN "outputTokens" INTEGER;
ALTER TABLE "CallLog" ADD COLUMN "discovery" BOOLEAN NOT NULL DEFAULT false;
