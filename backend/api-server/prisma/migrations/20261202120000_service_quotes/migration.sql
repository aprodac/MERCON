-- CreateEnum
CREATE TYPE "ServiceQuoteStatus" AS ENUM ('Draft', 'Sent', 'Accepted', 'Rejected');

-- CreateTable
CREATE TABLE "ServiceQuote" (
    "id" UUID NOT NULL,
    "ref_id" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "ServiceQuoteStatus" NOT NULL DEFAULT 'Draft',
    "quote_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_until" DATE,
    "subject" TEXT,
    "contact_name" TEXT,
    "notes" TEXT,
    "terms" TEXT,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 15,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ,
    "accepted_at" TIMESTAMPTZ,
    "rejected_at" TIMESTAMPTZ,
    "reject_reason" TEXT,
    "orderId" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "ServiceQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceQuoteLine" (
    "id" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "service" "JobOrderService" NOT NULL,
    "serviceTypeId" UUID,
    "spec_values" JSONB,
    "serviceRateId" UUID,
    "quotationId" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "rate_unit" "JobOrderRateUnit" NOT NULL,
    "planned_units" DECIMAL(10,2),
    "unit_price" DECIMAL(12,2) NOT NULL,
    "unit_cost" DECIMAL(12,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "fulfilment" "JobOrderFulfilment" NOT NULL DEFAULT 'OwnFleet',
    "site_name" TEXT,
    "origin_location_id" UUID,
    "destination_location_id" UUID,
    "vehicle_type" TEXT,
    "planned_start" TIMESTAMPTZ,
    "notes" TEXT,

    CONSTRAINT "ServiceQuoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceQuote_ref_id_key" ON "ServiceQuote"("ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceQuote_orderId_key" ON "ServiceQuote"("orderId");

-- CreateIndex
CREATE INDEX "ServiceQuote_customerId_idx" ON "ServiceQuote"("customerId");

-- CreateIndex
CREATE INDEX "ServiceQuote_status_idx" ON "ServiceQuote"("status");

-- CreateIndex
CREATE INDEX "ServiceQuote_deletedAt_idx" ON "ServiceQuote"("deletedAt");

-- CreateIndex
CREATE INDEX "ServiceQuoteLine_quoteId_idx" ON "ServiceQuoteLine"("quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceQuoteLine_quoteId_line_no_key" ON "ServiceQuoteLine"("quoteId", "line_no");

-- AddForeignKey
ALTER TABLE "ServiceQuote" ADD CONSTRAINT "ServiceQuote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceQuote" ADD CONSTRAINT "ServiceQuote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "JobOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceQuoteLine" ADD CONSTRAINT "ServiceQuoteLine_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "ServiceQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

