/**
 * POST /job-orders/:id/bill-partners (Multi-service phase 4, module job-orders + finance, Admin +
 * Operator) — draft what we owe each partner for the equipment and manpower they supplied on this
 * order. One draft supplier bill per partner, a line per finished work entry not on a bill yet, at
 * the partner cost on the order: from the client-signed timesheets when there are any (hours or
 * person-days, with who worked), else the work's own units × people. Lines are added to the
 * partner's draft bill from this order if there is one, so a second run only brings what is new.
 * Each line carries source 'JobOrderWork' + the work's id: a work entry can be on one live bill only
 * (here, and again at approval). Lines start on the default expense account (or the account partner
 * costs already go to); the bill is checked and approved on the Bills page as usual.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { logAuditEvent } from '../services/auditService';
import { getEnabledModules } from './settingsController';
import { nextBillRefId } from '../utils/refId';
import { workMoney } from '../services/jobOrders/engine';
import { PARTNER_SOURCE, billTotals, partnerBillsOf, partnerExpenseAccount, partnerLineText } from '../services/jobOrders/partnerBills';
import { peopleText, signedSummary, ymdOf, type SheetRate } from '../services/jobOrders/timesheet';
import { OrderError, fail, findOrderId, loadOrder, userId } from './jobOrderController';

export const billPartnersBody = z.object({
  /** Only this partner; empty = every partner with something to bill. */
  provider_id: z.string().uuid().optional().nullable(),
  /** VAT the partner charges, % (Saudi standard 15). */
  tax_rate: z.coerce.number().refine((v) => v === 0 || v === 15, 'VAT is 15% or 0%').default(15),
});

const num = (d: unknown) => (d == null ? null : Number(d));

export const billJobOrderPartners = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const body = req.body as z.infer<typeof billPartnersBody>;
    if (!(await getEnabledModules()).has('finance')) throw new OrderError(403, 'MODULE_DISABLED', 'Finance (bills) is switched off on this deployment.');
    const order = await prisma.jobOrder.findUniqueOrThrow({
      where: { id },
      select: {
        ref_id: true, status: true,
        lines: {
          where: { fulfilment: 'ThirdParty', service: { not: 'Transport' }, providerId: body.provider_id ? body.provider_id : { not: null } },
          orderBy: { line_no: 'asc' },
          include: {
            provider: { select: { id: true, name: true } },
            works: {
              where: { status: 'Done' },
              orderBy: { work_no: 'asc' },
              include: {
                timesheets: { select: { day: true, hours: true, label: true, worker: { select: { id: true, name: true, cost_per_hour: true, cost_per_day: true } } } },
                signoffs: { select: { day: true } },
              },
            },
          },
        },
      },
    });
    if (order.status === 'Draft') throw new OrderError(409, 'NOT_CONFIRMED', 'Confirm the order first.');

    const onBills = await partnerBillsOf(order.lines.flatMap((l) => l.works.map((w) => w.id)));
    type NewLine = { workId: string; description: string; amount: number };
    const byPartner = new Map<string, { name: string; lines: NewLine[] }>();
    const noCost: string[] = [];
    for (const l of order.lines) {
      const plan = {
        service: l.service, quantity: l.quantity, rate_unit: l.rate_unit, planned_units: num(l.planned_units), unit_price: num(l.unit_price),
        unit_cost: num(l.unit_cost), fulfilment: l.fulfilment, driver_payout: num(l.driver_payout),
      };
      for (const w of l.works) {
        if (onBills.has(w.id)) continue;
        const signed = new Set(w.signoffs.map((x) => ymdOf(x.day)));
        const sheet = signedSummary(
          { rate_unit: l.rate_unit as SheetRate, fulfilment: l.fulfilment, unit_cost: num(l.unit_cost) },
          w.timesheets.map((r) => ({ day: ymdOf(r.day), hours: Number(r.hours), label: r.label, worker: r.worker ? { id: r.worker.id, name: r.worker.name, cost_per_hour: num(r.worker.cost_per_hour), cost_per_day: num(r.worker.cost_per_day) } : null })),
          signed,
        );
        const amount = workMoney(plan as any, { status: w.status, headcount: w.headcount, actual_units: num(w.actual_units), sheet }).subcontract;
        const what = l.resource_type || l.service;
        if (!(amount > 0)) { noCost.push(`${what} ${w.work_no}`); continue; }
        const units = sheet ? sheet.units
          : l.rate_unit === 'Job' ? 1 : Math.round((num(w.actual_units) ?? num(l.planned_units) ?? 0) * Math.max(1, w.headcount) * 100) / 100;
        const p = byPartner.get(l.provider!.id) ?? { name: l.provider!.name, lines: [] };
        p.lines.push({
          workId: w.id,
          amount: Math.round(amount * 100) / 100,
          description: partnerLineText({
            order_ref: order.ref_id, what, work_no: w.work_no, resource_label: w.resource_label, rate_unit: l.rate_unit, units,
            unit_cost: num(l.unit_cost) ?? 0, days_signed: sheet?.days_signed ?? null, people_text: sheet ? peopleText(l.rate_unit as SheetRate, sheet.people) : null, site: l.site_name,
          }),
        });
        byPartner.set(l.provider!.id, p);
      }
    }
    if (!byPartner.size) {
      throw new OrderError(409, 'NOTHING_TO_BILL', noCost.length
        ? `Nothing to bill: ${noCost.join(', ')} ${noCost.length === 1 ? 'has' : 'have'} no partner cost. Set the cost on the order first.`
        : 'Nothing to bill yet: partners\' equipment and crews must be marked done, and not already on a bill.');
    }

    const accountId = await partnerExpenseAccount();
    const by = userId(req);
    const out: { id: string; ref_id: string | null; provider: string; added: number; amount: number; total_amount: number; updated: boolean }[] = [];
    const orderWorkIds = (await prisma.jobOrderWork.findMany({ where: { line: { orderId: id } }, select: { id: true } })).map((w) => w.id);

    for (const [providerId, p] of byPartner) {
      const added = Math.round(p.lines.reduce((a, x) => a + x.amount, 0) * 100) / 100;
      // The partner's draft bill already made from this order, if any: add to it.
      const draft = await prisma.bill.findFirst({
        where: { providerId, status: 'Draft', lines: { some: { source_type: PARTNER_SOURCE, source_id: { in: orderWorkIds } } } },
        orderBy: { createdAt: 'asc' },
      });
      const lineData = p.lines.map((x) => ({ source_type: PARTNER_SOURCE, source_id: x.workId, accountId, description: x.description, amount: x.amount }));
      const bill = await prisma.$transaction(async (tx) => {
        // Re-check inside the transaction: someone may have billed the same work a moment ago.
        const taken = await tx.billLine.findFirst({ where: { source_type: PARTNER_SOURCE, source_id: { in: p.lines.map((x) => x.workId) }, bill: { status: { not: 'Void' } } }, select: { bill: { select: { ref_id: true } } } });
        if (taken) throw new OrderError(409, 'ALREADY_BILLED', `Some of this work was just put on ${taken.bill.ref_id ?? 'a bill'}. Refresh and try again.`);
        if (draft) {
          const t = billTotals({ subtotal: Number(draft.subtotal), tax_amount: Number(draft.tax_amount), paid_amount: Number(draft.paid_amount), credited_amount: Number(draft.credited_amount) }, added, body.tax_rate);
          return tx.bill.update({ where: { id: draft.id }, data: { ...t, updated_by: by, lines: { create: lineData } }, select: { id: true, ref_id: true, total_amount: true } });
        }
        const t = billTotals({ subtotal: 0, tax_amount: 0, paid_amount: 0, credited_amount: 0 }, added, body.tax_rate);
        return tx.bill.create({
          data: {
            ref_id: await nextBillRefId(tx), providerId, bill_date: new Date(), status: 'Draft', paid_amount: 0, currency: 'SAR',
            ...t, created_by: by, lines: { create: lineData },
          },
          select: { id: true, ref_id: true, total_amount: true },
        });
      });
      out.push({ id: bill.id, ref_id: bill.ref_id, provider: p.name, added: p.lines.length, amount: added, total_amount: Number(bill.total_amount), updated: !!draft });
      await logAuditEvent({
        req, action: draft ? 'PARTNER_BILL_DRAFT_UPDATED' : 'PARTNER_BILL_DRAFTED', entityType: 'Bill', entityId: bill.id,
        metadata: { ref_id: bill.ref_id, job_order: order.ref_id, partner: p.name, lines: p.lines.length, amount: added, tax_rate: body.tax_rate },
      });
    }

    res.json({
      success: true, data: await loadOrder(id), bills: out, no_cost: noCost,
      // No expense account could be picked: the bills can't be approved until Finance settings has a default expense account.
      needs_account: !accountId,
    });
  } catch (err) {
    fail(res, err, 'draft the partner bills');
  }
};
