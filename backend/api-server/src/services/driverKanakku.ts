/**
 * The driver's trip kanakku: the cash given to the driver for a trip against what the driver
 * spent on the road (bata, diesel, toll, …), and what is left to collect from or pay to them.
 *
 *   Advance given        Employee advances paid to the driver for this trip (Advance.tripId)
 *   Spent from advance   trip expenses paid out of one of the driver's advances (Expense.advanceId)
 *   Own money            trip expenses the driver paid from their own pocket, not yet paid back
 *                        (paid_by_driver, no advance, status Pending)
 *   With driver          what is left on the trip's advances (remaining_amount). Recovering it
 *                        (Finance → Advances → Return, or Driver Pay) lowers it.
 *   Balance              with driver − own money: > 0 collect from the driver, < 0 pay the driver.
 *
 * Bata is the "Bata" expense category; its suggestion is days on the road × the driver's
 * per-day rate (else the company default).
 */
import { BATA_CATEGORY, tripBataDays } from '@mercon/shared-types';
import { prisma } from '../db';
import { syncExpenseLedger } from '../utils/expenseLedger';
import { moveAdvanceSpend } from '../utils/driverAdvanceSpend';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface KanakkuLine {
  id: string;
  ref_id: string | null;
  category: string;
  amount: number;
  expense_date: Date;
  status: string;
  /** office: paid by the office; advance: by the driver out of an advance; own: driver's own money */
  paid_by: 'office' | 'advance' | 'own';
  advance_ref: string | null;
  description: string | null;
}

export interface TripKanakku {
  trip: { id: string; ref_id: string | null; status: string; driverId: string | null; driver_name: string | null; start: Date | null; end: Date | null };
  currency: string;
  bata: {
    days: number;
    rate: number | null;
    rate_source: 'driver' | 'company' | null;
    suggested: number | null;
    recorded: number;
  };
  advances: { id: string; ref_id: string | null; date: Date; amount: number; remaining: number; status: string; memo: string | null }[];
  lines: KanakkuLine[];
  totals: {
    advance_given: number;
    spent_from_advance: number;
    own_money: number;
    /** Cash still with the driver on this trip's advances. */
    with_driver: number;
    /** Recovered or returned already (given − spent − with driver). */
    settled: number;
    bata: number;
    driver_spend: number;
    office_paid: number;
    /** All costs recorded on the trip (office + driver). */
    trip_costs: number;
    /** > 0 collect from the driver; < 0 pay the driver. */
    balance: number;
  };
  /** Trip's freight (billing + extra charges) and what is left after driver pay and costs. */
  freight: { billing: number; charges: number; driver_pay: number; margin: number };
}

const driverName = (d: { first_name: string; last_name: string } | null | undefined) => (d ? `${d.first_name} ${d.last_name}`.trim() : null);

function paidBy(e: { paid_by_driver: boolean; advanceId: string | null }): KanakkuLine['paid_by'] {
  if (e.advanceId) return 'advance';
  return e.paid_by_driver ? 'own' : 'office';
}

/** The kanakku of one trip; null when the trip doesn't exist. */
export async function getTripKanakku(tripId: string, now = new Date()): Promise<TripKanakku | null> {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, deletedAt: null },
    select: {
      id: true, ref_id: true, status: true, driverId: true, co_driver_id: true,
      planned_start: true, planned_end: true, actual_start: true, actual_end: true,
      billing_amount: true, driver_payout: true, co_driver_payout: true,
      driver: { select: { first_name: true, last_name: true, bata_per_day: true } },
      charges: { select: { amount: true } },
    },
  });
  if (!trip) return null;
  const [settings, advances, expenses] = await Promise.all([
    prisma.settings.findUnique({ where: { id: 'singleton' }, select: { baseCurrency: true, defaultBataPerDay: true } }),
    prisma.advance.findMany({
      where: { tripId: trip.id, party_type: 'Employee', direction: 'Paid', status: { not: 'Void' } },
      orderBy: { advance_date: 'asc' },
      select: { id: true, ref_id: true, advance_date: true, amount: true, remaining_amount: true, status: true, memo: true },
    }),
    prisma.expense.findMany({
      where: { tripId: trip.id, deletedAt: null },
      orderBy: { expense_date: 'asc' },
      select: { id: true, ref_id: true, category: true, amount: true, expense_date: true, status: true, paid_by_driver: true, advanceId: true, description: true, advance: { select: { ref_id: true } } },
    }),
  ]);

  const lines: KanakkuLine[] = expenses.map((e) => ({
    id: e.id, ref_id: e.ref_id, category: e.category, amount: Number(e.amount), expense_date: e.expense_date, status: e.status,
    paid_by: paidBy(e), advance_ref: e.advance?.ref_id ?? null, description: e.description,
  }));
  const sum = (xs: number[]) => r2(xs.reduce((t, x) => t + x, 0));
  const advance_given = sum(advances.map((a) => Number(a.amount)));
  const with_driver = sum(advances.map((a) => Number(a.remaining_amount)));
  const spent_from_advance = sum(lines.filter((l) => l.paid_by === 'advance').map((l) => l.amount));
  const own_money = sum(lines.filter((l) => l.paid_by === 'own' && l.status === 'Pending').map((l) => l.amount));
  const driver_spend = sum(lines.filter((l) => l.paid_by !== 'office').map((l) => l.amount));
  const office_paid = sum(lines.filter((l) => l.paid_by === 'office').map((l) => l.amount));
  const bata = sum(lines.filter((l) => l.category === BATA_CATEGORY).map((l) => l.amount));
  const trip_costs = sum(lines.map((l) => l.amount));

  const driverRate = trip.driver?.bata_per_day != null ? Number(trip.driver.bata_per_day) : null;
  const companyRate = settings?.defaultBataPerDay != null ? Number(settings.defaultBataPerDay) : null;
  const rate = driverRate ?? companyRate;
  const days = tripBataDays(trip, now);

  const billing = Number(trip.billing_amount ?? 0);
  const charges = sum(trip.charges.map((c) => Number(c.amount)));
  const driver_pay = r2(Number(trip.driver_payout ?? 0) + Number(trip.co_driver_payout ?? 0));

  return {
    trip: {
      id: trip.id, ref_id: trip.ref_id, status: trip.status, driverId: trip.driverId, driver_name: driverName(trip.driver),
      start: trip.actual_start ?? trip.planned_start, end: trip.actual_end ?? trip.planned_end,
    },
    currency: settings?.baseCurrency || 'SAR',
    bata: {
      days,
      rate,
      rate_source: driverRate != null ? 'driver' : companyRate != null ? 'company' : null,
      suggested: rate != null ? r2(rate * days) : null,
      recorded: bata,
    },
    advances: advances.map((a) => ({ id: a.id, ref_id: a.ref_id, date: a.advance_date, amount: Number(a.amount), remaining: Number(a.remaining_amount), status: a.status, memo: a.memo })),
    lines,
    totals: {
      advance_given, spent_from_advance, own_money, with_driver,
      settled: r2(advance_given - spent_from_advance - with_driver),
      bata, driver_spend, office_paid, trip_costs,
      balance: r2(with_driver - own_money),
    },
    freight: { billing, charges, driver_pay, margin: r2(billing + charges - driver_pay - trip_costs) },
  };
}

/**
 * Squares what the driver paid from their own money against cash still left on the trip's
 * advances: each such expense (oldest first) that fits in an advance's remaining is marked paid
 * from that advance. Expenses that don't fit stay owed to the driver. Returns how many moved.
 */
export async function offsetTripKanakku(tripId: string, userId?: string | null): Promise<{ offset: number; amount: number; left_owed: number }> {
  const trip = await prisma.trip.findFirst({ where: { id: tripId, deletedAt: null }, select: { id: true, driverId: true } });
  if (!trip) return { offset: 0, amount: 0, left_owed: 0 };
  const owed = await prisma.expense.findMany({
    where: { tripId, deletedAt: null, paid_by_driver: true, advanceId: null, status: 'Pending' },
    orderBy: { expense_date: 'asc' },
  });
  let offset = 0;
  let amount = 0;
  let left = 0;
  const moved: string[] = [];
  for (const e of owed) {
    const amt = Number(e.amount);
    const done = await prisma.$transaction(async (tx) => {
      const adv = await tx.advance.findFirst({
        where: { tripId, party_type: 'Employee', direction: 'Paid', party_id: e.driverId ?? trip.driverId ?? undefined, status: { in: ['Open', 'PartiallyApplied'] }, remaining_amount: { gte: amt } },
        orderBy: { advance_date: 'asc' },
      });
      if (!adv) return false;
      await tx.expense.update({
        where: { id: e.id },
        data: { advanceId: adv.id, status: 'Paid', paymentAccountId: null, bill_paid_date: new Date(), updated_by: userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : undefined },
      });
      await moveAdvanceSpend(tx, null, { advanceId: adv.id, amount: e.amount, status: 'Paid' });
      return true;
    });
    if (done) {
      offset += 1;
      amount += amt;
      moved.push(e.id);
    } else left += amt;
  }
  for (const id of moved) await syncExpenseLedger(id, userId);
  return { offset, amount: r2(amount), left_owed: r2(left) };
}

export interface DriverMonthRow {
  trip_id: string;
  ref_id: string | null;
  status: string;
  start: Date | null;
  days: number;
  advance_given: number;
  bata: number;
  other_spend: number;
  with_driver: number;
  own_money: number;
  balance: number;
}

/**
 * A driver's kanakku for a calendar month (`YYYY-MM`, UTC): one row per trip that started in it,
 * plus bata recorded on the driver outside trips, and the month's totals.
 */
export async function getDriverMonthKanakku(driverId: string, month: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const from = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const to = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const driver = await prisma.driver.findFirst({ where: { id: driverId }, select: { id: true, first_name: true, last_name: true, ref_id: true, bata_per_day: true } });
  if (!driver) return null;
  const trips = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      OR: [{ driverId }, { co_driver_id: driverId }],
      AND: [{ OR: [{ actual_start: { gte: from, lt: to } }, { actual_start: null, planned_start: { gte: from, lt: to } }] }],
    },
    select: { id: true },
    orderBy: [{ planned_start: 'asc' }],
  });
  const rows: DriverMonthRow[] = [];
  let currency = 'SAR';
  for (const t of trips) {
    const k = await getTripKanakku(t.id);
    if (!k) continue;
    currency = k.currency;
    rows.push({
      trip_id: k.trip.id, ref_id: k.trip.ref_id, status: k.trip.status, start: k.trip.start, days: k.bata.days,
      advance_given: k.totals.advance_given, bata: k.totals.bata,
      other_spend: r2(k.totals.driver_spend - k.lines.filter((l) => l.category === BATA_CATEGORY && l.paid_by !== 'office').reduce((s, l) => s + l.amount, 0)),
      with_driver: k.totals.with_driver, own_money: k.totals.own_money, balance: k.totals.balance,
    });
  }
  // Bata put on the driver without a trip (e.g. a monthly bata payment)
  const offTrip = await prisma.expense.aggregate({
    where: { deletedAt: null, driverId, tripId: null, category: BATA_CATEGORY, expense_date: { gte: from, lt: to } },
    _sum: { amount: true },
  });
  const s = (f: (r: DriverMonthRow) => number) => r2(rows.reduce((t, r) => t + f(r), 0));
  const bataOffTrip = r2(Number(offTrip._sum.amount ?? 0));
  return {
    driver: { id: driver.id, name: driverName(driver), ref_id: driver.ref_id, bata_per_day: driver.bata_per_day != null ? Number(driver.bata_per_day) : null },
    month,
    currency,
    rows,
    totals: {
      trips: rows.length,
      days: s((r) => r.days),
      advance_given: s((r) => r.advance_given),
      bata_on_trips: s((r) => r.bata),
      bata_off_trip: bataOffTrip,
      bata: r2(s((r) => r.bata) + bataOffTrip),
      other_spend: s((r) => r.other_spend),
      with_driver: s((r) => r.with_driver),
      own_money: s((r) => r.own_money),
      balance: s((r) => r.balance),
    },
  };
}
