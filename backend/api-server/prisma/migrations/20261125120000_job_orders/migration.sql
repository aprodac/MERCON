-- CreateEnum
CREATE TYPE "JobOrderStatus" AS ENUM ('Draft', 'Confirmed', 'Cancelled');

-- CreateEnum
CREATE TYPE "JobOrderService" AS ENUM ('Transport');

-- CreateEnum
CREATE TYPE "JobOrderFulfilment" AS ENUM ('OwnFleet', 'ThirdParty');

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "jobOrderLineId" UUID;

-- CreateTable
CREATE TABLE "JobOrder" (
    "id" UUID NOT NULL,
    "ref_id" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "requested_by" TEXT,
    "division" TEXT,
    "customer_reference" TEXT,
    "order_date" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "needed_by" TIMESTAMPTZ,
    "status" "JobOrderStatus" NOT NULL DEFAULT 'Draft',
    "notes" TEXT,
    "confirmed_at" TIMESTAMPTZ,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "JobOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobOrderLine" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "service" "JobOrderService" NOT NULL DEFAULT 'Transport',
    "quotationId" UUID,
    "vehicle_type" TEXT,
    "line_type" TEXT,
    "billing_type" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(12,2),
    "driver_payout" DECIMAL(12,2),
    "fulfilment" "JobOrderFulfilment" NOT NULL DEFAULT 'OwnFleet',
    "providerId" UUID,
    "unit_cost" DECIMAL(12,2),
    "planned_start" TIMESTAMPTZ,
    "interval_hours" INTEGER NOT NULL DEFAULT 0,
    "duration_hours" DOUBLE PRECISION,
    "stops" JSONB,
    "specs" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobOrder_ref_id_key" ON "JobOrder"("ref_id");

-- CreateIndex
CREATE INDEX "JobOrder_customerId_idx" ON "JobOrder"("customerId");

-- CreateIndex
CREATE INDEX "JobOrder_status_idx" ON "JobOrder"("status");

-- CreateIndex
CREATE INDEX "JobOrder_order_date_idx" ON "JobOrder"("order_date");

-- CreateIndex
CREATE INDEX "JobOrder_deletedAt_idx" ON "JobOrder"("deletedAt");

-- CreateIndex
CREATE INDEX "JobOrderLine_orderId_idx" ON "JobOrderLine"("orderId");

-- CreateIndex
CREATE INDEX "JobOrderLine_quotationId_idx" ON "JobOrderLine"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "JobOrderLine_orderId_line_no_key" ON "JobOrderLine"("orderId", "line_no");

-- CreateIndex
CREATE INDEX "Trip_jobOrderLineId_idx" ON "Trip"("jobOrderLineId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_jobOrderLineId_fkey" FOREIGN KEY ("jobOrderLineId") REFERENCES "JobOrderLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrder" ADD CONSTRAINT "JobOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderLine" ADD CONSTRAINT "JobOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "JobOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderLine" ADD CONSTRAINT "JobOrderLine_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderLine" ADD CONSTRAINT "JobOrderLine_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ThirdPartyProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

