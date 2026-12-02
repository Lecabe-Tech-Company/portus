-- OC-02 / RN-OC-010: guias de configuração e de uso e vídeo por conector (versionados com o template).
ALTER TABLE "Template" ADD COLUMN "setupGuide" TEXT;
ALTER TABLE "Template" ADD COLUMN "usageGuide" TEXT;
ALTER TABLE "Template" ADD COLUMN "videoUrl" TEXT;
