-- PERM-01, entrega 1: company automática. Só acrescenta: tabelas, colunas e gatilhos novos.
-- Nenhuma coluna existente muda; as colunas novas aceitam vazio para a versão anterior continuar gravando.
BEGIN;

-- Bloqueios da troca, tomados sem esperar. A versão anterior continua gravando durante a atualização, e suas transações
-- seguram linhas em ordens diferentes (excluir conta: Installation e depois User; excluir serviço: RestEndpoint e
-- depois RestService). Esperar um bloqueio com outros já em mãos pode fechar um ciclo e o PostgreSQL abortaria uma
-- transação antiga. Aqui a migração nunca espera: tenta todos de uma vez com NOWAIT, solta tudo se algum estiver
-- ocupado (o EXCEPTION desfaz o que a tentativa tomou) e tenta de novo, até 120 segundos. Sem ciclo possível,
-- escritas antigas em andamento terminam sozinhas e as novas esperam o COMMIT sem falhar.
-- "User" entra em EXCLUSIVE, e não em SHARE ROW EXCLUSIVE, porque só EXCLUSIVE conflita com o ROW SHARE que
-- SELECT ... FOR UPDATE e as checagens de chave estrangeira tomam: sem isso a fila de importação de skills, que trava
-- a linha da conta e só depois lê SkillPackage, ficaria presa entre essa linha e o ACCESS EXCLUSIVE da migração.
-- Depois dos bloqueios nenhuma conta nasce entre o preenchimento e a criação dos gatilhos.
DO $plugway_cutover$
DECLARE
  deadline TIMESTAMPTZ := clock_timestamp() + interval '120 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE "User" IN EXCLUSIVE MODE NOWAIT;
      LOCK TABLE "Installation", "AccessGrant", "RestService", "RestEndpoint", "StoredValue", "SkillPackage", "RestApiDefinition" IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > deadline THEN
        RAISE EXCEPTION 'Não foi possível bloquear as tabelas em 120 segundos: há transações antigas abertas' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
END
$plugway_cutover$;

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('allowed', 'denied');

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "permissionVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- "companyId" fica sem chave estrangeira de propósito: excluir a company (ou a conta) não apaga a auditoria.
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" VARCHAR(64) NOT NULL,
    "targetType" VARCHAR(32) NOT NULL,
    "targetId" VARCHAR(64),
    "outcome" "AuditOutcome" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Company" ADD CONSTRAINT "Company_name_check" CHECK (length(btrim("name")) > 0);

-- AlterTable
ALTER TABLE "Installation" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "AccessGrant" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "RestService" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "RestEndpoint" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "StoredValue" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "SkillPackage" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "RestApiDefinition" ADD COLUMN     "companyId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Company_ownerId_key" ON "Company"("ownerId");

-- Alvo da chave estrangeira composta dos recursos: o par (dono, company) só existe se a company é desse dono.
CREATE UNIQUE INDEX "Company_ownerId_id_key" ON "Company"("ownerId", "id");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_createdAt_idx" ON "AuditLog"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "Installation_companyId_idx" ON "Installation"("companyId");

-- CreateIndex
CREATE INDEX "AccessGrant_companyId_idx" ON "AccessGrant"("companyId");

-- CreateIndex
CREATE INDEX "RestService_companyId_idx" ON "RestService"("companyId");

-- CreateIndex
CREATE INDEX "RestEndpoint_companyId_idx" ON "RestEndpoint"("companyId");

-- CreateIndex
CREATE INDEX "StoredValue_companyId_idx" ON "StoredValue"("companyId");

-- CreateIndex
CREATE INDEX "SkillPackage_companyId_idx" ON "SkillPackage"("companyId");

-- CreateIndex
CREATE INDEX "RestApiDefinition_companyId_idx" ON "RestApiDefinition"("companyId");

-- AddForeignKey
-- Chave composta (dono, company) -> (ownerId, id): um recurso só aponta para a company do seu próprio dono, então o
-- banco impede por construção o vínculo que diverge do dono, inclusive quando o dono da company muda em outra
-- transação (NO ACTION: mudar o ownerId de uma company que ainda tem recursos é recusado). Com companyId vazio a
-- chave não checa (MATCH SIMPLE); o gatilho abaixo o preenche antes. Apagar a company apaga os recursos dela.
ALTER TABLE "Installation" ADD CONSTRAINT "Installation_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "AccessGrant" ADD CONSTRAINT "AccessGrant_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "RestService" ADD CONSTRAINT "RestService_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "RestEndpoint" ADD CONSTRAINT "RestEndpoint_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "StoredValue" ADD CONSTRAINT "StoredValue_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "SkillPackage" ADD CONSTRAINT "SkillPackage_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "RestApiDefinition" ADD CONSTRAINT "RestApiDefinition_company_owner_fkey" FOREIGN KEY ("userId", "companyId") REFERENCES "Company"("ownerId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Uma company para cada conta existente (nome inicial: "Company de <nome>", no máximo 80 caracteres).
INSERT INTO "Company" ("id", "ownerId", "name", "updatedAt")
SELECT gen_random_uuid()::text, u."id", left(btrim('Company de ' || u."name"), 80), CURRENT_TIMESTAMP FROM "User" u;

-- Cada recurso passa para a company do seu dono. StoredValue tem uma trava que exige avanço de revisão
-- em todo UPDATE; ela é desligada só aqui, dentro desta transação, porque o preenchimento não altera nenhuma coluna antiga.
ALTER TABLE "StoredValue" DISABLE TRIGGER "StoredValue_identity_revision_guard";
UPDATE "Installation" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "RestService" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "RestEndpoint" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "SkillPackage" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "StoredValue" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "AccessGrant" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
UPDATE "RestApiDefinition" r SET "companyId" = c."id" FROM "Company" c WHERE c."ownerId" = r."userId";
ALTER TABLE "StoredValue" ENABLE TRIGGER "StoredValue_identity_revision_guard";

-- Conta nova: a company nasce na mesma transação. Se ela falha, a conta não é criada, por qualquer caminho de criação.
CREATE FUNCTION plugway_company_for_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "Company" ("id", "ownerId", "name", "updatedAt")
  VALUES (gen_random_uuid()::text, NEW."id", left(btrim('Company de ' || NEW."name"), 80), CURRENT_TIMESTAMP);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "User_company" AFTER INSERT ON "User"
FOR EACH ROW EXECUTE FUNCTION plugway_company_for_user();

-- Todo recurso pertence à company do seu dono. A versão anterior grava sem companyId e o gatilho preenche com a company
-- do dono (é o que a mantém funcionando sobre o banco migrado); a chave estrangeira composta confere o par depois.
-- Este gatilho só lê: travar a conta aqui, antes de o INSERT passar pelos índices únicos, a deixaria travada durante a espera
-- por outra transação (a exclusão de conta apaga as instalações antes da conta e fecharia um deadlock).
CREATE FUNCTION plugway_resource_company() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."companyId" IS NULL THEN
    SELECT c."id" INTO NEW."companyId" FROM "Company" c WHERE c."ownerId" = NEW."userId";
    IF NEW."companyId" IS NULL THEN
      RAISE EXCEPTION 'A conta % não tem company', NEW."userId" USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- A conta é travada antes da company, a mesma ordem da exclusão de conta (conta, depois a company em cascata). Os gatilhos
-- AFTER de uma linha disparam em ordem alfabética: o nome começa com "A_" para vir antes dos "RI_ConstraintTrigger_*" das
-- chaves estrangeiras, que travam a company e a conta na ordem dos seus nomes.
CREATE FUNCTION plugway_lock_resource_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "User" u WHERE u."id" = NEW."userId" FOR KEY SHARE;
  RETURN NULL;
END;
$$;

-- Cada conta termina a transação com exatamente uma company (o índice único em ownerId garante o "no máximo uma").
CREATE FUNCTION plugway_user_has_company() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  checked_user TEXT;
BEGIN
  IF TG_TABLE_NAME = 'User' THEN
    checked_user := NEW."id";
  ELSE
    checked_user := OLD."ownerId";
  END IF;
  IF EXISTS (SELECT 1 FROM "User" u WHERE u."id" = checked_user)
     AND NOT EXISTS (SELECT 1 FROM "Company" c WHERE c."ownerId" = checked_user) THEN
    RAISE EXCEPTION 'A conta % ficaria sem company', checked_user USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "User_has_company" AFTER INSERT ON "User"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION plugway_user_has_company();

CREATE CONSTRAINT TRIGGER "Company_keeps_owner_company" AFTER DELETE OR UPDATE OF "ownerId" ON "Company"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION plugway_user_has_company();

CREATE TRIGGER "Installation_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "Installation"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "Installation"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "RestService_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "RestService"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "RestService"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "RestEndpoint_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "RestEndpoint"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "RestEndpoint"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "SkillPackage_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "SkillPackage"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "SkillPackage"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "StoredValue_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "StoredValue"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "StoredValue"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "AccessGrant_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "AccessGrant"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "AccessGrant"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

CREATE TRIGGER "RestApiDefinition_company" BEFORE INSERT OR UPDATE OF "userId", "companyId" ON "RestApiDefinition"
FOR EACH ROW EXECUTE FUNCTION plugway_resource_company();

CREATE TRIGGER "A_lock_owner" AFTER INSERT OR UPDATE OF "userId", "companyId" ON "RestApiDefinition"
FOR EACH ROW EXECUTE FUNCTION plugway_lock_resource_owner();

COMMIT;
