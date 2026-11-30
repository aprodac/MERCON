-- AlterTable
ALTER TABLE "JobOrderLine" ADD COLUMN     "serviceTypeId" UUID;

-- CreateTable
CREATE TABLE "JobService" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "JobOrderService" NOT NULL,
    "own_allowed" BOOLEAN NOT NULL DEFAULT true,
    "partner_allowed" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobServiceType" (
    "id" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "rate_unit" "JobOrderRateUnit",
    "planned_units" DECIMAL(10,2),
    "unit_price" DECIMAL(12,2),
    "unit_cost" DECIMAL(12,2),
    "fields" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobServiceType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobService_is_active_idx" ON "JobService"("is_active");

-- CreateIndex
CREATE INDEX "JobServiceType_serviceId_idx" ON "JobServiceType"("serviceId");

-- CreateIndex
CREATE INDEX "JobOrderLine_serviceTypeId_idx" ON "JobOrderLine"("serviceTypeId");

-- AddForeignKey
ALTER TABLE "JobOrderLine" ADD CONSTRAINT "JobOrderLine_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "JobServiceType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobServiceType" ADD CONSTRAINT "JobServiceType_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "JobService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

