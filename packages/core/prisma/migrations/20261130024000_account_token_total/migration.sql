-- RN-14: backfill e ativação atômicos. Bloqueia alterações em CallLog
-- durante a migração para que nenhuma inserção fique fora do acumulador.
BEGIN;
LOCK TABLE "CallLog" IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE "AccountTokenTotal" (
    "userId" TEXT NOT NULL,
    "inputTokens" BIGINT NOT NULL DEFAULT 0,
    "outputTokens" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "AccountTokenTotal_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "AccountTokenTotal_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "AccountTokenTotal" ("userId", "inputTokens", "outputTokens")
SELECT l."userId",
       SUM(COALESCE(l."inputTokens"::bigint, (l."requestBytes"::bigint + 3) / 4)),
       SUM(COALESCE(l."outputTokens"::bigint, (l."responseBytes"::bigint + 3) / 4))
FROM "CallLog" l
JOIN "User" u ON u."id" = l."userId"
GROUP BY l."userId";

CREATE FUNCTION "accumulateAccountTokens"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- O log não possui FK para User. Ignora chamadas tardias de contas
    -- já excluídas, sem recriar o agregado. O lock protege contra exclusão concorrente.
    PERFORM 1 FROM "User" WHERE "id" = NEW."userId" FOR KEY SHARE;
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    INSERT INTO "AccountTokenTotal" ("userId", "inputTokens", "outputTokens")
    VALUES (NEW."userId",
            COALESCE(NEW."inputTokens"::bigint, (NEW."requestBytes"::bigint + 3) / 4),
            COALESCE(NEW."outputTokens"::bigint, (NEW."responseBytes"::bigint + 3) / 4))
    ON CONFLICT ("userId") DO UPDATE
    SET "inputTokens" = "AccountTokenTotal"."inputTokens" + EXCLUDED."inputTokens",
        "outputTokens" = "AccountTokenTotal"."outputTokens" + EXCLUDED."outputTokens";
    RETURN NEW;
END;
$$;

CREATE TRIGGER "CallLog_accumulateAccountTokens"
AFTER INSERT ON "CallLog"
FOR EACH ROW EXECUTE FUNCTION "accumulateAccountTokens"();

COMMIT;
