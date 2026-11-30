-- CreateEnum
CREATE TYPE "JobOrderRateUnit" AS ENUM ('Trip', 'Hour', 'Day', 'Job');

-- CreateEnum
CREATE TYPE "JobOrderWorkStatus" AS ENUM ('Planned', 'InProgress', 'Done', 'Cancelled');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JobOrderService" ADD VALUE 'Equipment';
ALTER TYPE "JobOrderService" ADD VALUE 'Manpower';

-- AlterTable
ALTER TABLE "JobOrderLine" ADD COLUMN     "planned_units" DECIMAL(10,2),
ADD COLUMN     "rate_unit" "JobOrderRateUnit" NOT NULL DEFAULT 'Trip',
ADD COLUMN     "resource_type" TEXT,
ADD COLUMN     "site_name" TEXT;

-- CreateTable
CREATE TABLE "JobOrderWork" (
    "id" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "work_no" INTEGER NOT NULL,
    "status" "JobOrderWorkStatus" NOT NULL DEFAULT 'Planned',
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "planned_start" TIMESTAMPTZ,
    "planned_end" TIMESTAMPTZ,
    "actual_start" TIMESTAMPTZ,
    "actual_end" TIMESTAMPTZ,
    "actual_units" DECIMAL(10,2),
    "resource_label" TEXT,
    "operator_name" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobOrderWork_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobOrderWork_lineId_idx" ON "JobOrderWork"("lineId");

-- CreateIndex
CREATE INDEX "JobOrderWork_status_idx" ON "JobOrderWork"("status");

-- CreateIndex
CREATE UNIQUE INDEX "JobOrderWork_lineId_work_no_key" ON "JobOrderWork"("lineId", "work_no");

-- AddForeignKey
ALTER TABLE "JobOrderWork" ADD CONSTRAINT "JobOrderWork_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "JobOrderLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

