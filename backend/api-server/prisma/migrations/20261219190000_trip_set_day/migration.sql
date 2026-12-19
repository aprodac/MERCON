-- Monthly set day chosen by the office for a trip (Monthly sets: "move to yesterday's set").
-- Nullable: every existing trip stays automatic (loads before 06:00 count to the day before).
ALTER TABLE "Trip" ADD COLUMN "set_day" DATE;
