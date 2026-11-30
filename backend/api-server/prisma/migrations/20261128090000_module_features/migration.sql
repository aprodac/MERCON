-- Module registry v2 (Linaul platform plan, Phase 1). Additive: two text-array columns on Settings.
-- disabledFeatures: switches inside modules that are off (empty = every feature on, as before).
-- knownModules: module keys this deployment has been offered (filled by the seed on its next run).
ALTER TABLE "Settings" ADD COLUMN "disabledFeatures" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Settings" ADD COLUMN "knownModules" TEXT[] DEFAULT ARRAY[]::TEXT[];
