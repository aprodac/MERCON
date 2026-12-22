-- Part of an extra charge that goes to the driver; the rest stays with the company.
ALTER TABLE "TripCharge" ADD COLUMN "driver_share" DECIMAL(12,2) NOT NULL DEFAULT 0;
