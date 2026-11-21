-- Transit time data check (read only — changes nothing). Owner, 15 Nov.
-- The one transit-time rule (shared-types tripTransit) reads every leg from its loading's departure to
-- its last stop's arrival. Times saved on the wrong day (a "left" picked past midnight without moving
-- the date, TRP-0194: "left 13 Nov 23:20" for an arrival of 12 Nov 23:14) make a leg's time negative
-- or a stop's dwell more than a day, and the leg is then left out of the TT checks and reports.
-- Run it, read the list, and fix the times in the app (Edit times) — nothing here fixes them.
-- Last 60 days, trips not deleted.

-- 1 · A stop left before it was reached.
SELECT t.ref_id, s.stop_sequence, s.location_name, s.actual_arrival, s.actual_departure,
       'left before it arrived' AS problem
FROM "TripStop" s JOIN "Trip" t ON t.id = s."tripId"
WHERE s."deletedAt" IS NULL AND t."deletedAt" IS NULL
  AND t.planned_start > now() - interval '60 days'
  AND s.actual_arrival IS NOT NULL AND s.actual_departure IS NOT NULL
  AND s.actual_departure < s.actual_arrival - interval '1 minute'

UNION ALL

-- 2 · More than 20 hours at one stop (usually "left" on the next day by mistake). Duty trips excluded.
SELECT t.ref_id, s.stop_sequence, s.location_name, s.actual_arrival, s.actual_departure,
       'over 20 h at the stop' AS problem
FROM "TripStop" s JOIN "Trip" t ON t.id = s."tripId"
WHERE s."deletedAt" IS NULL AND t."deletedAt" IS NULL
  AND t.planned_start > now() - interval '60 days'
  AND coalesce(t.rate_category, '') !~* '(10|12)\s*h'
  AND s.actual_arrival IS NOT NULL AND s.actual_departure IS NOT NULL
  AND s.actual_departure > s.actual_arrival + interval '20 hours'

UNION ALL

-- 3 · Reached before the stop before it was left (times out of order along the route).
SELECT t.ref_id, s.stop_sequence, s.location_name, s.actual_arrival, prev.actual_departure,
       'reached before the stop before was left' AS problem
FROM "TripStop" s
JOIN "Trip" t ON t.id = s."tripId"
JOIN LATERAL (
  SELECT p.actual_departure FROM "TripStop" p
  WHERE p."tripId" = s."tripId" AND p."deletedAt" IS NULL AND p.stop_sequence < s.stop_sequence
    AND p.actual_departure IS NOT NULL
  ORDER BY p.stop_sequence DESC LIMIT 1
) prev ON true
WHERE s."deletedAt" IS NULL AND t."deletedAt" IS NULL
  AND t.planned_start > now() - interval '60 days'
  AND s.actual_arrival IS NOT NULL
  AND s.actual_arrival < prev.actual_departure - interval '1 minute'

UNION ALL

-- 4 · A leg whose last stop is planned before its loading (no TT can be read from it).
SELECT t.ref_id, last.stop_sequence, last.location_name, first.planned_arrival, last.planned_arrival,
       'leg planned to end before it starts' AS problem
FROM "Trip" t
JOIN LATERAL (
  SELECT DISTINCT coalesce(leg_index, 0) AS leg FROM "TripStop" x WHERE x."tripId" = t.id AND x."deletedAt" IS NULL
) legs ON true
JOIN LATERAL (
  SELECT f.planned_arrival FROM "TripStop" f WHERE f."tripId" = t.id AND f."deletedAt" IS NULL AND coalesce(f.leg_index, 0) = legs.leg
  ORDER BY f.stop_sequence ASC LIMIT 1
) first ON true
JOIN LATERAL (
  SELECT l.stop_sequence, l.location_name, l.planned_arrival FROM "TripStop" l WHERE l."tripId" = t.id AND l."deletedAt" IS NULL AND coalesce(l.leg_index, 0) = legs.leg
  ORDER BY l.stop_sequence DESC LIMIT 1
) last ON true
WHERE t."deletedAt" IS NULL AND t.planned_start > now() - interval '60 days'
  AND first.planned_arrival IS NOT NULL AND last.planned_arrival IS NOT NULL
  AND last.planned_arrival <= first.planned_arrival

ORDER BY 1, 2;
