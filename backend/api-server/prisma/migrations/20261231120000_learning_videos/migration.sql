-- Training videos (Help panel and Learning page). Additive: two new tables.
-- CreateTable
CREATE TABLE "LearningVideo" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "app" TEXT NOT NULL DEFAULT 'web',
    "pages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "steps" JSONB NOT NULL DEFAULT '[]',
    "video_url" TEXT NOT NULL,
    "thumbnail_url" TEXT,
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "LearningVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningWatch" (
    "video_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "watched_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningWatch_pkey" PRIMARY KEY ("video_id","user_id")
);

-- CreateIndex
CREATE INDEX "LearningWatch_user_id_idx" ON "LearningWatch"("user_id");

-- AddForeignKey
ALTER TABLE "LearningWatch" ADD CONSTRAINT "LearningWatch_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "LearningVideo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
