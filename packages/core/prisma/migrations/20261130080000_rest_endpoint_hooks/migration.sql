-- Add optional pre/post execution hooks JSON column to RestEndpoint
ALTER TABLE "RestEndpoint" ADD COLUMN "hooks" JSONB NOT NULL DEFAULT '{"pre":[],"post":[]}';
