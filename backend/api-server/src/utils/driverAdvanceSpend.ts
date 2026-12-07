/**
 * Expenses the driver paid on the road, for the driver's trip kanakku.
 *
 * An expense can say who paid it:
 *   - the office (bank / cash account), as before;
 *   - the driver, out of a cash advance they were given (`advanceId`): the expense is Paid, posts
 *     Dr expense / Cr employee advances, and the amount counts as used on that advance, so Driver
 *     Pay only recovers what is really left with the driver;
 *   - the driver, from their own money (`paid_by_driver`, no advance, status Pending): the company
 *     owes it back to the driver.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { moveAdvance } from './advanceSettle';

type Tx = Prisma.TransactionClient;

export interface DriverPayInput {
  paid_by_driver?: boolean | null;
  advance_id?: string | null;
}

export type DriverPayResult =
  | { ok: true; paid_by_driver: boolean; advanceId: string | null; forceStatus: 'Paid' | null }
  | { ok: false; message: string };

/** Checks "paid from the driver's advance" against the expense's driver. */
export async function resolveDriverPay(input: DriverPayInput, driverId: string | null, db: Tx | typeof prisma = prisma): Promise<DriverPayResult> {
  const advanceId = input.advance_id || null;
  if (!advanceId) return { ok: true, paid_by_driver: Boolean(input.paid_by_driver), advanceId: null, forceStatus: null };
  const a = await db.advance.findUnique({ where: { id: advanceId }, select: { party_type: true, direction: true, party_id: true, status: true } });
  if (!a || a.party_type !== 'Employee' || a.direction !== 'Paid') return { ok: false, message: 'Choose a cash advance given to the driver.' };
  if (a.status === 'Void') return { ok: false, message: 'That advance was voided.' };
  if (!driverId) return { ok: false, message: 'Link the expense to a trip or driver to pay it from a driver advance.' };
  if (a.party_id !== driverId) return { ok: false, message: "That advance was given to another driver, not this expense's driver." };
  return { ok: true, paid_by_driver: true, advanceId, forceStatus: 'Paid' };
}

export interface AdvanceSpend {
  advanceId: string | null;
  amount: number | Prisma.Decimal;
  status: string;
}

const counts = (s: AdvanceSpend | null): s is AdvanceSpend & { advanceId: string } => Boolean(s && s.advanceId && s.status === 'Paid');

/**
 * Moves the advances' used amount from what the expense drew `before` to what it draws `after`
 * (null = no expense). Throws AccountingError when the advance doesn't have enough left.
 */
export async function moveAdvanceSpend(tx: Tx, before: AdvanceSpend | null, after: AdvanceSpend | null): Promise<void> {
  const b = counts(before) ? before : null;
  const a = counts(after) ? after : null;
  if (b && a && b.advanceId === a.advanceId) {
    const delta = Math.round((Number(a.amount) - Number(b.amount)) * 100) / 100;
    if (Math.abs(delta) >= 0.005) await moveAdvance(tx, a.advanceId, delta);
    return;
  }
  if (b) await moveAdvance(tx, b.advanceId, -Number(b.amount));
  if (a) await moveAdvance(tx, a.advanceId, Number(a.amount));
}
