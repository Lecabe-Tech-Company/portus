-- Aditiva: permite restringir quais endpoints REST uma credencial pode descobrir e executar no MCP builtin.
ALTER TABLE "AccessGrantInstallation" ADD COLUMN "allowedEndpoints" JSONB;
