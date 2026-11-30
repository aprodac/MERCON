-- Release ring per company (plan Phase 4).
ALTER TABLE "Client" ADD COLUMN "ring" TEXT NOT NULL DEFAULT 'general';
