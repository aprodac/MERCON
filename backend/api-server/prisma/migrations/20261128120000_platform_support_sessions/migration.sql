-- Linaul platform support sessions (plan Phase 2). Additive: one new table.
CREATE TABLE "PlatformSupportSession" (
    "id" UUID NOT NULL,
    "staff_name" TEXT NOT NULL,
    "staff_email" TEXT,
    "reason" TEXT NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "login_token_hash" TEXT,
    "login_expires_at" TIMESTAMPTZ,
    "signed_in_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "ended_by" TEXT,
    "ended_by_user_id" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformSupportSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformSupportSession_login_token_hash_key" ON "PlatformSupportSession"("login_token_hash");
CREATE INDEX "PlatformSupportSession_createdAt_idx" ON "PlatformSupportSession"("createdAt");
