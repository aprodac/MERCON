-- The truck's model (FTR, FSR, Dyna or typed) and model year; both optional (TestFlight 22 Dec).
ALTER TABLE "Vehicle" ADD COLUMN "model_name" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN "model_year" INTEGER;
