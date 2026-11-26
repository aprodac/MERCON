import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { logAuditEvent } from '../services/auditService';
import { AccountingError } from '../utils/accountingEngine';
import {
  applySupplierCredit,
  issueSupplierCredit,
  recordSupplierRefund,
  removeSupplierCreditApplication,
  voidSupplierCredit,
  voidSupplierRefund,
} from '../utils/supplierCreditEngine';

/** Supplier credits (debit notes / purchase returns) and supplier refunds — roadmap 1.3. */

const fail = (res: Response, error: any, what: string) => {
  if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
  logger.error({ err: error }, `Failed to ${what}`);
  return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
};
const userOf = (req: Request) => (req as any).user?.id as string | undefined;

const refundOut = (r: any, c?: any) => ({
  id: r.id,
  ref_id: r.ref_id,
  credit_id: r.creditId,
  credit_ref: c?.ref_id ?? r.credit?.ref_id ?? null,
  bill_ref: c?.bill?.ref_id ?? r.credit?.bill?.ref_id ?? null,
  supplier_name: c ? supplierName(c) : r.credit ? supplierName(r.credit) : null,
  amount: Number(r.amount),
  refund_date: r.refund_date,
  account_id: r.accountId,
  account_name: r.account?.name ?? null,
  payment_method: r.payment_method,
  reference: r.reference,
  notes: r.notes,
  status: r.status,
  journal_entry_id: r.journalEntryId,
  voided_at: r.voidedAt,
});

const supplierName = (c: any): string | null => c.bill?.provider?.name ?? c.payee_name ?? null;

const creditOut = (c: any) => ({
  id: c.id,
  ref_id: c.ref_id,
  bill_id: c.billId,
  bill_ref: c.bill?.ref_id ?? null,
  provider_id: c.providerId,
  supplier_name: supplierName(c),
  credit_date: c.credit_date,
  reason: c.reason,
  status: c.status,
  subtotal: Number(c.subtotal),
  tax_amount: Number(c.tax_amount),
  total_amount: Number(c.total_amount),
  applied_amount: Number(c.applied_amount),
  refunded_amount: Number(c.refunded_amount),
  remaining_amount: Number(c.remaining_amount),
  journal_entry_id: c.journalEntryId,
  voided_at: c.voidedAt,
  lines: (c.lines ?? []).map((l: any) => ({
    description: l.description,
    account_id: l.accountId,
    account_name: l.account?.name ?? null,
    account_code: l.account?.account_code ?? null,
    amount: Number(l.amount),
    tax_rate: Number(l.tax_rate),
    tax_amount: Number(l.tax_amount),
  })),
  applications: (c.applications ?? []).map((a: any) => ({ id: a.id, bill_id: a.billId, bill_ref: a.bill?.ref_id ?? null, amount: Number(a.amount), applied_date: a.applied_date })),
  refunds: (c.refunds ?? []).map((r: any) => refundOut(r, c)),
});

const creditInclude = {
  lines: { include: { account: { select: { name: true, account_code: true } } } },
  bill: { select: { ref_id: true, provider: { select: { name: true } } } },
  applications: { include: { bill: { select: { ref_id: true } } }, orderBy: { applied_date: 'asc' as const } },
  refunds: { include: { account: { select: { name: true } } }, orderBy: { refund_date: 'asc' as const } },
};

/** GET /bills/supplier-credits (?bill_id, ?provider_id, ?payee_name, ?open_credit=1) */
export const listSupplierCredits = async (req: Request, res: Response) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const rows = await prisma.supplierCredit.findMany({
      where: {
        ...(q.bill_id ? { billId: q.bill_id } : {}),
        ...(q.provider_id ? { providerId: q.provider_id } : {}),
        ...(q.payee_name ? { providerId: null, payee_name: { equals: q.payee_name, mode: 'insensitive' as const } } : {}),
        ...(q.open_credit === '1' ? { status: 'Issued', remaining_amount: { gt: 0 } } : {}),
      },
      include: creditInclude,
      orderBy: [{ credit_date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ success: true, data: rows.map(creditOut) });
  } catch (error) {
    fail(res, error, 'list supplier credits');
  }
};

export const getSupplierCredit = async (req: Request, res: Response) => {
  try {
    const c = await prisma.supplierCredit.findUnique({ where: { id: String(req.params.creditId) }, include: creditInclude });
    if (!c) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Supplier credit not found' } });
    res.json({ success: true, data: creditOut(c) });
  } catch (error) {
    fail(res, error, 'load supplier credit');
  }
};

const issueSchema = z.object({
  credit_date: z.string().min(8),
  reason: z.string().trim().min(1, 'Say why the supplier credit is issued').max(500),
  lines: z
    .array(z.object({ description: z.string().trim().min(1).max(300), account_id: z.string().uuid('Pick the cost account each line reduces'), amount: z.number().positive(), tax_rate: z.number().min(0).max(100) }))
    .min(1, 'Add at least one line'),
});

/** POST /bills/:id/supplier-credits — issue a debit note / purchase return against a bill. */
export const createSupplierCredit = async (req: Request, res: Response) => {
  try {
    const p = issueSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: p.error.issues[0].message } });
    const c = await issueSupplierCredit({
      billId: String(req.params.id),
      creditDate: p.data.credit_date,
      reason: p.data.reason,
      lines: p.data.lines.map((l) => ({ description: l.description, accountId: l.account_id, amount: l.amount, tax_rate: l.tax_rate })),
      userId: userOf(req),
    });
    await logAuditEvent({ req, action: 'SUPPLIER_CREDIT_ISSUED', entityType: 'Bill', entityId: c.billId, metadata: { ref_id: c.ref_id, total: Number(c.total_amount), remaining: Number(c.remaining_amount) } });
    const full = await prisma.supplierCredit.findUnique({ where: { id: c.id }, include: creditInclude });
    res.status(201).json({ success: true, data: creditOut(full) });
  } catch (error) {
    fail(res, error, 'issue supplier credit');
  }
};

export const voidSupplierCreditHandler = async (req: Request, res: Response) => {
  try {
    const c = await voidSupplierCredit(String(req.params.creditId), userOf(req));
    await logAuditEvent({ req, action: 'SUPPLIER_CREDIT_VOIDED', entityType: 'Bill', entityId: c.billId, metadata: { ref_id: c.ref_id } });
    res.json({ success: true, data: { id: c.id, status: c.status } });
  } catch (error) {
    fail(res, error, 'void supplier credit');
  }
};

const applySchema = z.object({ bill_id: z.string().uuid('Pick the bill'), amount: z.number().positive(), applied_date: z.string().min(8) });

export const applySupplierCreditHandler = async (req: Request, res: Response) => {
  try {
    const p = applySchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: p.error.issues[0].message } });
    const a = await applySupplierCredit({ creditId: String(req.params.creditId), billId: p.data.bill_id, amount: p.data.amount, appliedDate: p.data.applied_date, userId: userOf(req) });
    await logAuditEvent({ req, action: 'SUPPLIER_CREDIT_APPLIED', entityType: 'Bill', entityId: a.billId, metadata: { creditId: a.creditId, amount: Number(a.amount) } });
    res.status(201).json({ success: true, data: { id: a.id, bill_id: a.billId, amount: Number(a.amount) } });
  } catch (error) {
    fail(res, error, 'apply supplier credit');
  }
};

export const removeSupplierCreditApplicationHandler = async (req: Request, res: Response) => {
  try {
    const a = await removeSupplierCreditApplication(String(req.params.applicationId), userOf(req));
    await logAuditEvent({ req, action: 'SUPPLIER_CREDIT_UNAPPLIED', entityType: 'Bill', entityId: a.billId, metadata: { creditId: a.creditId, amount: Number(a.amount) } });
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'remove supplier credit use');
  }
};

const refundSchema = z.object({
  amount: z.number().positive(),
  refund_date: z.string().min(8),
  account_id: z.string().uuid('Pick the bank or cash account the money came into'),
  payment_method: z.string().trim().max(60).nullish(),
  reference: z.string().trim().max(120).nullish(),
  notes: z.string().trim().max(1000).nullish(),
});

export const createSupplierRefund = async (req: Request, res: Response) => {
  try {
    const p = refundSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: p.error.issues[0].message } });
    const d = p.data;
    const r = await recordSupplierRefund({ creditId: String(req.params.creditId), amount: d.amount, refundDate: d.refund_date, accountId: d.account_id, paymentMethod: d.payment_method, reference: d.reference, notes: d.notes, userId: userOf(req) });
    await logAuditEvent({ req, action: 'SUPPLIER_REFUND_RECORDED', entityType: 'SupplierRefund', entityId: r.id, metadata: { ref_id: r.ref_id, creditId: r.creditId, amount: Number(r.amount) } });
    res.status(201).json({ success: true, data: refundOut(r) });
  } catch (error) {
    fail(res, error, 'record supplier refund');
  }
};

export const listSupplierRefunds = async (_req: Request, res: Response) => {
  try {
    const rows = await prisma.supplierRefund.findMany({
      include: { account: { select: { name: true } }, credit: { select: { ref_id: true, payee_name: true, bill: { select: { ref_id: true, provider: { select: { name: true } } } } } } },
      orderBy: [{ refund_date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ success: true, data: rows.map((r) => refundOut(r)) });
  } catch (error) {
    fail(res, error, 'list supplier refunds');
  }
};

export const voidSupplierRefundHandler = async (req: Request, res: Response) => {
  try {
    const r = await voidSupplierRefund(String(req.params.refundId), userOf(req));
    await logAuditEvent({ req, action: 'SUPPLIER_REFUND_VOIDED', entityType: 'SupplierRefund', entityId: r.id, metadata: { ref_id: r.ref_id } });
    res.json({ success: true, data: { id: r.id, status: r.status } });
  } catch (error) {
    fail(res, error, 'void supplier refund');
  }
};
