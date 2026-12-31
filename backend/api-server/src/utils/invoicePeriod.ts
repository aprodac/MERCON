import { prisma } from '../db';
import { deploymentTimezone } from '../services/sameDayTrips';

/** The trips an invoice bills: first and last loading day (YYYY-MM-DD) and how many. */
export interface InvoicePeriod {
  trips_from: string | null;
  trips_to: string | null;
  trip_count: number;
}

export const NO_TRIPS: InvoicePeriod = { trips_from: null, trips_to: null, trip_count: 0 };

/**
 * The days each invoice covers, from the trips on its lines (drafts too). A trip counts on the day it
 * loaded, as on the printed invoice and in Bill a month. Invoices without trips are not in the map.
 */
export async function invoicePeriods(invoiceIds: string[]): Promise<Map<string, InvoicePeriod>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; first: Date | null; last: Date | null; trips: number }[]>`
    SELECT l."invoiceId"::text AS id,
           MIN(COALESCE(t.actual_start, t.planned_start)) AS first,
           MAX(COALESCE(t.actual_start, t.planned_start)) AS last,
           COUNT(DISTINCT t.id)::int AS trips
    FROM "InvoiceLine" l
    JOIN "Trip" t ON t.id = l."tripId"
    WHERE l."invoiceId" = ANY(${invoiceIds}::uuid[])
    GROUP BY l."invoiceId"
  `;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: await deploymentTimezone() });
  const day = (d: Date | null) => (d ? fmt.format(new Date(d)) : null);
  return new Map(rows.map((r) => [r.id, { trips_from: day(r.first), trips_to: day(r.last), trip_count: r.trips }]));
}
