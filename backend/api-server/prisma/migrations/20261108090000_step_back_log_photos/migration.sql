-- Data repair, no schema change (TestFlight 8 Nov, TRP-0182).
-- "Take back" with "move photos" overwrote a driver screenshot's
-- ai_extracted_json.operation ('log' → 'pickup' / 'delivery' / ...), so the
-- screenshot dropped out of "Driver's screenshots" and could no longer be
-- checked. The step-back service now keeps 'log'; this puts it back on the
-- screenshots it already moved (they still carry their log_entry id) and marks
-- them to be checked again on their new stop.
UPDATE "Document"
SET "ai_extracted_json" = jsonb_set("ai_extracted_json", '{operation}', '"log"'),
    "status" = 'PendingReview'
WHERE "entity_type" = 'Trip'
  AND "deletedAt" IS NULL
  AND "ai_extracted_json" ? 'moved_by_step_back'
  AND jsonb_typeof("ai_extracted_json"->'log_entry') = 'string'
  AND COALESCE("ai_extracted_json"->>'operation', '') <> 'log';
