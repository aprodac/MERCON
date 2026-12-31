-- Feedback from the web dashboard. Additive: one new table.
-- CreateTable
CREATE TABLE "Feedback" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "message" TEXT NOT NULL,
    "screenshots" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "page_path" TEXT,
    "page_title" TEXT,
    "browser" TEXT,
    "screen_size" TEXT,
    "created_by_id" UUID,
    "created_by" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "reply" TEXT,
    "status_by" TEXT,
    "acknowledged_at" TIMESTAMPTZ,
    "fixed_at" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_number_key" ON "Feedback"("number");

-- CreateIndex
CREATE INDEX "Feedback_status_createdAt_idx" ON "Feedback"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_createdAt_idx" ON "Feedback"("createdAt");

