-- Workers register for job orders (multi-service manpower): own staff and partners' people.
-- Additive only: one new table; nothing existing changes.
CREATE TABLE "Worker" (
    "id" UUID NOT NULL,
    "ref_id" TEXT,
    "name" TEXT NOT NULL,
    "trade" TEXT,
    "phone" TEXT,
    "nationality" TEXT,
    "iqama_number" TEXT,
    "iqama_expiry" TIMESTAMPTZ,
    "cost_per_hour" DECIMAL(10,2),
    "cost_per_day" DECIMAL(10,2),
    "providerId" UUID,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Worker_ref_id_key" ON "Worker"("ref_id");
CREATE INDEX "Worker_providerId_idx" ON "Worker"("providerId");
CREATE INDEX "Worker_deletedAt_idx" ON "Worker"("deletedAt");
CREATE INDEX "Worker_iqama_expiry_idx" ON "Worker"("iqama_expiry");

ALTER TABLE "Worker" ADD CONSTRAINT "Worker_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ThirdPartyProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
