-- Monthly quotation lines: trucks taken and trips one truck does a month.
-- Both nullable: existing quotations keep 1 truck and 30 trips (their numbers do not change).
ALTER TABLE "Quotation" ADD COLUMN "trucks_committed" INTEGER;
ALTER TABLE "Quotation" ADD COLUMN "trips_per_truck_month" INTEGER;
