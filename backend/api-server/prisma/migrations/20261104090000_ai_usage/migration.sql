-- One row per Gemini call and its cost (Settings → AI usage). Additive only.
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "feature" TEXT NOT NULL,
    "source" TEXT,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "tripId" UUID,
    "documentId" UUID,
    "userId" UUID,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ai_usage_createdAt_idx" ON "ai_usage"("createdAt");
CREATE INDEX "ai_usage_feature_createdAt_idx" ON "ai_usage"("feature", "createdAt");
CREATE INDEX "ai_usage_tripId_idx" ON "ai_usage"("tripId");

-- History: screenshot reads already saved their tokens on the screenshot
-- (Document.ai_extracted_json.read.tokens). Priced like services/aiUsage.ts.
INSERT INTO "ai_usage" ("id", "createdAt", "feature", "source", "model", "input_tokens", "output_tokens", "cost_usd", "tripId", "documentId")
SELECT
    gen_random_uuid(),
    d."createdAt",
    'screenshot_read',
    'upload',
    COALESCE(d."ai_extracted_json"->'read'->>'model', 'unknown'),
    COALESCE((d."ai_extracted_json"->'read'->'tokens'->>'in')::int, 0),
    COALESCE((d."ai_extracted_json"->'read'->'tokens'->>'out')::int, 0),
    (
        COALESCE((d."ai_extracted_json"->'read'->'tokens'->>'in')::numeric, 0) *
            CASE
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%pro%' THEN 1.25
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.5-flash-lite%' THEN 0.10
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.0-flash-lite%' OR d."ai_extracted_json"->'read'->>'model' ILIKE '%1.5-flash%' THEN 0.075
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.0-flash%' THEN 0.10
                ELSE 0.30
            END
      + COALESCE((d."ai_extracted_json"->'read'->'tokens'->>'out')::numeric, 0) *
            CASE
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%pro%' THEN 10.00
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.5-flash-lite%' THEN 0.40
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.0-flash-lite%' OR d."ai_extracted_json"->'read'->>'model' ILIKE '%1.5-flash%' THEN 0.30
                WHEN d."ai_extracted_json"->'read'->>'model' ILIKE '%2.0-flash%' THEN 0.40
                ELSE 2.50
            END
    ) / 1000000,
    CASE WHEN d."entity_type" = 'Trip' THEN d."entity_id" ELSE NULL END,
    d."id"
FROM "Document" d
WHERE d."ai_extracted_json" ? 'read'
  AND d."ai_extracted_json"->'read' ? 'tokens';
