-- A training video can exist in more languages: each one is its own row pointing at the original.
ALTER TABLE "LearningVideo" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en';
ALTER TABLE "LearningVideo" ADD COLUMN "translation_of" UUID;
CREATE INDEX "LearningVideo_translation_of_idx" ON "LearningVideo"("translation_of");
ALTER TABLE "LearningVideo" ADD CONSTRAINT "LearningVideo_translation_of_fkey" FOREIGN KEY ("translation_of") REFERENCES "LearningVideo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
