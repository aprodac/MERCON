-- A fuel entry can cover a date range (the petrol pump's totals for, say, the 1st to the 10th).
-- The range ends at expense_date; null = a single fill.
ALTER TABLE "Expense" ADD COLUMN "fuel_period_start" TIMESTAMPTZ;
