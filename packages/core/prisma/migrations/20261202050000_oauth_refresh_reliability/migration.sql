-- OC-04 / RN-OC-030: trava de refresh por instalação (compartilhada por api e mcp via banco).
ALTER TABLE "UpstreamOAuthToken" ADD COLUMN "refreshLockUntil" TIMESTAMP(3);

-- RN-OC-034: transições de status sem payload (só código do erro), para medir quedas e avisar o dono.
CREATE TABLE "InstallationStatusEvent" (
  "id" BIGSERIAL PRIMARY KEY,
  "installationId" TEXT NOT NULL REFERENCES "Installation"("id") ON DELETE CASCADE,
  "fromStatus" TEXT NOT NULL,
  "toStatus" TEXT NOT NULL,
  "code" VARCHAR(40),
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "InstallationStatusEvent_installationId_createdAt_idx" ON "InstallationStatusEvent"("installationId", "createdAt");
CREATE INDEX "InstallationStatusEvent_toStatus_notifiedAt_idx" ON "InstallationStatusEvent"("toStatus", "notifiedAt");

-- Trigger: cobre todos os pontos que mudam o status (api, mcp, jobs) sem alterar cada um.
-- O código é o prefixo estável do lastError sanitizado ("NEEDS_AUTH: ..."), nunca o texto.
CREATE FUNCTION plugway_installation_status_event() RETURNS trigger AS $$
BEGIN
  INSERT INTO "InstallationStatusEvent" ("installationId", "fromStatus", "toStatus", "code")
  VALUES (NEW."id", OLD."status"::text, NEW."status"::text,
          CASE WHEN NEW."lastError" ~ '^[A-Z_]{3,40}:' THEN substring(NEW."lastError" from '^([A-Z_]{3,40}):') END);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Installation_status_event"
AFTER UPDATE OF "status" ON "Installation"
FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
EXECUTE FUNCTION plugway_installation_status_event();
