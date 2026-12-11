/**
 * The Tamil Nadu demo's books: what turns the trips and expenses into a Profit & Loss, Balance
 * Sheet, Trial Balance, Cash Flow and receivables a transporter recognises.
 *
 * Runs after the pack has made its trips, advances and expenses. Entries are posted the way the
 * app's engines post them (expenses are planned by the expense ledger's own planExpenseEntries;
 * invoices and payments carry the same lines issueInvoice and recordInvoicePayment write), but
 * written in a few bulk inserts, so a reset stays well inside a web request's time limit.
 * Every entry is checked to balance before anything is written.
 *
 *   Opening      owner's capital and truck loans fund the bank account and the trucks
 *   Periods      one open accounting period a month
 *   Invoices     each finished trip is billed the day after delivery (per LR), GST 12%
 *                (forward charge); older invoices are paid into the bank after their terms,
 *                recent ones stay outstanding, one slow payer runs overdue
 *   Advances     cash to the driver (Dr employee advances, Cr cash), the unspent part back on return
 *   Expenses     diesel, toll, bata and the driver's own spends post through the expense ledger
 *   Overheads    driver and cleaner salaries, repairs, tyres, insurance and permits, office,
 *                loan EMIs (interest as expense, principal off the loan), depreciation, GST paid
 *
 * Every row carries the demo marker, so Reset and Clear remove it with the rest of the pack.
 */
import { AccountType, CashFlowCategory, Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { DEMO_MARKER } from './marker';
import { randomUUID } from 'crypto';
import { planExpenseEntries, expenseAccountFor } from '../../utils/expenseLedger';

const by = DEMO_MARKER;
const GST_RATE = 12;
const DAY = 86_400_000;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Seeded, so every reset gives the same books
let seed = 7_301_202;
const rnd = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
const between = (a: number, b: number) => a + (b - a) * rnd();
const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/** Noon IST on a calendar day, so the day never slips across midnight in either zone. */
const istDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 6, 30));

async function account(code: string, name: string, type: AccountType, cash_flow_category?: CashFlowCategory) {
  const found = await prisma.account.findFirst({ where: { account_code: code } });
  if (found) return found;
  return prisma.account.create({ data: { account_code: code, name, account_type: type, cash_flow_category: cash_flow_category ?? null, created_by: by } });
}

async function ensurePeriods(first: Date, last: Date) {
  const months: { y: number; m: number }[] = [];
  for (let y = first.getUTCFullYear(), m = first.getUTCMonth(); y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth()); m === 11 ? (y++, (m = 0)) : m++) months.push({ y, m });
  for (const { y, m } of months) {
    const start = new Date(Date.UTC(y, m, 1) - 330 * 60_000); // 00:00 IST
    const end = new Date(Date.UTC(y, m + 1, 1) - 330 * 60_000 - 1);
    const name = new Date(Date.UTC(y, m, 15)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const hit = await prisma.accountingPeriod.findFirst({ where: { start_date: { lte: istDay(y, m, 15) }, end_date: { gte: istDay(y, m, 15) } } });
    if (!hit) await prisma.accountingPeriod.create({ data: { name, start_date: start, end_date: end, status: 'Open', created_by: by } });
    else if (hit.status !== 'Open') await prisma.accountingPeriod.update({ where: { id: hit.id }, data: { status: 'Open' } });
  }
}

type Line = { accountId: string; debit?: number; credit?: number; description?: string };
interface Entry { id: string; date: Date; memo: string; source: string; sourceId: string | null; lines: Line[] }
let entries: Entry[] = [];

/** Queues a journal entry; it is checked and written with the rest at the end. */
function journal(date: Date, memo: string, lines: Line[], source = 'Manual', sourceId: string | null = null): string {
  const id = randomUUID();
  entries.push({ id, date, memo, source, sourceId, lines });
  return id;
}

const TERMS_DAYS: Record<string, number> = { '7 days': 7, '15 days': 15, '30 days': 30, '45 days': 45, 'On delivery': 3 };

export interface DemoBooksResult { invoices: number; paid: number; outstanding: number; journals: number }

export async function postTamilNaduBooks(today: Date, log: (s: string) => void = () => {}): Promise<DemoBooksResult> {
  seed = 7_301_202;
  entries = [];

  // ── Chart of accounts ──
  const cash = await account('1010', 'Cash in hand', AccountType.Asset);
  const bank = await account('1020', 'Indian Bank – current account', AccountType.Asset);
  const ar = await account('1100', 'Trade receivables (customers)', AccountType.Asset, CashFlowCategory.Operating);
  const empAdv = await account('1310', 'Employee advances (driver trip cash)', AccountType.Asset, CashFlowCategory.Operating);
  const trucks = await account('1510', 'Trucks', AccountType.Asset, CashFlowCategory.Investing);
  const accDep = await account('1519', 'Accumulated depreciation – trucks', AccountType.Asset, CashFlowCategory.Investing);
  const ap = await account('2010', 'Payable to drivers & suppliers', AccountType.Liability, CashFlowCategory.Operating);
  const gstOut = await account('2210', 'GST output (12% on freight)', AccountType.Liability, CashFlowCategory.Operating);
  const loans = await account('2310', 'Truck loans – Shriram Finance', AccountType.Liability, CashFlowCategory.Financing);
  const capital = await account('3010', "Owner's capital", AccountType.Equity, CashFlowCategory.Financing);
  const retained = await account('3900', 'Retained earnings', AccountType.Equity);
  const revenue = await account('4010', 'Freight income (vaadagai)', AccountType.Revenue);
  const bata = await account('5110', 'Driver bata', AccountType.Expense);
  const diesel = await account('5120', 'Diesel', AccountType.Expense);
  const toll = await account('5130', 'Toll & parking', AccountType.Expense);
  const tripOther = await account('5140', 'Other trip expenses (loading, RTO, repairs on road)', AccountType.Expense);
  const salaries = await account('5210', 'Driver & cleaner salaries', AccountType.Expense);
  const repairs = await account('5310', 'Repairs & maintenance', AccountType.Expense);
  const tyres = await account('5320', 'Tyres', AccountType.Expense);
  const insurance = await account('5410', 'Insurance, permits & road tax', AccountType.Expense);
  const office = await account('5510', 'Office rent, staff & admin', AccountType.Expense);
  const interest = await account('5610', 'Loan interest', AccountType.Expense);
  const depreciation = await account('5710', 'Depreciation', AccountType.Expense);

  await prisma.bankAccount.upsert({
    where: { accountId: bank.id },
    update: {},
    create: { accountId: bank.id, bank_name: 'Indian Bank, Namakkal', account_number: 'XXXXXX4417 (demo)', currency: 'INR', created_by: by },
  });
  await prisma.bankAccount.upsert({ where: { accountId: cash.id }, update: {}, create: { accountId: cash.id, is_cash: true, currency: 'INR', created_by: by } });

  await prisma.settings.update({
    where: { id: 'singleton' },
    data: {
      defaultReceivableAccountId: ar.id,
      defaultRevenueAccountId: revenue.id,
      defaultVatOutputAccountId: gstOut.id,
      defaultPayableAccountId: ap.id,
      defaultEmployeeAdvanceAccountId: empAdv.id,
      defaultRetainedEarningsAccountId: retained.id,
      defaultExpenseAccountId: tripOther.id,
      expenseAccountMap: {
        Fuel: diesel.id, 'Toll & Parking': toll.id, Bata: bata.id,
        'Driver Salary': salaries.id, Maintenance: repairs.id, Tyres: tyres.id,
        'Insurance & Permits': insurance.id, Office: office.id, 'Loan Interest': interest.id,
      },
    },
  });

  // ── Periods: from the month before the first trip to next month ──
  const firstTrip = await prisma.trip.findFirst({ where: { created_by: by }, orderBy: { planned_start: 'asc' }, select: { planned_start: true } });
  const t0 = firstTrip?.planned_start ?? new Date(today.getTime() - 100 * DAY);
  const openDay = istDay(t0.getUTCFullYear(), t0.getUTCMonth() - 1, 28);
  await ensurePeriods(openDay, new Date(today.getTime() + 35 * DAY));
  let journals = 0;

  // ── Opening: capital and loans buy the trucks and fund the bank ──
  journal(openDay, 'Opening balances – Sri Velan Roadways', [
    { accountId: trucks.id, debit: 2_45_00_000, description: '10 trucks at cost (Ashok Leyland, Tata, BharatBenz)' },
    { accountId: accDep.id, credit: 62_00_000, description: 'Depreciation to date' },
    { accountId: bank.id, debit: 60_00_000, description: 'Bank balance' },
    { accountId: cash.id, debit: 1_50_000, description: 'Cash at the yard' },
    { accountId: loans.id, credit: 96_00_000, description: 'Outstanding on truck loans' },
    { accountId: capital.id, credit: 1_48_50_000, description: "Owner's capital" },
  ], 'Opening');
  journals++;

  // ── Advances: cash to the driver; the unspent part back when the trip ends ──
  const advances = await prisma.advance.findMany({
    where: { created_by: by, party_type: 'Employee' },
    include: { trip: { select: { actual_end: true, planned_end: true, ref_id: true } } },
    orderBy: { advance_date: 'asc' },
  });
  // Cash comes out of the bank once a week, enough for that week's advances
  const weeks = new Map<number, number>();
  for (const a of advances) {
    const wk = Math.floor(a.advance_date.getTime() / (7 * DAY));
    weeks.set(wk, (weeks.get(wk) ?? 0) + Number(a.amount));
  }
  for (const [wk, amt] of [...weeks.entries()].sort((a, b) => a[0] - b[0])) {
    const d = new Date(Math.max(wk * 7 * DAY, openDay.getTime() + DAY));
    journal(d, 'Cash withdrawn for driver advances', [
      { accountId: cash.id, debit: roundTo(amt * 0.97, 5000) },
      { accountId: bank.id, credit: roundTo(amt * 0.97, 5000) },
    ], 'Transfer');
    journals++;
  }
  for (const a of advances) {
    const amount = Number(a.amount);
    journal(a.advance_date, `${a.ref_id} cash to driver – ${a.trip?.ref_id ?? 'trip'}`, [
      { accountId: empAdv.id, debit: amount },
      { accountId: cash.id, credit: amount },
    ], 'Advance', a.id);
    journals++;
    // Returned in full: what was not spent comes back in cash when the trip ends
    const unspent = r2(amount - Number(a.applied_amount));
    const end = a.trip?.actual_end;
    if (Number(a.remaining_amount) === 0 && unspent > 0 && end && end < today) {
      journal(new Date(end.getTime() + 2 * 3_600_000), `${a.ref_id} balance returned by driver`, [
        { accountId: cash.id, debit: unspent },
        { accountId: empAdv.id, credit: unspent },
      ], 'Advance', a.id);
      journals++;
    }
  }

  // Settled own-money spends were paid back to the driver in cash
  await prisma.expense.updateMany({ where: { created_by: by, status: 'Paid', advanceId: null, paymentAccountId: null }, data: { paymentAccountId: cash.id } });

  // ── Overheads, month by month ──
  const fleet = await prisma.vehicle.findMany({ where: { created_by: by }, select: { id: true, plate_number: true } });
  const driverCount = await prisma.driver.count({ where: { created_by: by } });
  let ovSeq = 0;
  const overheads: Prisma.ExpenseCreateManyInput[] = [];
  const overhead = async (day: Date, category: string, amount: number, payee: string, description: string, vehicleId: string | null = null) => {
    if (day >= today || day < t0) return;
    ovSeq += 1;
    overheads.push({
      id: randomUUID(), ref_id: `EXP-O${String(ovSeq).padStart(3, '0')}`, category, amount: new Prisma.Decimal(r2(amount)), currency: 'INR',
      expense_date: day, description, payee, status: 'Paid', paid_by_driver: false,
      paymentAccountId: bank.id, bill_paid_date: day, vehicleId, created_by: by,
    });
  };
  const months: { y: number; m: number }[] = [];
  for (let d = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth(), 1)); d <= today; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  for (const { y, m } of months) {
    const label = new Date(Date.UTC(y, m, 15)).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    // The first month of history is only part of a month: its month-end costs are for those days
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const f = y === t0.getUTCFullYear() && m === t0.getUTCMonth() ? (dim - t0.getUTCDate() + 1) / dim : 1;
    // Salaries and the insurance share are booked at month end, for that month
    await overhead(istDay(y, m + 1, 0), 'Driver Salary', roundTo((driverCount * 16_000 + driverCount * 11_000) * f, 100), `${driverCount} drivers, ${driverCount} cleaners`, `Salaries for ${label} – drivers ₹16,000, cleaners ₹11,000`);
    await overhead(istDay(y, m, 3), 'Office', 22_000, 'Building owner, Namakkal', `Office & yard rent – ${label}`);
    await overhead(istDay(y, m + 1, 0), 'Office', roundTo(68_000 * f, 100), 'Office staff', `Accountant, supervisor, mechanic – salaries for ${label}`);
    await overhead(istDay(y, m, 12), 'Office', roundTo(between(9_000, 16_000), 100), 'Various', 'Phone, electricity, stationery, FASTag recharge fees');
    await overhead(istDay(y, m + 1, 0), 'Insurance & Permits', roundTo(fleet.length * 9_500 * f, 100), 'National permit, road tax & insurance', `${fleet.length} trucks – monthly share for ${label}`);
    for (const t of fleet) {
      await overhead(istDay(y, m, 2 + Math.floor(between(0, 25))), 'Maintenance', roundTo(between(4_500, 16_000), 100), pick(['Sri Murugan Auto Works, Namakkal', 'Ashok Leyland service, Salem', 'Balaji Diesel Works']), `Service & repairs – ${t.plate_number}`, t.id);
      if (rnd() < 0.18) await overhead(istDay(y, m, 2 + Math.floor(between(0, 25))), 'Tyres', roundTo(between(32_000, 64_000), 500), 'JK Tyre dealer, Namakkal', `Tyres – ${t.plate_number}`, t.id);
    }
    // EMI on the 10th: interest is an expense, the rest reduces the loan
    await overhead(istDay(y, m, 10), 'Loan Interest', 1_04_000, 'Shriram Finance', `Interest part of truck EMIs – ${label}`);
    const emiDay = istDay(y, m, 10);
    if (emiDay < today) {
      journal(emiDay, `Truck loan EMIs – principal, ${label}`, [
        { accountId: loans.id, debit: 4_36_000 },
        { accountId: bank.id, credit: 4_36_000 },
      ]);
      journals++;
    }
    // Depreciation at month end
    const monthEnd = istDay(y, m + 1, 0);
    if (monthEnd < today) {
      journal(monthEnd, `Depreciation on trucks – ${label}`, [
        { accountId: depreciation.id, debit: roundTo(2_45_000 * f, 100) },
        { accountId: accDep.id, credit: roundTo(2_45_000 * f, 100) },
      ]);
      journals++;
    }
  }

  // ── Trip expenses (diesel, toll, bata, own spends) into the ledger ──
  await prisma.expense.createMany({ data: overheads });
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: 'singleton' } });
  const allExpenses = await prisma.expense.findMany({ where: { created_by: by, deletedAt: null } });
  for (const e of allExpenses) {
    const plan = planExpenseEntries(
      {
        ref_id: e.ref_id, category: e.category, status: e.status, amount: Number(e.amount), vat_amount: Number(e.vat_amount),
        expense_date: e.expense_date, bill_paid_date: e.bill_paid_date, payee: e.payee,
        paymentAccountId: e.advanceId ? empAdv.id : e.paymentAccountId,
      },
      {
        expenseAccountId: expenseAccountFor(e.category, settings.expenseAccountMap, settings.defaultExpenseAccountId),
        payableAccountId: ap.id, vatInputAccountId: null, employeeAdvanceAccountId: empAdv.id,
      },
      null,
    );
    if (plan.problem) throw new Error(`${e.ref_id}: ${plan.problem}`);
    for (const p of plan.entries) journal(new Date(`${p.day}T12:00:00.000Z`), p.memo, p.lines, p.source, e.id);
  }

  // ── Invoices: monthly per customer for finished trips ──
  const trips = await prisma.trip.findMany({
    where: { created_by: by, status: 'Completed', actual_end: { lt: new Date(today.getTime() - 2 * DAY) } },
    include: { customer: { select: { id: true, name: true, payment_terms: true } }, stops: { select: { stop_type: true, stop_sequence: true, location_name: true }, orderBy: { stop_sequence: 'asc' } } },
    orderBy: { actual_end: 'asc' },
  });
  // Billed per trip (per LR), the day after delivery
  const groups = trips.map((t) => [t]);
  let invoices = 0;
  let paid = 0;
  let outstanding = 0;
  const invoiceRows: Prisma.InvoiceCreateManyInput[] = [];
  const lineRows: Prisma.InvoiceLineCreateManyInput[] = [];
  const paymentRows: Prisma.InvoicePaymentCreateManyInput[] = [];
  const tripInvoice: [string, string][] = [];
  const gstPerMonth = new Map<string, number>();
  for (const group of groups) {
    const last = group[group.length - 1].actual_end as Date;
    const cust = group[0].customer;
    const invDate = istDay(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate() + 1);
    if (invDate >= today) continue;
    const terms = TERMS_DAYS[cust.payment_terms ?? ''] ?? 30;
    const lines = group.map((t) => {
      const from = t.stops.find((s) => s.stop_type === 'Pickup')?.location_name ?? '';
      const to = [...t.stops].reverse().find((s) => s.stop_type === 'Dropoff')?.location_name ?? '';
      const amount = Number(t.billing_amount);
      return {
        tripId: t.id, description: `${t.ref_id} · Freight ${town(from)} → ${town(to)}`, quantity: 1,
        rate: new Prisma.Decimal(amount), amount: new Prisma.Decimal(amount),
        tax_rate: new Prisma.Decimal(GST_RATE), tax_amount: new Prisma.Decimal(r2((amount * GST_RATE) / 100)),
      };
    });
    const subtotal = r2(lines.reduce((s, l) => s + Number(l.amount), 0));
    const tax = r2(lines.reduce((s, l) => s + Number(l.tax_amount), 0));
    invoices++;
    const ref = `INV-${String(invoices).padStart(4, '0')}`;
    const total = r2(subtotal + tax);
    const invId = randomUUID();
    const jeId = journal(invDate, `Invoice ${ref} - ${cust.name}`, [
      { accountId: ar.id, debit: total, description: `AR Invoice ${ref}` },
      { accountId: revenue.id, credit: subtotal, description: `Revenue Invoice ${ref}` },
      ...(tax > 0 ? [{ accountId: gstOut.id, credit: tax, description: `Output VAT Invoice ${ref}` }] : []),
    ], 'Invoice', invId);
    const mk = `${invDate.getUTCFullYear()}-${invDate.getUTCMonth()}`;
    gstPerMonth.set(mk, (gstPerMonth.get(mk) ?? 0) + tax);

    // Paid after its terms, a few days late; Madurai Granite pays slowly
    const slow = cust.name.startsWith('Madurai Granite');
    const payDay = new Date(invDate.getTime() + (terms + Math.floor(between(slow ? 25 : -3, slow ? 60 : 12))) * DAY);
    const isPaid = payDay < today;
    invoiceRows.push({
      id: invId, ref_id: ref, customerId: cust.id, invoice_date: invDate, due_date: new Date(invDate.getTime() + terms * DAY),
      status: isPaid ? 'Paid' : 'Issued', subtotal, tax_rate: GST_RATE, tax_amount: tax, total_amount: total,
      paid_amount: isPaid ? total : 0, balance_due: isPaid ? 0 : total, currency: 'INR',
      notes: 'GST 12% under forward charge (GTA). SAC 996511 – road transport of goods.', terms: cust.payment_terms ?? null,
      journalEntryId: jeId, created_by: by,
    });
    lineRows.push(...lines.map((l) => ({ ...l, id: randomUUID(), invoiceId: invId })));
    for (const l of lines) tripInvoice.push([l.tripId, invId]);
    if (isPaid) {
      const payJe = journal(payDay, `Payment for Invoice ${ref}`, [
        { accountId: bank.id, debit: total, description: `Payment received for Invoice ${ref}` },
        { accountId: ar.id, credit: total, description: `AR Credit for Invoice ${ref}` },
      ], 'InvoicePayment', invId);
      paymentRows.push({ id: randomUUID(), invoiceId: invId, amount: total, payment_date: payDay, payment_method: 'Bank transfer', reference: `NEFT ${Math.floor(between(100000, 999999))}`, accountId: bank.id, journalEntryId: payJe, created_by: by });
      paid++;
    } else {
      outstanding++;
    }
  }

  // GST collected is paid to the government by the 20th of the next month
  for (const [mk, tax] of gstPerMonth) {
    const [y, m] = mk.split('-').map(Number);
    const d = istDay(y, m + 1, 20);
    if (d >= today || tax <= 0) continue;
    journal(d, `GST paid for ${new Date(Date.UTC(y, m, 15)).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })} (GSTR-3B)`, [
      { accountId: gstOut.id, debit: r2(tax) },
      { accountId: bank.id, credit: r2(tax) },
    ]);
    journals++;
  }

  // ── Write it all: every entry balanced, in an open period ──
  const periods = await prisma.accountingPeriod.findMany({ where: { status: 'Open' } });
  entries.sort((a, b) => a.date.getTime() - b.date.getTime());
  const base = await prisma.journalEntry.count();
  const now = new Date();
  const jeRows: Prisma.JournalEntryCreateManyInput[] = [];
  const jlRows: Prisma.JournalLineCreateManyInput[] = [];
  entries.forEach((e, i) => {
    const dr = r2(e.lines.reduce((t, l) => t + (l.debit ?? 0), 0));
    const cr = r2(e.lines.reduce((t, l) => t + (l.credit ?? 0), 0));
    if (Math.abs(dr - cr) > 0.005 || dr <= 0) throw new Error(`Unbalanced demo entry: ${e.memo} (${dr} / ${cr})`);
    const period = periods.find((p) => p.start_date <= e.date && p.end_date >= e.date);
    if (!period) throw new Error(`No open period for ${e.date.toISOString()}`);
    jeRows.push({
      id: e.id, ref_id: `JE-${String(base + i + 1).padStart(4, '0')}`, entry_date: e.date, memo: e.memo, status: 'Posted', periodId: period.id,
      source_type: e.source, source_id: e.sourceId, created_by: by, posted_by: by, posted_at: now,
    });
    for (const l of e.lines) jlRows.push({ journalEntryId: e.id, accountId: l.accountId, debit: r2(l.debit ?? 0), credit: r2(l.credit ?? 0), currency: 'INR', description: l.description ?? e.memo });
  });
  await prisma.$transaction(async (tx) => {
    await tx.journalEntry.createMany({ data: jeRows });
    for (let i = 0; i < jlRows.length; i += 5000) await tx.journalLine.createMany({ data: jlRows.slice(i, i + 5000) });
    await tx.invoice.createMany({ data: invoiceRows });
    await tx.invoiceLine.createMany({ data: lineRows });
    await tx.invoicePayment.createMany({ data: paymentRows });
    if (tripInvoice.length) {
      await tx.$executeRawUnsafe(
        `UPDATE "Trip" t SET status = 'Invoiced', "invoiceId" = v.inv FROM unnest($1::uuid[], $2::uuid[]) AS v(trip, inv) WHERE t.id = v.trip`,
        tripInvoice.map((x) => x[0]), tripInvoice.map((x) => x[1]),
      );
    }
  }, { timeout: 120_000 });
  journals = entries.length;

  log(`Books: ${invoices} invoices (${paid} paid, ${outstanding} outstanding), ${journals} other journal entries`);
  return { invoices, paid, outstanding, journals };
}

const town = (name: string) => (name.split(',').pop() ?? '').trim();

function pick<T>(xs: T[]): T { return xs[Math.floor(rnd() * xs.length)]; }
