-- Executar em banco de teste após prisma migrate deploy:
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/core/prisma/tests/account-token-total.sql
-- Todos os dados são revertidos ao final.
BEGIN;
DO $$
DECLARE
  a text := 'token-total-test-a-' || txid_current();
  b text := 'token-total-test-b-' || txid_current();
  i bigint;
  o bigint;
BEGIN
  INSERT INTO "User" ("id", "email", "name", "passwordHash", "updatedAt")
  VALUES (a, a || '@example.invalid', 'Test A', 'test-only', CURRENT_TIMESTAMP),
         (b, b || '@example.invalid', 'Test B', 'test-only', CURRENT_TIMESTAMP);
  IF EXISTS (SELECT 1 FROM "AccountTokenTotal" WHERE "userId" IN (a,b)) THEN
    RAISE EXCEPTION 'Conta nova deve começar sem agregado';
  END IF;

  INSERT INTO "CallLog" ("id", "userId", "mcp", "tool", "status", "durationMs", "requestBytes", "responseBytes", "inputTokens", "outputTokens", "discovery")
  VALUES (a || '-1', a, '*', 'list_mcp_tools', 'ok', 1, 100, 100, 10, 20, true),
         (a || '-2', a, 'rest', 'call_mcp_tool', 'tool_error', 1, 5, 9, NULL, NULL, false),
         (a || '-3', a, 'rest', 'call_mcp_tool', 'ok', 1, 40, 40, 0, NULL, false),
         (b || '-1', b, 'rest', 'call_mcp_tool', 'ok', 1, 0, 0, 100, 200, false);
  SELECT "inputTokens", "outputTokens" INTO i,o FROM "AccountTokenTotal" WHERE "userId" = a;
  IF i IS DISTINCT FROM 12 OR o IS DISTINCT FROM 33 THEN RAISE EXCEPTION 'Total A incorreto: %, %', i,o; END IF;
  SELECT "inputTokens", "outputTokens" INTO i,o FROM "AccountTokenTotal" WHERE "userId" = b;
  IF i IS DISTINCT FROM 100 OR o IS DISTINCT FROM 200 THEN RAISE EXCEPTION 'Total B incorreto: %, %', i,o; END IF;

  DELETE FROM "CallLog" WHERE "userId" = a;
  SELECT "inputTokens", "outputTokens" INTO i,o FROM "AccountTokenTotal" WHERE "userId" = a;
  IF i IS DISTINCT FROM 12 OR o IS DISTINCT FROM 33 THEN RAISE EXCEPTION 'Purge alterou o total'; END IF;

  DELETE FROM "User" WHERE "id" = a;
  IF EXISTS (SELECT 1 FROM "AccountTokenTotal" WHERE "userId" = a) THEN
    RAISE EXCEPTION 'Exclusão não removeu o acumulado';
  END IF;
  INSERT INTO "CallLog" ("id", "userId", "mcp", "tool", "status", "durationMs", "requestBytes", "responseBytes")
  VALUES (a || '-late', a, 'rest', 'call_mcp_tool', 'ok', 1, 5, 5);
  IF EXISTS (SELECT 1 FROM "AccountTokenTotal" WHERE "userId" = a) THEN
    RAISE EXCEPTION 'Chamada tardia recriou o acumulado';
  END IF;
END $$;
ROLLBACK;
