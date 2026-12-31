-- Feedback that comes from TestFlight keeps its id there, so it is only ever added once. Additive.
ALTER TABLE "Feedback" ADD COLUMN "external_id" TEXT;
CREATE UNIQUE INDEX "Feedback_external_id_key" ON "Feedback"("external_id");
