/**
 * Each monthly trip's number in its customer's set of the day (shared-types setNumbers): the
 * WhatsApp message for the third truck says "3.", not "1." again (voice note 23 Dec).
 */
import { prisma } from '../db';
import { setDayOf, setNumbers, shiftDay, type SetNumberTrip } from '@mercon/shared-types';
import { deploymentTz } from './tripDays';

const MONTHLY = { equals: 'monthly', mode: 'insensitive' } as const;

export async function setNumbersOf(tripIds: string[]): Promise<Map<string, number>> {
  if (!tripIds.length) return new Map();
  const select = { id: true, ref_id: true, customerId: true, planned_start: true, createdAt: true, set_day: true } as const;
  // The board's own rule: the trip's billing, else its quotation's.
  // Cancelled trips have no number: the set's list and count leave them out too.
  const monthly = { deletedAt: null, status: { not: 'Cancelled' as const }, OR: [{ operation_type: MONTHLY }, { operation_type: null, quotation: { operation_type: MONTHLY } }] };
  const asked = await prisma.trip.findMany({ where: { AND: [{ id: { in: tripIds } }, monthly] }, select });
  if (!asked.length) return new Map();

  const tz = await deploymentTz();
  const row = (t: (typeof asked)[number]): SetNumberTrip => ({
    id: t.id, ref_id: t.ref_id, customerId: t.customerId, createdAt: t.createdAt.toISOString(),
    planned_start: (t.planned_start ?? t.createdAt).toISOString(), set_day: t.set_day ? t.set_day.toISOString().slice(0, 10) : null,
  });
  // Every monthly trip of these customers around the asked days: a number needs the whole set.
  const span = new Map<string, { from: string; to: string }>();
  for (const t of asked) {
    const day = setDayOf({ ...row(t), date: '' }, tz);
    const s = span.get(t.customerId);
    span.set(t.customerId, { from: !s || day < s.from ? day : s.from, to: !s || day > s.to ? day : s.to });
  }
  const at = (day: string) => new Date(`${day}T00:00:00Z`);
  const mates = await prisma.trip.findMany({
    where: {
      AND: [monthly, {
        OR: [...span].map(([customerId, { from, to }]) => {
          // Wide enough for any time zone and the 06:00 cut-off; setNumbers sorts out the exact day.
          const window = { gte: at(shiftDay(from, -1)), lt: at(shiftDay(to, 3)) };
          return { customerId, OR: [{ set_day: { gte: at(from), lte: at(to) } }, { planned_start: window }, { planned_start: null, createdAt: window }] };
        }),
      }],
    },
    select,
  });
  const all = setNumbers(mates.map(row), tz);
  return new Map(asked.flatMap((t) => (all.has(t.id) ? [[t.id, all.get(t.id)!] as [string, number]] : [])));
}
