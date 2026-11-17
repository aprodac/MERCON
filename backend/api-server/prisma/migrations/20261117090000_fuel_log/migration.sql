-- Fuel log on expenses + the company diesel price (owner, 17 Nov). Fuel is
-- copied in by the office from the Petro app (no integration).
-- All new columns are nullable or defaulted: existing rows are untouched
-- (entered_via = 'web').

ALTER TABLE "Expense"
  ADD COLUMN "fuel_litres" DECIMAL(10,2),
  ADD COLUMN "fuel_price_per_litre" DECIMAL(10,3),
  ADD COLUMN "odometer_km" DOUBLE PRECISION,
  ADD COLUMN "station" TEXT,
  ADD COLUMN "receipt_url" TEXT,
  ADD COLUMN "entered_via" TEXT NOT NULL DEFAULT 'web';

ALTER TABLE "Settings"
  ADD COLUMN "fuelPricePerLitre" DECIMAL(10,3),
  ADD COLUMN "fuelPriceUpdatedAt" TIMESTAMPTZ,
  ADD COLUMN "fuelPriceUpdatedBy" UUID;
