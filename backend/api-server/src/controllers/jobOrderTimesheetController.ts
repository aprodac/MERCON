/**
 * Daily timesheets on job order work (Multi-service phase 3, module job-orders, Admin + Operator).
 * The site supervisor fills one day for the whole crew (each person's start, finish, break, hours;
 * a machine's own hours on equipment), the client signs that day on the phone or screen, and the
 * signed days are what the order bills and costs (services/jobOrders/timesheet.ts).
 *
 *   GET    /job-orders/:id/work/:workId/timesheets              every day, the crew, the days to fill
 *   PUT    /job-orders/:id/work/:workId/timesheets/:day         replace one day's rows
 *   POST   /job-orders/:id/work/:workId/timesheets/:day/sign    the client's name + signature
 *   DELETE /job-orders/:id/work/:workId/timesheets/:day/sign    take the signature off (reason)
 *
 * A signed day is locked until its signature is taken off; work already on an invoice is locked
 * altogether. Saving the first day of planned work starts it.
 */
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { logAuditEvent } from '../services/auditService';
import { deploymentTimezone } from '../services/sameDayTrips';
import { workDays } from '../services/jobOrders/crew';
import { hoursFromTimes, instantOf, minutesOf, signedSummary, ymdOf, type SheetRate } from '../services/jobOrders/timesheet';
import { OrderError, fail, findOrderId, loadOrder, userId } from './jobOrderController';
import { partnerBillsOf } from '../services/jobOrders/partnerBills';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const time = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:00').optional().nullable();
/** Signature images are small: a PNG from the web pad or an SVG path from the phone. */
const MAX_SIGNATURE = 400_000;

export const dayParams = z.object({ id: z.string().min(1).max(64), workId: z.string().uuid(), day: z.string().regex(DAY, 'Use a day like 2026-12-02') });

export const timesheetDayBody = z.object({
  rows: z.array(z.object({
    /** A crew member; empty with a label = the machine itself, or someone not in the register. */
    worker_id: z.string().uuid().optional().nullable(),
    label: z.string().trim().max(80).optional().nullable(),
    start_time: time,
    end_time: time,
    break_minutes: z.coerce.number().int().min(0).max(600).optional(),
    /** Typed hours; empty = worked out from the times less the break. */
    hours: z.coerce.number().min(0).max(24).optional().nullable(),
    notes: z.string().trim().max(300).optional().nullable(),
  })).max(200),
});

export const signBody = z.object({
  signer_name: z.string().trim().min(2, 'Who is signing?').max(120),
  signer_role: z.string().trim().max(80).optional().nullable(),
  signature: z.string().max(MAX_SIGNATURE, 'The signature is too large').refine((v) => /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(v), 'Sign in the box first'),
});

export const unsignBody = z.object({ reason: z.string().trim().min(3, 'Say why').max(300) });

/** The work entry with what the timesheet rules need. */
async function sheetWork(orderId: string, workId: string) {
  const work = await prisma.jobOrderWork.findFirst({
    where: { id: workId, line: { orderId } },
    include: {
      line: { select: { service: true, rate_unit: true, fulfilment: true, unit_cost: true, resource_type: true, order: { select: { status: true, ref_id: true } } } },
      members: { orderBy: [{ is_lead: 'desc' }, { createdAt: 'asc' }], select: { role: true, is_lead: true, worker: { select: { id: true, name: true, trade: true, provider: { select: { name: true } } } } } },
      invoiceLines: { where: { invoice: { status: { not: 'Void' } } }, select: { invoice: { select: { ref_id: true, status: true } } } },
    },
  });
  if (!work) throw new OrderError(404, 'NOT_FOUND', 'Work not found');
  if (work.line.service === 'Transport') throw new OrderError(400, 'VALIDATION_ERROR', 'Trips don\'t take timesheets.');
  return work;
}
type SheetWork = Awaited<ReturnType<typeof sheetWork>>;

/** Changes are refused on cancelled orders / work and once the work is on an invoice or a partner's bill. */
async function assertEditable(work: SheetWork) {
  if (work.line.order.status === 'Cancelled') throw new OrderError(409, 'NOT_CONFIRMED', 'This order is cancelled.');
  if (work.line.order.status === 'Draft') throw new OrderError(409, 'NOT_CONFIRMED', 'Confirm the order first.');
  if (work.status === 'Cancelled') throw new OrderError(409, 'BAD_STATE', 'This work is cancelled; reopen it first.');
  const billed = work.invoiceLines[0]?.invoice;
  if (billed) throw new OrderError(409, 'ALREADY_BILLED', `This work is on invoice ${billed.ref_id ?? ''} (${billed.status}). ${billed.status === 'Draft' ? 'Take it off the draft' : 'Void or credit the invoice'} before changing its timesheets.`);
  const bill = (await partnerBillsOf([work.id])).get(work.id);
  if (bill) throw new OrderError(409, 'ALREADY_BILLED', `The partner's bill ${bill.ref_id ?? ''} (${bill.status}) has this work. ${bill.status === 'Draft' ? 'Take it off the draft bill' : 'Void the bill'} before changing its timesheets.`);
}

const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);
const todayIn = (tz: string) => new Date().toLocaleDateString('en-CA', { timeZone: tz });

/** GET /job-orders/:id/work/:workId/timesheets */
export const getTimesheets = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const work = await sheetWork(id, String(req.params.workId));
    const tz = await deploymentTimezone();
    const [rows, signoffs] = await Promise.all([
      prisma.jobOrderTimesheet.findMany({
        where: { workId: work.id },
        orderBy: [{ day: 'asc' }, { createdAt: 'asc' }],
        include: { worker: { select: { id: true, name: true, trade: true, cost_per_hour: true, cost_per_day: true } } },
      }),
      prisma.jobOrderTimesheetSignoff.findMany({ where: { workId: work.id }, orderBy: { day: 'asc' } }),
    ]);
    const signerIds = [...new Set(signoffs.map((x) => x.signed_by).filter((v): v is string => !!v))];
    const users = signerIds.length ? await prisma.user.findMany({ where: { id: { in: signerIds } }, select: { id: true, name: true } }) : [];
    const userName = new Map(users.map((u) => [u.id, u.name]));
    const today = todayIn(tz);
    // Days to show: every day with rows or a signature, plus the work's own days up to today.
    const planned = workDays(work, tz).filter((d) => d <= today);
    const days = [...new Set([...planned, ...rows.map((r) => ymdOf(r.day)), ...signoffs.map((x) => ymdOf(x.day))])].sort();
    const signedSet = new Set(signoffs.map((x) => ymdOf(x.day)));
    const summary = signedSummary(
      { rate_unit: work.line.rate_unit as SheetRate, fulfilment: work.line.fulfilment, unit_cost: work.line.unit_cost == null ? null : Number(work.line.unit_cost) },
      rows.map((r) => ({ day: ymdOf(r.day), hours: Number(r.hours), label: r.label, worker: r.worker ? { id: r.worker.id, name: r.worker.name, cost_per_hour: r.worker.cost_per_hour == null ? null : Number(r.worker.cost_per_hour), cost_per_day: r.worker.cost_per_day == null ? null : Number(r.worker.cost_per_day) } : null })),
      signedSet,
    );
    const billed = work.invoiceLines[0]?.invoice ?? null;
    const partnerBill = (await partnerBillsOf([work.id])).get(work.id) ?? null;
    res.json({
      success: true,
      data: {
        work: { id: work.id, work_no: work.work_no, status: work.status, headcount: work.headcount, resource_label: work.resource_label, what: work.line.resource_type || work.line.service, service: work.line.service, rate_unit: work.line.rate_unit, order_ref: work.line.order.ref_id },
        crew: work.members.map((m) => ({ id: m.worker.id, name: m.worker.name, trade: m.worker.trade, role: m.role, is_lead: m.is_lead, provider: m.worker.provider?.name ?? null })),
        today,
        locked: billed ? `On invoice ${billed.ref_id ?? ''} (${billed.status})` : partnerBill ? `On the partner's bill ${partnerBill.ref_id ?? ''} (${partnerBill.status})` : work.status === 'Cancelled' ? 'This work is cancelled' : work.line.order.status !== 'Confirmed' ? 'This order isn\'t confirmed' : null,
        summary,
        days: days.map((d) => {
          const dayRows = rows.filter((r) => ymdOf(r.day) === d);
          const sign = signoffs.find((x) => ymdOf(x.day) === d);
          return {
            day: d,
            total_hours: Math.round(dayRows.reduce((a, r) => a + Number(r.hours), 0) * 100) / 100,
            rows: dayRows.map((r) => ({
              id: r.id, worker: r.worker ? { id: r.worker.id, name: r.worker.name, trade: r.worker.trade } : null, label: r.label,
              start_time: r.start_time, end_time: r.end_time, break_minutes: r.break_minutes, hours: Number(r.hours), notes: r.notes,
            })),
            signoff: sign ? {
              signer_name: sign.signer_name, signer_role: sign.signer_role, signed_at: sign.signed_at, signature: sign.signature,
              signed_by: sign.signed_by ? userName.get(sign.signed_by) ?? null : null,
            } : null,
          };
        }),
      },
    });
  } catch (err) {
    fail(res, err, 'load the timesheets');
  }
};

/** PUT /job-orders/:id/work/:workId/timesheets/:day — replace one day's rows ([] clears the day). */
export const saveTimesheetDay = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const day = String(req.params.day);
    const body = req.body as z.infer<typeof timesheetDayBody>;
    const work = await sheetWork(id, String(req.params.workId));
    await assertEditable(work);
    const tz = await deploymentTimezone();
    if (day > todayIn(tz)) throw new OrderError(400, 'VALIDATION_ERROR', 'That day hasn\'t come yet.');
    const signed = await prisma.jobOrderTimesheetSignoff.findUnique({ where: { workId_day: { workId: work.id, day: dayDate(day) } } });
    if (signed) throw new OrderError(409, 'DAY_SIGNED', `${signed.signer_name} signed this day. Take the signature off to change it.`);

    // Crew members, plus anyone already on this day's sheet (taken off the crew since).
    const existing = await prisma.jobOrderTimesheet.findMany({ where: { workId: work.id, day: dayDate(day) }, select: { workerId: true } });
    const allowed = new Set([...work.members.map((m) => m.worker.id), ...existing.map((e) => e.workerId).filter((v): v is string => !!v)]);
    const seen = new Set<string>();
    const data: Prisma.JobOrderTimesheetCreateManyInput[] = body.rows.map((r, i) => {
      const n = i + 1;
      if (r.worker_id) {
        if (!allowed.has(r.worker_id)) throw new OrderError(400, 'NOT_ON_CREW', `Row ${n}: name that person on the crew first.`);
        if (seen.has(r.worker_id)) throw new OrderError(400, 'VALIDATION_ERROR', `Row ${n}: the same person is listed twice.`);
        seen.add(r.worker_id);
      } else if (!r.label) {
        throw new OrderError(400, 'VALIDATION_ERROR', `Row ${n}: pick a crew member or say who / which machine.`);
      }
      const fromTimes = hoursFromTimes(r.start_time, r.end_time, r.break_minutes ?? 0);
      const hours = r.hours ?? fromTimes;
      if (hours == null) throw new OrderError(400, 'VALIDATION_ERROR', `Row ${n}: give the start and finish, or the hours.`);
      if ((r.start_time && minutesOf(r.start_time) == null) || (r.end_time && minutesOf(r.end_time) == null)) throw new OrderError(400, 'VALIDATION_ERROR', `Row ${n}: use times like 07:00.`);
      return {
        workId: work.id, day: dayDate(day), workerId: r.worker_id || null, label: r.worker_id ? null : r.label!,
        start_time: r.start_time || null, end_time: r.end_time || null, break_minutes: r.break_minutes ?? 0,
        hours: Math.round(hours * 100) / 100, notes: r.notes || null, created_by: userId(req), updated_by: userId(req),
      };
    });

    // Filling the first day of planned work starts it, from that day's earliest start.
    const starts = body.rows.map((r) => r.start_time).filter((t): t is string => !!t).sort();
    const startWork = work.status === 'Planned' && data.length > 0;
    await prisma.$transaction([
      prisma.jobOrderTimesheet.deleteMany({ where: { workId: work.id, day: dayDate(day) } }),
      ...(data.length ? [prisma.jobOrderTimesheet.createMany({ data })] : []),
      prisma.jobOrderWork.update({
        where: { id: work.id },
        // No clock times typed: the planned start's time of day.
        data: { updated_by: userId(req), ...(startWork ? { status: 'InProgress', actual_start: instantOf(day, starts[0] ?? (work.planned_start ? work.planned_start.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null), tz) } : {}) },
      }),
    ]);
    await logAuditEvent({
      req, action: 'JOB_ORDER_TIMESHEET_SAVED', entityType: 'JobOrder', entityId: id,
      metadata: { ref_id: work.line.order.ref_id, work_no: work.work_no, what: work.line.resource_type || work.line.service, day, rows: data.length, hours: data.reduce((a, r) => a + Number(r.hours), 0) },
    });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'save the timesheet');
  }
};

/** POST /job-orders/:id/work/:workId/timesheets/:day/sign — the client signs the day. */
export const signTimesheetDay = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const day = String(req.params.day);
    const body = req.body as z.infer<typeof signBody>;
    const work = await sheetWork(id, String(req.params.workId));
    await assertEditable(work);
    const rows = await prisma.jobOrderTimesheet.findMany({ where: { workId: work.id, day: dayDate(day) }, select: { hours: true } });
    if (!rows.length) throw new OrderError(400, 'NOTHING_TO_SIGN', 'Fill in the day\'s hours before the client signs.');
    try {
      await prisma.jobOrderTimesheetSignoff.create({
        data: { workId: work.id, day: dayDate(day), signer_name: body.signer_name, signer_role: body.signer_role || null, signature: body.signature, signed_by: userId(req) },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new OrderError(409, 'DAY_SIGNED', 'This day is already signed.');
      throw e;
    }
    await logAuditEvent({
      req, action: 'JOB_ORDER_TIMESHEET_SIGNED', entityType: 'JobOrder', entityId: id,
      metadata: { ref_id: work.line.order.ref_id, work_no: work.work_no, what: work.line.resource_type || work.line.service, day, signer: body.signer_name, role: body.signer_role ?? null, hours: rows.reduce((a, r) => a + Number(r.hours), 0) },
    });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'sign the timesheet');
  }
};

/** DELETE /job-orders/:id/work/:workId/timesheets/:day/sign — take the signature off, with a reason. */
export const unsignTimesheetDay = async (req: Request, res: Response) => {
  try {
    const id = await findOrderId(String(req.params.id));
    const day = String(req.params.day);
    const body = req.body as z.infer<typeof unsignBody>;
    const work = await sheetWork(id, String(req.params.workId));
    await assertEditable(work);
    const sign = await prisma.jobOrderTimesheetSignoff.findUnique({ where: { workId_day: { workId: work.id, day: dayDate(day) } } });
    if (!sign) throw new OrderError(404, 'NOT_FOUND', 'This day isn\'t signed.');
    await prisma.jobOrderTimesheetSignoff.delete({ where: { id: sign.id } });
    await logAuditEvent({
      req, action: 'JOB_ORDER_TIMESHEET_UNSIGNED', entityType: 'JobOrder', entityId: id,
      metadata: { ref_id: work.line.order.ref_id, work_no: work.work_no, day, signer: sign.signer_name, signed_at: sign.signed_at, reason: body.reason },
    });
    res.json({ success: true, data: await loadOrder(id) });
  } catch (err) {
    fail(res, err, 'take the signature off');
  }
};
