/**
 * Customers' agreed rates for equipment and manpower types (Multi-service round 2, phase 2): which
 * one is in force on a day, and whether a new one would overlap one already there.
 */
import { prisma } from '../../db';

/** YYYY-MM-DD of a DATE column. */
export const dateOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Is `day` (YYYY-MM-DD) inside [from, to] (either end open)? */
export function inForce(r: { valid_from: Date | null; valid_to: Date | null; is_active: boolean }, day: string): boolean {
  if (!r.is_active) return false;
  const from = dateOf(r.valid_from);
  const to = dateOf(r.valid_to);
  return (!from || from <= day) && (!to || day <= to);
}

/** Do two date ranges (either end open) share a day? */
export function overlaps(a: { from: string | null; to: string | null }, b: { from: string | null; to: string | null }): boolean {
  return (!a.from || !b.to || a.from <= b.to) && (!b.from || !a.to || b.from <= a.to);
}

/** The best rate of each type for a customer on a day: in force, latest start first. Keyed by type id. */
export async function ratesInForce(customerId: string, day: string) {
  const rows = await prisma.customerServiceRate.findMany({
    where: { customerId, deletedAt: null, is_active: true },
    orderBy: [{ valid_from: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
  });
  const out = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (inForce(r, day) && !out.has(r.serviceTypeId)) out.set(r.serviceTypeId, r);
  return out;
}
