-- AlterTable
ALTER TABLE "JobOrderLine" ADD COLUMN     "serviceRateId" UUID;

-- CreateTable
CREATE TABLE "CustomerServiceRate" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "serviceTypeId" UUID NOT NULL,
    "rate_unit" "JobOrderRateUnit" NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "unit_cost" DECIMAL(12,2),
    "valid_from" DATE,
    "valid_to" DATE,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "CustomerServiceRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerServiceRate_customerId_serviceTypeId_idx" ON "CustomerServiceRate"("customerId", "serviceTypeId");

-- CreateIndex
CREATE INDEX "CustomerServiceRate_serviceTypeId_idx" ON "CustomerServiceRate"("serviceTypeId");

-- CreateIndex
CREATE INDEX "CustomerServiceRate_deletedAt_idx" ON "CustomerServiceRate"("deletedAt");

-- CreateIndex
CREATE INDEX "JobOrderLine_serviceRateId_idx" ON "JobOrderLine"("serviceRateId");

-- AddForeignKey
ALTER TABLE "JobOrderLine" ADD CONSTRAINT "JobOrderLine_serviceRateId_fkey" FOREIGN KEY ("serviceRateId") REFERENCES "CustomerServiceRate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceRate" ADD CONSTRAINT "CustomerServiceRate_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceRate" ADD CONSTRAINT "CustomerServiceRate_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "JobServiceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

