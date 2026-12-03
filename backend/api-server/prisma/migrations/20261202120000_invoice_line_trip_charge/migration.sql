-- Invoice lines can bill a trip's extra charges (waiting, labour, extra stop…): each such line
-- points at the TripCharge it bills. Additive and nullable; existing lines stay as they are.
ALTER TABLE "InvoiceLine" ADD COLUMN "tripChargeId" UUID;

CREATE INDEX "InvoiceLine_tripChargeId_idx" ON "InvoiceLine"("tripChargeId");

ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_tripChargeId_fkey" FOREIGN KEY ("tripChargeId") REFERENCES "TripCharge"("id") ON DELETE SET NULL ON UPDATE CASCADE;
