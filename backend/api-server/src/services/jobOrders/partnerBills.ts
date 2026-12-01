/**
 * Partner bills from job order work (Multi-service phase 4): what we owe a partner for the
 * equipment and manpower they supplied, drafted as a supplier bill. One line per finished work
 * entry, at the partner cost on the order — from the signed timesheets when there are any, else the
 * work's own units. A work entry is on at most one live (not void) bill: BillLine source
 * 'JobOrderWork' + the work's id, also guarded at approval (SOURCE_ALREADY_BILLED).
 */
import { prisma } from '../../db';

export const PARTNER_SOURCE = 'JobOrderWork';

export interface PartnerBillRef { id: string; ref_id: string | null; status: string }

/** The live partner bill each of these work entries is on. */
export async function partnerBillsOf(workIds: string[]): Promise<Map<string, PartnerBillRef>> {
  const out = new Map<string, PartnerBillRef>();
  if (!workIds.length) return out;
  const rows = await prisma.billLine.findMany({
    where: { source_type: PARTNER_SOURCE, source_id: { in: workIds }, bill: { status: { not: 'Void' } } },
    select: { source_id: true, bill: { select: { id: true, ref_id: true, status: true } } },
  });
  for (const r of rows) if (r.source_id) out.set(r.source_id, r.bill);
  return out;
}

/**
 * "ORD-0021 · Labourer 1 · 2 person-days at SAR 200 · 2 signed timesheets — Suresh Kumar 2 days":
 * what the line is for, so the partner's statement can be matched.
 */
export function partnerLineText(p: {
  order_ref: string | null; what: string; work_no: number; resource_label: string | null; rate_unit: string;
  units: number; unit_cost: number; days_signed: number | null; people_text: string | null; site: string | null;
}): string {
  const unit = p.rate_unit === 'Hour' ? `${p.units} h` : p.rate_unit === 'Day' ? `${p.units} ${p.days_signed != null ? 'person-' : ''}day${p.units === 1 ? '' : 's'}` : 'whole job';
  const head = [p.order_ref ?? 'Job order', `${p.what} ${p.work_no}`, p.resource_label, `${unit} at SAR ${p.unit_cost}`,
    p.days_signed != null ? `${p.days_signed} signed timesheet${p.days_signed === 1 ? '' : 's'}` : null, p.site].filter(Boolean).join(' · ');
  return p.people_text ? `${head} — ${p.people_text}` : head;
}

/** Bill totals after adding lines: VAT at the given rate on the added amount, kept on what was there. */
export function billTotals(existing: { subtotal: number; tax_amount: number; paid_amount: number; credited_amount: number }, added: number, taxRate: number) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const subtotal = r2(existing.subtotal + added);
  const tax_amount = r2(existing.tax_amount + added * (taxRate / 100));
  const total_amount = r2(subtotal + tax_amount);
  return { subtotal, tax_amount, total_amount, balance_due: r2(total_amount - existing.paid_amount - existing.credited_amount) };
}

/**
 * The expense account partner work is booked to: the default expense account in Settings, else
 * the account this company already uses most for partner (trip subcontract) bill lines, else the
 * one used most on any bill line. Null when none is found — the bill can't be approved until a
 * line has an account, so the caller says so.
 */
export async function partnerExpenseAccount(): Promise<string | null> {
  const settings = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { defaultExpenseAccountId: true } });
  if (settings?.defaultExpenseAccountId) return settings.defaultExpenseAccountId;
  for (const where of [{ source_type: { in: ['TripSubcontract', PARTNER_SOURCE] } }, {}]) {
    const top = await prisma.billLine.groupBy({
      by: ['accountId'],
      where: { ...where, accountId: { not: null }, account: { isActive: true, deletedAt: null, is_postable: true } },
      _count: { _all: true },
      orderBy: { _count: { accountId: 'desc' } },
      take: 1,
    });
    if (top[0]?.accountId) return top[0].accountId;
  }
  return null;
}
