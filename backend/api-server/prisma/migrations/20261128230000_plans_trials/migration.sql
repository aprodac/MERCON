-- Linaul plan and trial, set by the Linaul Control Center. Additive: existing companies keep
-- full access with no limits (all new columns empty / 'full').
ALTER TABLE "Settings" ADD COLUMN "planKey" TEXT;
ALTER TABLE "Settings" ADD COLUMN "limitDrivers" INTEGER;
ALTER TABLE "Settings" ADD COLUMN "limitUsers" INTEGER;
ALTER TABLE "Settings" ADD COLUMN "trialEndsAt" TIMESTAMPTZ;
ALTER TABLE "Settings" ADD COLUMN "accessMode" TEXT NOT NULL DEFAULT 'full';
