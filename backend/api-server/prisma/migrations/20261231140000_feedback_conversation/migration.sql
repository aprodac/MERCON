-- Feedback becomes a conversation, the sender confirms a fix, and errors that
-- happened just before sending come along. Additive; the single answers written
-- so far are copied in as the first message ("Feedback"."reply" itself stays).
-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "confirmed_at" TIMESTAMPTZ,
ADD COLUMN     "errors" JSONB;

-- CreateTable
CREATE TABLE "FeedbackMessage" (
    "id" UUID NOT NULL,
    "feedbackId" UUID NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "screenshots" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "event" TEXT,
    "from_team" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_by" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeedbackMessage_feedbackId_createdAt_idx" ON "FeedbackMessage"("feedbackId", "createdAt");

-- AddForeignKey
ALTER TABLE "FeedbackMessage" ADD CONSTRAINT "FeedbackMessage_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "FeedbackMessage" ("id", "feedbackId", "message", "from_team", "created_by", "createdAt")
SELECT gen_random_uuid(), "id", "reply", true, COALESCE("status_by", 'Linaul'), "updatedAt"
FROM "Feedback" WHERE "reply" IS NOT NULL AND "reply" <> '';
