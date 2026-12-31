-- CreateTable
CREATE TABLE "TruckHandover" (
    "id" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "afterTripId" UUID NOT NULL,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMPTZ,
    "cancelledAt" TIMESTAMPTZ,

    CONSTRAINT "TruckHandover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TruckHandover_vehicleId_idx" ON "TruckHandover"("vehicleId");

-- CreateIndex
CREATE INDEX "TruckHandover_driverId_idx" ON "TruckHandover"("driverId");

-- CreateIndex
CREATE INDEX "TruckHandover_afterTripId_idx" ON "TruckHandover"("afterTripId");

-- AddForeignKey
ALTER TABLE "TruckHandover" ADD CONSTRAINT "TruckHandover_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TruckHandover" ADD CONSTRAINT "TruckHandover_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TruckHandover" ADD CONSTRAINT "TruckHandover_afterTripId_fkey" FOREIGN KEY ("afterTripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

