-- E2-01: additive persistence foundation; never migrate legacy header values.
BEGIN;

CREATE TYPE "StoredValueKind" AS ENUM ('secret', 'variable');

-- Structural guard only. Canonical WHATWG origin and public-host policy are
-- enforced by E2-02/E3 before writing or consuming a secret.
CREATE FUNCTION stored_value_origins_valid(origins TEXT[]) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT cardinality(origins) BETWEEN 1 AND 50
     AND array_ndims(origins) = 1
     AND NOT EXISTS (
       SELECT 1 FROM unnest(origins) AS u(origin)
       WHERE origin IS NULL OR octet_length(origin) > 512
          OR origin !~ '^https://([a-z0-9]([a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(:[1-9][0-9]{0,4})?$'
          OR (CASE WHEN origin ~ ':[0-9]+$'
                   THEN substring(origin from ':([0-9]+)$')::numeric NOT BETWEEN 1 AND 65535
                        OR substring(origin from ':([0-9]+)$') = '443'
                   ELSE false END)
     )
     AND cardinality(origins) = (SELECT count(DISTINCT origin) FROM unnest(origins) AS u(origin))
$$;

CREATE TABLE "StoredValue" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "kind" "StoredValueKind" NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "ciphertext" TEXT,
    "value" TEXT,
    "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoredValue_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StoredValue_name_check" CHECK ("name" ~ '^[A-Z][A-Z0-9_]{0,63}$'),
    CONSTRAINT "StoredValue_revision_check" CHECK ("revision" > 0),
    CONSTRAINT "StoredValue_payload_check" CHECK (
      ("kind" = 'secret' AND "ciphertext" IS NOT NULL AND "value" IS NULL
       AND octet_length("ciphertext") <= 16384
       AND "ciphertext" ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$'
       AND "allowedOrigins" IS NOT NULL AND stored_value_origins_valid("allowedOrigins"))
      OR
      ("kind" = 'variable' AND "ciphertext" IS NULL AND "value" IS NOT NULL
       AND octet_length("value") <= 8192
       AND "allowedOrigins" IS NOT NULL AND cardinality("allowedOrigins") = 0)
    ),
    CONSTRAINT "StoredValue_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX "StoredValue_userId_name_key" ON "StoredValue"("userId", "name");
CREATE UNIQUE INDEX "StoredValue_userId_id_key" ON "StoredValue"("userId", "id");
CREATE INDEX "StoredValue_userId_kind_idx" ON "StoredValue"("userId", "kind");
CREATE UNIQUE INDEX "RestEndpoint_userId_id_key" ON "RestEndpoint"("userId", "id");

CREATE TABLE "RestEndpointStoredValueRef" (
    "userId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "storedValueId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RestEndpointStoredValueRef_pkey" PRIMARY KEY ("userId", "endpointId", "storedValueId"),
    CONSTRAINT "RestEndpointStoredValueRef_endpoint_fkey" FOREIGN KEY ("userId", "endpointId")
      REFERENCES "RestEndpoint"("userId", "id") ON DELETE CASCADE ON UPDATE NO ACTION,
    -- At commit: allow full account deletion cascades and atomic ref replacement,
    -- but reject deleting a still-referenced value. No silent unlinking.
    CONSTRAINT "RestEndpointStoredValueRef_value_fkey" FOREIGN KEY ("userId", "storedValueId")
      REFERENCES "StoredValue"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX "RestEndpointStoredValueRef_userId_storedValueId_idx" ON "RestEndpointStoredValueRef"("userId", "storedValueId");

CREATE FUNCTION stored_value_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."revision" <> 1 THEN
      RAISE EXCEPTION 'stored value initial revision must be 1' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."userId" IS DISTINCT FROM OLD."userId"
      OR NEW."name" IS DISTINCT FROM OLD."name" OR NEW."kind" IS DISTINCT FROM OLD."kind"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'stored value identity is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW."revision"::bigint <> OLD."revision"::bigint + 1 THEN
      RAISE EXCEPTION 'stored value revision must advance by one' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "StoredValue_identity_revision_guard"
BEFORE INSERT OR UPDATE ON "StoredValue" FOR EACH ROW EXECUTE FUNCTION stored_value_guard();

COMMIT;
