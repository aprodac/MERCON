/**
 * The monthly payroll: Draft → Approved → Paid, one run a month.
 *
 *   Approve   Dr salaries, GOSI cost        Cr salaries payable, GOSI payable, employee advances
 *             dated the last day of the month, so the cost lands in the month people worked
 *   Pay       Dr salaries payable            Cr bank / cash      (chosen people, any number of times)
 *   Pay GOSI  Dr GOSI payable                Cr bank
 *
 * Undoing a payment, or reopening an approved run, reverses its entry (a dated reversal, like every
 * other void) and gives advances their balance back. What was typed in the run is kept.
 */
import { Prisma, type PayrollRun } from '@prisma/client';
import { computePay, monthEnd, monthStart, payR2, payrollPosting, unpaidLeaveDays, type LeaveSpan, type PayRules, type PayrollPostingLine } from '@mercon/shared-types';
import { prisma } from '../../db';
import { AccountingError, postJournalEntryTx, voidJournalEntryTx } from '../../utils/accountingEngine';
import { holdingAccounts } from '../../utils/advanceEngine';
import { nextJournalEntryRefId } from '../../utils/refId';
import { getPayrollSettings, rulesOf } from './settings';
import { companyTz, salariesOf, toPackage } from './salaries';
import { tripPayIn } from './tripPay';

export type Tx = Prisma.TransactionClient;
export const PAYROLL_SOURCE = 'Payroll';
export const PAYROLL_PAYMENT_SOURCE = 'PayrollPayment';
const num = (v: unknown) => Number(v ?? 0);
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

export const employeeSelect = {
  id: true, ref_id: true, full_name: true, full_name_ar: true, job_title: true, department: true, joining_date: true, leaving_date: true,
  gosi_type: true, pay_method: true, bank_name: true, iban: true, id_number: true, driverId: true,
  driver: { select: { first_name: true, last_name: true, avatar_url: true } },
} satisfies Prisma.EmployeeSelect;
type EmployeeRow = Prisma.EmployeeGetPayload<{ select: typeof employeeSelect }>;

export const employeeName = (e: { full_name: string; driver?: { first_name: string; last_name: string } | null }) =>
  (e.driver ? `${e.driver.first_name} ${e.driver.last_name}`.trim() : '') || e.full_name;

/** Employed at some point in the month. */
export const employedIn = (db: Tx | typeof prisma, month: string) =>
  db.employee.findMany({
    where: {
      deletedAt: null,
      AND: [
        { OR: [{ joining_date: null }, { joining_date: { lte: new Date(monthEnd(month)) } }] },
        { OR: [{ leaving_date: null }, { leaving_date: { gte: new Date(monthStart(month)) } }] },
      ],
    },
    select: employeeSelect,
    orderBy: { full_name: 'asc' },
  });

/** Advances and loans hang on the driver when there is one, so driver pay sees the same ones. */
export const partyOf = (e: { id: string; driverId: string | null }) => e.driverId ?? e.id;

type Inputs = { leave_days?: unknown; charge_deduction?: unknown; overtime_hours: unknown; bonus: unknown; absent_days: unknown; other_deduction: unknown; advance_recovery: unknown };
export const NO_INPUTS: Inputs = { overtime_hours: 0, bonus: 0, absent_days: 0, other_deduction: 0, advance_recovery: 0 };

export const figures = (e: EmployeeRow, packages: ReturnType<typeof toPackage>[], i: Inputs, month: string, rules: PayRules) =>
  computePay({
    month, rules, packages, gosi_type: e.gosi_type, joining_date: day(e.joining_date), leaving_date: day(e.leaving_date),
    inputs: {
      overtime_hours: num(i.overtime_hours), bonus: num(i.bonus), absent_days: num(i.absent_days), leave_days: num(i.leave_days),
      other_deduction: num(i.other_deduction), charge_deduction: num(i.charge_deduction), advance_recovery: num(i.advance_recovery),
    },
  });

/** Days of pay each person loses to leave in the month. */
export async function leaveIn(db: Tx, month: string, employeeIds: string[]): Promise<Map<string, number>> {
  const rows = await db.employeeLeave.findMany({ where: { employeeId: { in: employeeIds }, pay_percent: { lt: 100 }, start_date: { lte: new Date(monthEnd(month)) }, end_date: { gte: new Date(monthStart(month)) } } });
  const spans = (id: string): LeaveSpan[] => rows.filter((r) => r.employeeId === id).map((r) => ({ type: r.type, start_date: day(r.start_date)!, end_date: day(r.end_date)!, pay_percent: r.pay_percent }));
  return new Map(employeeIds.map((id) => [id, unpaidLeaveDays(spans(id), month)]));
}

/** What each person's fines and charges take this month. Only approved payrolls and settlements count as taken. */
export async function chargesIn(db: Tx | typeof prisma, month: string, employeeIds: string[]): Promise<Map<string, { id: string; reason: string; amount: number }[]>> {
  const out = new Map<string, { id: string; reason: string; amount: number }[]>();
  for (const c of await db.salaryCharge.findMany({ where: { employeeId: { in: employeeIds }, stopped_at: null, start_month: { lte: month } }, include: { takes: true }, orderBy: [{ charge_date: 'asc' }, { createdAt: 'asc' }] })) {
    const amount = payR2(Math.min(num(c.installment), num(c.amount) - c.takes.reduce((t, x) => t + num(x.amount), 0)));
    if (amount > 0) out.set(c.employeeId, [...(out.get(c.employeeId) ?? []), { id: c.id, reason: c.reason, amount }]);
  }
  return out;
}
const chargeTotal = (rows?: { amount: number }[]) => payR2((rows ?? []).reduce((t, c) => t + c.amount, 0));

type OpenAdvance = Prisma.AdvanceGetPayload<{ include: { loan: true } }>;
/** What the loan plans take back this month, per advance. */
const planned = (rows: OpenAdvance[], month: string) =>
  rows.filter((a) => a.loan && a.loan.start_month <= month).map((a) => ({ advance: a, amount: payR2(Math.min(num(a.loan!.installment), num(a.remaining_amount))) }));

export async function draftRun(tx: Tx, id: string): Promise<PayrollRun> {
  // FOR UPDATE: two people editing or approving the same month take turns
  await tx.$queryRaw`SELECT id FROM "PayrollRun" WHERE id = ${id}::uuid FOR UPDATE`;
  const run = await tx.payrollRun.findUnique({ where: { id } });
  if (!run) throw new AccountingError('Payroll not found', 'NOT_FOUND', 404);
  if (run.status !== 'Draft') throw new AccountingError('This payroll is approved. Reopen it to change it.', 'NOT_DRAFT', 409);
  return run;
}

/** Fills or refreshes a draft from the employees and salaries as they are now; typed figures stay. */
async function fillRun(tx: Tx, run: PayrollRun, tz: string) {
  const rules = rulesOf(await getPayrollSettings(tx));
  const people = await employedIn(tx, run.month);
  const salaries = await salariesOf(tx, people);
  const items = new Map((await tx.payrollItem.findMany({ where: { runId: run.id } })).map((i) => [i.employeeId, i]));
  const [leave, charges, advances] = await Promise.all([leaveIn(tx, run.month, people.map((e) => e.id)), chargesIn(tx, run.month, people.map((e) => e.id)), openAdvances(tx, people.map(partyOf))]);
  const keep = new Set<string>();
  for (const e of people) {
    const old = items.get(e.id);
    const plan = payR2(planned(advances.filter((a) => a.party_id === partyOf(e)), run.month).reduce((t, p) => t + p.amount, 0));
    // The plan fills the box; a figure typed over it stays
    const typed = old && Math.abs(num(old.advance_recovery) - num(old.planned_recovery)) > 0.005;
    const auto = { leave_days: leave.get(e.id) ?? 0, charge_deduction: chargeTotal(charges.get(e.id)), planned_recovery: plan, advance_recovery: typed ? num(old.advance_recovery) : plan };
    const f = { ...auto, ...figures(e, (salaries.get(e.id) ?? []).map((s) => toPackage(s, tz)), { ...(old ?? NO_INPUTS), ...auto }, run.month, rules) };
    if (!f.days_paid) continue; // no salary in this month: listed on the page as missing
    keep.add(e.id);
    if (old) await tx.payrollItem.update({ where: { id: old.id }, data: f });
    else await tx.payrollItem.create({ data: { runId: run.id, employeeId: e.id, ...f } });
  }
  await tx.payrollItem.deleteMany({ where: { runId: run.id, employeeId: { notIn: [...keep] } } });
}

/** The payrolls of these months, locked: nobody approves one while the days in it change. */
export const lockRuns = (tx: Tx, fromMonth: string, toMonth: string) =>
  tx.$queryRaw<{ id: string; month: string; status: string }[]>`SELECT id, month, status FROM "PayrollRun" WHERE month >= ${fromMonth} AND month <= ${toMonth} ORDER BY month FOR UPDATE`;

/** Puts the days lost to leave and the fines and charges, as they are now, into drafts that are already open. Nothing else in them changes. */
export async function syncLeave(tx: Tx, runs: { id: string; month: string; status: string }[], employeeIds: string[], tz: string) {
  const drafts = runs.filter((r) => r.status === 'Draft');
  if (!drafts.length) return;
  const rules = rulesOf(await getPayrollSettings(tx));
  for (const run of drafts) {
    const items = await tx.payrollItem.findMany({ where: { runId: run.id, employeeId: { in: employeeIds } }, include: { employee: { select: employeeSelect } } });
    const ids = items.map((i) => i.employeeId);
    const [leave, charges, salaries] = await Promise.all([leaveIn(tx, run.month, ids), chargesIn(tx, run.month, ids), salariesOf(tx, items.map((i) => i.employee))]);
    for (const i of items) {
      const leave_days = leave.get(i.employeeId) ?? 0;
      const charge_deduction = chargeTotal(charges.get(i.employeeId));
      if (Math.abs(leave_days - num(i.leave_days)) < 0.005 && Math.abs(charge_deduction - num(i.charge_deduction)) < 0.005) continue;
      const f = figures(i.employee, (salaries.get(i.employeeId) ?? []).map((s) => toPackage(s, tz)), { ...i, leave_days, charge_deduction }, run.month, rules);
      await tx.payrollItem.update({ where: { id: i.id }, data: { leave_days, charge_deduction, ...f } });
    }
  }
}

export async function createRun(month: string, userId?: string | null) {
  const tz = await companyTz();
  try {
    return await prisma.$transaction(async (tx) => {
      const run = await tx.payrollRun.create({ data: { month, ref_id: `PAY-${month}`, created_by: userId } });
      await fillRun(tx, run, tz);
      return run;
    }, { timeout: 60_000 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AccountingError(`${monthName(month)} already has a payroll.`, 'CONFLICT', 409);
    throw e;
  }
}

export async function refreshRun(id: string) {
  const tz = await companyTz();
  await prisma.$transaction(async (tx) => fillRun(tx, await draftRun(tx, id), tz), { timeout: 60_000 });
}

export interface ItemInput {
  included?: boolean;
  overtime_hours?: number;
  bonus?: number;
  absent_days?: number;
  other_deduction?: number;
  advance_recovery?: number;
  note?: string | null;
}

/** Open advances of these people (`partyOf`), oldest first. */
export const openAdvances = (db: Tx | typeof prisma, parties: string[]): Promise<OpenAdvance[]> =>
  db.advance.findMany({
    include: { loan: true },
    where: { party_type: 'Employee', direction: 'Paid', party_id: { in: parties }, status: { in: ['Open', 'PartiallyApplied'] }, remaining_amount: { gt: 0 } },
    orderBy: { advance_date: 'asc' },
  });

export async function updateItem(runId: string, itemId: string, input: ItemInput) {
  const tz = await companyTz();
  await prisma.$transaction(async (tx) => {
    const run = await draftRun(tx, runId);
    const item = await tx.payrollItem.findFirst({ where: { id: itemId, runId }, include: { employee: { select: employeeSelect } } });
    if (!item) throw new AccountingError('This person is not in the payroll any more', 'NOT_FOUND', 404);
    const next = { ...item, ...input };
    if (num(next.advance_recovery) > 0) {
      const left = payR2((await openAdvances(tx, [partyOf(item.employee)])).reduce((t, a) => t + num(a.remaining_amount), 0));
      if (num(next.advance_recovery) - left > 0.005) throw new AccountingError(`${employeeName(item.employee)} has ${left.toFixed(2)} in open advances.`, 'DEDUCTION_TOO_HIGH', 400);
    }
    const packages = ((await salariesOf(tx, [item.employee])).get(item.employeeId) ?? []).map((s) => toPackage(s, tz));
    const f = figures(item.employee, packages, next, run.month, rulesOf(await getPayrollSettings(tx)));
    await tx.payrollItem.update({ where: { id: item.id }, data: { ...input, ...f } });
  });
}

export async function postEntry(tx: Tx, p: { date: string; memo: string; source: string; sourceId: string | null; reference?: string | null; lines: PayrollPostingLine[]; userId?: string | null }) {
  const date = new Date(p.date);
  const period = await tx.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: date }, end_date: { gte: date } } });
  if (!period) throw new AccountingError(`No open accounting period covers ${p.date}. Open one in Finance → Period close.`, 'NO_OPEN_PERIOD', 400);
  const draft = await tx.journalEntry.create({
    data: {
      ref_id: await nextJournalEntryRefId(tx), entry_date: date, memo: p.memo, status: 'Draft', periodId: period.id,
      source_type: p.source, source_id: p.sourceId, reference: p.reference ?? null, created_by: p.userId,
      lines: { create: p.lines },
    },
  });
  return postJournalEntryTx(tx, draft.id, p.userId);
}

/** Reverses an entry; one someone already voided by hand is left as it is. */
export async function reverseEntry(tx: Tx, entryId: string | null, userId: string | null | undefined, memo: string) {
  if (!entryId) return;
  const entry = await tx.journalEntry.findUnique({ where: { id: entryId }, select: { status: true } });
  if (entry?.status === 'Posted') await voidJournalEntryTx(tx, entryId, userId, memo);
}

/** Which advances an amount comes out of. */
export function takeBack(open: OpenAdvance[], amount: number, name: string, month?: string) {
  let left = amount;
  const uses = new Map<string, { advance: OpenAdvance; amount: number }>();
  const take = (advance: OpenAdvance, most: number) => {
    const used = uses.get(advance.id)?.amount ?? 0;
    const n = payR2(Math.min(left, most, num(advance.remaining_amount) - used));
    if (n <= 0) return;
    uses.set(advance.id, { advance, amount: payR2(used + n) });
    left = payR2(left - n);
  };
  if (month) for (const p of planned(open, month)) take(p.advance, p.amount);
  for (const a of open) take(a, Infinity);
  if (left > 0.005) throw new AccountingError(`${name} no longer has enough in open advances to take back ${amount.toFixed(2)}.`, 'DEDUCTION_TOO_HIGH', 400);
  return [...uses.values()];
}

export async function useAdvance(tx: Tx, advance: OpenAdvance, amount: number, by: { payrollItemId: string } | { employeeSettlementId: string }, entry: { id: string; entry_date: Date }, userId?: string | null) {
  await tx.advanceApplication.create({ data: { advanceId: advance.id, ...by, amount, applied_date: entry.entry_date, journalEntryId: entry.id, created_by: userId } });
  const remaining = payR2(num(advance.remaining_amount) - amount);
  const changed = await tx.advance.updateMany({
    where: { id: advance.id, remaining_amount: advance.remaining_amount },
    data: { applied_amount: payR2(num(advance.applied_amount) + amount), remaining_amount: remaining, status: remaining <= 0 ? 'FullyApplied' : 'PartiallyApplied' },
  });
  if (!changed.count) throw new AccountingError('An advance changed at the same time; try again.', 'CONCURRENCY_ERROR', 409);
}

/** Gives advances back what these uses took. */
export async function giveBackAdvances(tx: Tx, where: Prisma.AdvanceApplicationWhereInput) {
  for (const u of await tx.advanceApplication.findMany({ where })) {
    const a = await tx.advance.findUniqueOrThrow({ where: { id: u.advanceId } });
    const applied = payR2(num(a.applied_amount) - num(u.amount));
    await tx.advance.update({ where: { id: a.id }, data: { applied_amount: applied, remaining_amount: payR2(num(a.amount) - applied), status: applied <= 0 ? 'Open' : 'PartiallyApplied' } });
    await tx.advanceApplication.delete({ where: { id: u.id } });
  }
}

export async function approveRun(id: string, expectedNet: number, userId?: string | null) {
  // Salaries may have changed since the draft was opened: bring it up to date, and only approve what the person saw
  await refreshRun(id);
  return prisma.$transaction(async (tx) => {
    const run = await draftRun(tx, id);
    const items = await tx.payrollItem.findMany({ where: { runId: id, included: true }, include: { employee: { select: employeeSelect } } });
    if (!items.length) throw new AccountingError('Nobody is in this payroll.', 'EMPTY_PAYROLL', 400);
    const net = payR2(items.reduce((t, i) => t + num(i.net), 0));
    if (Math.abs(net - expectedNet) > 0.005) {
      throw new AccountingError('Salaries or settings changed since this page was opened. The figures are now up to date: check them, then approve.', 'FIGURES_CHANGED', 409);
    }
    const below = items.filter((i) => num(i.net) < 0);
    if (below.length) throw new AccountingError(`Deductions are more than the pay for ${below.map((i) => employeeName(i.employee)).join(', ')}.`, 'NEGATIVE_PAY', 400);

    // Fines and charges: what this month takes of each, as the figures just worked out
    const charges = await chargesIn(tx, run.month, items.map((i) => i.employeeId));
    if (items.some((i) => Math.abs(chargeTotal(charges.get(i.employeeId)) - num(i.charge_deduction)) > 0.005)) throw new AccountingError('Fines or charges changed since this page was opened. Check the figures, then approve.', 'FIGURES_CHANGED', 409);

    const s = await getPayrollSettings(tx);
    const hasGosi = items.some((i) => num(i.gosi_employee) + num(i.gosi_employer) > 0);
    if (!s.salaryExpenseAccountId || !s.salaryPayableAccountId || (hasGosi && (!s.gosiExpenseAccountId || !s.gosiPayableAccountId))) {
      throw new AccountingError('Choose the ledger accounts in Payroll settings first.', 'SETTINGS_NOT_CONFIGURED', 400);
    }

    // Advances: this person's own. First what their loan plans take this month, then the oldest
    const recover = items.filter((i) => num(i.advance_recovery) > 0);
    const open = await openAdvances(tx, recover.map((i) => partyOf(i.employee)));
    const uses: { itemId: string; advance: OpenAdvance; amount: number }[] = [];
    for (const i of recover) uses.push(...takeBack(open.filter((a) => a.party_id === partyOf(i.employee)), num(i.advance_recovery), employeeName(i.employee), run.month).map((u) => ({ itemId: i.id, ...u })));
    const held = await holdingAccounts(tx, uses.map((u) => u.advance.id));

    const label = monthName(run.month);
    const lines = payrollPosting({
      label,
      people: items.map((i) => ({
        driver: !!i.employee.driverId, gross: num(i.gross), net: num(i.net), gosi_employee: num(i.gosi_employee), gosi_employer: num(i.gosi_employer),
        deductions: payR2(num(i.fixed_deduction) + num(i.other_deduction) + num(i.charge_deduction)),
      })),
      advances: uses.map((u) => ({ accountId: held.get(u.advance.id)!, amount: u.amount })),
      accounts: {
        salaryExpense: s.salaryExpenseAccountId, driverExpense: s.driverExpenseAccountId ?? s.salaryExpenseAccountId, salaryPayable: s.salaryPayableAccountId,
        gosiExpense: s.gosiExpenseAccountId, gosiPayable: s.gosiPayableAccountId, deduction: s.deductionAccountId,
      },
    });
    if (lines.length < 2) throw new AccountingError('There is nothing to pay in this payroll.', 'EMPTY_PAYROLL', 400);
    const entry = await postEntry(tx, { date: monthEnd(run.month), memo: `Payroll ${label}: ${items.length} ${items.length === 1 ? 'person' : 'people'}`, source: PAYROLL_SOURCE, sourceId: run.id, reference: run.ref_id, lines, userId });

    for (const u of uses) await useAdvance(tx, u.advance, u.amount, { payrollItemId: u.itemId }, entry, userId);
    await tx.salaryChargeTake.createMany({ data: items.flatMap((i) => (charges.get(i.employeeId) ?? []).map((c) => ({ chargeId: c.id, payrollItemId: i.id, amount: c.amount }))) });
    return tx.payrollRun.update({
      where: { id },
      data: {
        status: net > 0 ? 'Approved' : 'Paid', journalEntryId: entry.id, approved_by: userId, approved_at: new Date(),
        salaryPayableAccountId: s.salaryPayableAccountId, gosiPayableAccountId: s.gosiPayableAccountId,
      },
    });
  }, { timeout: 60_000 });
}

/** Back to a draft: the entry is reversed and advances get their balance back. Payments must be undone first. */
export async function reopenRun(id: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PayrollRun" WHERE id = ${id}::uuid FOR UPDATE`;
    const run = await tx.payrollRun.findUnique({ where: { id }, include: { payments: { where: { undone_at: null } } } });
    if (!run) throw new AccountingError('Payroll not found', 'NOT_FOUND', 404);
    if (run.status === 'Draft') throw new AccountingError('This payroll is already a draft.', 'NOT_APPROVED', 409);
    if (run.payments.length) throw new AccountingError('Undo its payments first.', 'HAS_PAYMENTS', 409);
    await reverseEntry(tx, run.journalEntryId, userId, `Payroll ${monthName(run.month)} reopened`);
    await giveBackAdvances(tx, { payrollItem: { runId: id } });
    await tx.salaryChargeTake.deleteMany({ where: { payrollItem: { runId: id } } });
    return tx.payrollRun.update({ where: { id }, data: { status: 'Draft', journalEntryId: null, approved_at: null, approved_by: null, salaryPayableAccountId: null, gosiPayableAccountId: null } });
  });
}

export async function deleteRun(id: string) {
  await prisma.$transaction(async (tx) => {
    const run = await draftRun(tx, id);
    await tx.payrollPayment.deleteMany({ where: { runId: run.id } }); // only undone ones can be left on a draft
    await tx.payrollRun.delete({ where: { id: run.id } });
  });
}

export interface PayInput { kind: 'Salary' | 'GOSI'; item_ids?: string[]; payment_account_id: string; paid_date: string; reference?: string | null }

export async function payRun(id: string, b: PayInput, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PayrollRun" WHERE id = ${id}::uuid FOR UPDATE`;
    const run = await tx.payrollRun.findUnique({ where: { id }, include: { items: { where: { included: true } }, payments: { where: { undone_at: null, kind: 'GOSI' } } } });
    if (!run) throw new AccountingError('Payroll not found', 'NOT_FOUND', 404);
    if (run.status === 'Draft') throw new AccountingError('Approve the payroll before paying it.', 'NOT_APPROVED', 409);
    const bank = await tx.bankAccount.findFirst({ where: { accountId: b.payment_account_id, deletedAt: null, isActive: true } });
    if (!bank) throw new AccountingError('Paid from must be an active bank or cash account', 'NOT_A_BANK_ACCOUNT', 400);

    const unpaid = run.items.filter((i) => !i.paymentId && num(i.net) > 0);
    const wanted = new Set(b.item_ids ?? []);
    const chosen = b.kind === 'Salary' ? unpaid.filter((i) => wanted.has(i.id)) : [];
    if (b.kind === 'Salary' && (!chosen.length || chosen.length !== wanted.size)) throw new AccountingError('Some of these people are already paid. Refresh the page and choose again.', 'ALREADY_PAID', 409);
    if (b.kind === 'GOSI' && run.payments.length) throw new AccountingError('GOSI for this month is already paid.', 'ALREADY_PAID', 409);
    const amount = b.kind === 'Salary' ? payR2(chosen.reduce((t, i) => t + num(i.net), 0)) : payR2(run.items.reduce((t, i) => t + num(i.gosi_employee) + num(i.gosi_employer), 0));
    const owedTo = b.kind === 'Salary' ? run.salaryPayableAccountId : run.gosiPayableAccountId;
    if (!(amount > 0) || !owedTo) throw new AccountingError('There is nothing to pay.', 'NOTHING_TO_PAY', 400);

    const payment = await tx.payrollPayment.create({ data: { runId: id, kind: b.kind, amount, paid_date: new Date(b.paid_date), paymentAccountId: b.payment_account_id, reference: b.reference || null, created_by: userId } });
    const label = b.kind === 'Salary' ? `Salaries paid ${monthName(run.month)}` : `GOSI paid ${monthName(run.month)}`;
    const entry = await postEntry(tx, {
      date: b.paid_date, memo: b.kind === 'Salary' ? `${label}: ${chosen.length} ${chosen.length === 1 ? 'person' : 'people'}` : label,
      source: PAYROLL_PAYMENT_SOURCE, sourceId: run.id, reference: b.reference || run.ref_id, userId,
      lines: [{ accountId: owedTo, debit: amount, credit: 0, description: label }, { accountId: b.payment_account_id, debit: 0, credit: amount, description: label }],
    });
    await tx.payrollPayment.update({ where: { id: payment.id }, data: { journalEntryId: entry.id } });
    if (b.kind === 'Salary') {
      await tx.payrollItem.updateMany({ where: { id: { in: chosen.map((i) => i.id) } }, data: { paymentId: payment.id } });
      if (chosen.length === unpaid.length) await tx.payrollRun.update({ where: { id }, data: { status: 'Paid' } });
    }
    return { id: payment.id, amount };
  });
}

export async function undoPayment(paymentId: string, userId?: string | null) {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.payrollPayment.updateMany({ where: { id: paymentId, undone_at: null }, data: { undone_at: new Date() } });
    if (!claimed.count) throw new AccountingError('This payment is already undone.', 'NOT_FOUND', 404);
    const p = await tx.payrollPayment.findUniqueOrThrow({ where: { id: paymentId }, include: { run: true } });
    await reverseEntry(tx, p.journalEntryId, userId, `Undo: ${p.kind === 'GOSI' ? 'GOSI' : 'salaries'} paid ${monthName(p.run.month)}`);
    if (p.kind === 'Salary') {
      await tx.payrollItem.updateMany({ where: { paymentId }, data: { paymentId: null } });
      await tx.payrollRun.update({ where: { id: p.runId }, data: { status: 'Approved' } });
    }
    return p.run;
  });
}

/** Everything the payroll page shows for one month. */
export async function runDetail(id: string) {
  const run = await prisma.payrollRun.findUnique({
    where: { id },
    include: { items: { include: { employee: { select: employeeSelect }, chargeTakes: { include: { charge: { select: { id: true, reason: true } } } } } }, payments: { orderBy: { createdAt: 'asc' }, include: { _count: { select: { items: true } } } } },
  });
  if (!run) throw new AccountingError('Payroll not found', 'NOT_FOUND', 404);
  const tz = await companyTz();
  const draft = run.status === 'Draft';
  const end = new Date(monthEnd(run.month));
  const [advances, people, settings, period, accounts, salaryExpenses, entry] = await Promise.all([
    draft ? openAdvances(prisma, run.items.map((i) => partyOf(i.employee))) : [],
    draft ? employedIn(prisma, run.month) : [],
    getPayrollSettings(),
    prisma.accountingPeriod.findFirst({ where: { status: 'Open', start_date: { lte: end }, end_date: { gte: end } }, select: { id: true } }),
    prisma.account.findMany({ where: { id: { in: run.payments.map((p) => p.paymentAccountId) } }, select: { id: true, account_code: true, name: true } }),
    // Entered by hand for the same month: the salary would count twice
    prisma.expense.aggregate({ where: { deletedAt: null, category: 'Salary', expense_date: { gte: new Date(`${monthStart(run.month)}T00:00:00Z`), lte: new Date(`${monthEnd(run.month)}T23:59:59Z`) } }, _count: true, _sum: { amount: true } }),
    run.journalEntryId ? prisma.journalEntry.findUnique({ where: { id: run.journalEntryId }, select: { id: true, ref_id: true } }) : null,
  ]);
  const ids = run.items.map((i) => i.employeeId);
  const [charges, worked, tripPay] = await Promise.all([
    draft ? chargesIn(prisma, run.month, ids) : null,
    prisma.employeeDayWorked.groupBy({ by: ['employeeId'], where: { employeeId: { in: ids }, day: { gte: new Date(monthStart(run.month)), lte: end } }, _count: true }),
    tripPayIn(run.month),
  ]);
  const driverIds = new Set(run.items.map((i) => i.employee.driverId));
  const otherTripPay = [...(tripPay ?? [])].filter(([d]) => !driverIds.has(d)).map(([, t]) => t);
  const inRun = new Set(ids);
  const outside = people.filter((e) => !inRun.has(e.id));
  const salaries = outside.length ? await salariesOf(prisma, outside) : new Map();
  const rules = rulesOf(settings);
  const items = run.items
    .map((i) => ({
      id: i.id, employee_id: i.employeeId, name: employeeName(i.employee), ref_id: i.employee.ref_id, job_title: i.employee.job_title, department: i.employee.department,
      photo: i.employee.driver?.avatar_url ?? null, is_driver: !!i.employee.driverId, pay_method: i.employee.pay_method, has_iban: !!i.employee.iban, included: i.included, note: i.note,
      ...Object.fromEntries(ITEM_NUMBERS.map((k) => [k, num(i[k])])) as Record<(typeof ITEM_NUMBERS)[number], number>,
      open_advances: payR2(advances.filter((a) => a.party_id === partyOf(i.employee)).reduce((t, a) => t + num(a.remaining_amount), 0)),
      payment_id: i.paymentId,
      charges: charges ? charges.get(i.employeeId) ?? [] : i.chargeTakes.map((t) => ({ id: t.charge.id, reason: t.charge.reason, amount: num(t.amount) })),
      /** Days off they came to work on: a reminder to add overtime. */
      days_off_worked: worked.find((w) => w.employeeId === i.employeeId)?._count ?? 0,
      driver_id: i.employee.driverId,
      /** Earned on trips this month. Paid in Driver pay, never part of this payroll's net. */
      trip_pay: (i.employee.driverId && tripPay?.get(i.employee.driverId)) || null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: run.id, ref_id: run.ref_id, month: run.month, month_end: monthEnd(run.month), status: run.status, approved_at: run.approved_at, entry, items,
    payments: run.payments.map((p) => {
      const a = accounts.find((x) => x.id === p.paymentAccountId);
      return { id: p.id, kind: p.kind, amount: num(p.amount), paid_date: day(p.paid_date), people: p._count.items, reference: p.reference, account: a ? `${a.account_code} ${a.name}` : null, journal_entry_id: p.journalEntryId, undone: !!p.undone_at };
    }),
    /** False when Driver pay is switched off. */
    has_trip_pay: !!tripPay,
    /** Drivers with trip pay this month who are not in this payroll. */
    other_trip_pay: { drivers: otherTripPay.length, earned: payR2(otherTripPay.reduce((t, x) => t + x.earned, 0)), owed: payR2(otherTripPay.reduce((t, x) => t + x.owed, 0)) },
    /** Employed this month but not in the payroll. */
    missing: outside.map((e) => ({ employee_id: e.id, name: employeeName(e), has_salary: (salaries.get(e.id) ?? []).some((s: any) => { const p = toPackage(s, tz); return p.effective_from <= monthEnd(run.month) && (!p.effective_to || p.effective_to >= monthStart(run.month)); }) })),
    salary_expenses: { count: salaryExpenses._count, amount: num(salaryExpenses._sum.amount) },
    period_open: !!period,
    accounts_ready: !!(settings.salaryExpenseAccountId && settings.salaryPayableAccountId && settings.gosiExpenseAccountId && settings.gosiPayableAccountId),
    rules,
  };
}
export const ITEM_NUMBERS = [
  'overtime_hours', 'bonus', 'absent_days', 'leave_days', 'other_deduction', 'charge_deduction', 'advance_recovery', 'planned_recovery', 'days_paid', 'base_salary', 'housing_allowance', 'transport_allowance',
  'food_allowance', 'other_allowance', 'overtime_amount', 'absence_amount', 'fixed_deduction', 'gosi_employee', 'gosi_employer', 'gross', 'net',
] as const;

/** A Salary expense for a month that already has an approved payroll would count the cost twice. */
export async function salaryExpenseProblem(category: string, date: Date): Promise<string | null> {
  if (category !== 'Salary') return null;
  const month = date.toISOString().slice(0, 7);
  const run = await prisma.payrollRun.findFirst({ where: { month, status: { not: 'Draft' } }, select: { id: true } });
  return run ? `Salaries for ${monthName(month)} are already in HR & Payroll. Add extra pay there as a bonus, so it isn’t counted twice.` : null;
}
