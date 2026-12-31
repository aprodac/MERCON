import { Request, Response } from 'express';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { parseReportDateRange } from './financeReportsController';
import { computeARAgeing } from './ageingReportsController';
import { invoicePeriods } from '../utils/invoicePeriod';
import { loadCompanyLetterhead, pdfHeaders } from '../services/companyLetterhead';
import { renderTablePdf, type TablePdfRow } from '../services/tablePdf';
import { dayParts, dashDay } from '../services/letterheadKit';

/**
 * Customer statement of account (Tally "Ledger" / Zoho "Customer statement").
 * Movements on the customer's receivable: invoices issued (debit), payments and advance applications
 * (credit), and invoice voids (credit on the reversal date, so a void nets to zero like the ledger).
 * Credit notes credit it and refunds of their credit debit it, each with its void as the opposite
 * line. Using a credit note on another invoice moves nothing on the receivable, so it isn't a line.
 */

export type StatementLineType = 'Invoice' | 'Payment' | 'AdvanceApplied' | 'InvoiceVoided' | 'CreditNote' | 'CreditNoteVoided' | 'Refund' | 'RefundVoided';

export interface StatementLine {
  date: string;
  type: StatementLineType;
  ref: string | null;
  description: string;
  debit: number;
  credit: number;
  /** What the movement was for, as printed on the statement: "Trips November-2026". */
  remarks: string;
  payment_method: string | null;
  running_balance: number;
  document_id: string;
}

interface Movement {
  date: Date;
  type: StatementLineType;
  ref: string | null;
  description: string;
  debit: number;
  credit: number;
  document_id: string;
  remarks?: string;
  payment_method?: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Trips November-2026" when they are all in one month, else the first and last day. */
function periodText(p?: { trips_from: string | null; trips_to: string | null }): string {
  if (!p?.trips_from || !p.trips_to) return '';
  const [y, m] = p.trips_from.split('-');
  if (p.trips_to.startsWith(`${y}-${m}-`)) return `Trips ${MONTHS[Number(m) - 1]}-${y}`;
  const day = (d: string) => d.split('-').reverse().join('-');
  return `Trips ${day(p.trips_from)} to ${day(p.trips_to)}`;
}

/** Every receivable movement for one customer up to `to` (inclusive), oldest first. */
async function loadMovements(customerId: string, to: Date): Promise<Movement[]> {
  const invoices = await prisma.invoice.findMany({
    where: { customerId, status: { in: ['Issued', 'PartiallyPaid', 'Paid', 'Void'] }, invoice_date: { lte: to } },
    include: {
      payments: { where: { payment_date: { lte: to } } },
      advanceApplications: { where: { applied_date: { lte: to } }, include: { advance: { select: { ref_id: true } } } },
      journalEntry: { select: { status: true, reversedBy: { select: { entry_date: true } } } },
    },
  });

  const periods = await invoicePeriods(invoices.map((i) => i.id));
  const movements: Movement[] = [];
  for (const inv of invoices) {
    // A void only exists on the books if the invoice was issued (it has a journal entry)
    if (inv.status === 'Void' && !inv.journalEntry) continue;
    const ref = inv.ref_id;
    const total = Number(inv.total_amount || 0);

    movements.push({
      date: inv.invoice_date,
      type: 'Invoice',
      ref,
      description: `Invoice ${ref ?? ''}`.trim(),
      debit: total,
      credit: 0,
      document_id: inv.id,
      remarks: periodText(periods.get(inv.id)) || inv.po_number || inv.notes?.split('\n')[0].slice(0, 90) || '',
    });

    for (const p of inv.payments) {
      movements.push({
        date: p.payment_date,
        type: 'Payment',
        ref: p.reference || ref,
        description: `Payment received${p.payment_method ? ` · ${p.payment_method}` : ''} for ${ref ?? 'invoice'}`,
        debit: 0,
        credit: Number(p.amount || 0),
        document_id: inv.id,
        remarks: `Payment received for ${ref ?? 'invoice'}${p.reference ? ` (${p.reference})` : ''}`,
        payment_method: p.payment_method,
      });
    }

    for (const a of inv.advanceApplications) {
      movements.push({
        date: a.applied_date,
        type: 'AdvanceApplied',
        ref: a.advance?.ref_id ?? null,
        description: `Advance ${a.advance?.ref_id ?? ''} applied to ${ref ?? 'invoice'}`.replace(/\s+/g, ' '),
        debit: 0,
        credit: Number(a.amount || 0),
        document_id: inv.id,
      });
    }

    if (inv.status === 'Void') {
      // No void date is stored on Invoice — the reversal journal entry's date is the accounting date.
      const voidDate = inv.journalEntry?.reversedBy?.entry_date ?? inv.updatedAt;
      if (voidDate <= to) {
        movements.push({
          date: voidDate,
          type: 'InvoiceVoided',
          ref,
          description: `Invoice ${ref ?? ''} voided`.trim(),
          debit: 0,
          credit: total,
          document_id: inv.id,
        });
      }
    }
  }

  const [notes, refunds] = await Promise.all([
    prisma.creditNote.findMany({
      where: { customerId, credit_date: { lte: to }, journalEntryId: { not: null } },
      include: { invoice: { select: { ref_id: true } } },
    }),
    prisma.customerRefund.findMany({
      where: { customerId, refund_date: { lte: to }, journalEntryId: { not: null } },
      include: { creditNote: { select: { ref_id: true, invoiceId: true } } },
    }),
  ]);
  // Voids carry no reversal date of their own here: voidedAt is when it happened on the books.
  for (const n of notes) {
    const total = Number(n.total_amount || 0);
    movements.push({ date: n.credit_date, type: 'CreditNote', ref: n.ref_id, description: `Credit note ${n.ref_id ?? ''} on ${n.invoice?.ref_id ?? 'invoice'}: ${n.reason}`.replace(/\s+/g, ' '), debit: 0, credit: total, document_id: n.invoiceId, remarks: `Credit note: ${n.reason}${n.invoice?.ref_id ? ` (against ${n.invoice.ref_id})` : ''}` });
    if (n.status === 'Void' && n.voidedAt && n.voidedAt <= to) {
      movements.push({ date: n.voidedAt, type: 'CreditNoteVoided', ref: n.ref_id, description: `Credit note ${n.ref_id ?? ''} voided`.trim(), debit: total, credit: 0, document_id: n.invoiceId });
    }
  }
  for (const r of refunds) {
    const amount = Number(r.amount || 0);
    movements.push({ date: r.refund_date, type: 'Refund', ref: r.reference || r.ref_id, description: `Refund ${r.ref_id ?? ''} of credit note ${r.creditNote?.ref_id ?? ''}${r.payment_method ? ` · ${r.payment_method}` : ''}`.replace(/\s+/g, ' ').trim(), debit: amount, credit: 0, document_id: r.creditNote?.invoiceId ?? r.creditNoteId });
    if (r.status === 'Void' && r.voidedAt && r.voidedAt <= to) {
      movements.push({ date: r.voidedAt, type: 'RefundVoided', ref: r.ref_id, description: `Refund ${r.ref_id ?? ''} voided`.trim(), debit: 0, credit: amount, document_id: r.creditNote?.invoiceId ?? r.creditNoteId });
    }
  }

  return movements.sort((a, b) => a.date.getTime() - b.date.getTime() || a.debit - b.debit);
}

export async function buildCustomerStatement(customerId: string, dateFrom?: string, dateTo?: string) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, name: true, contact_phone: true, primary_contact_phone: true, whatsapp_number: true, payment_terms: true },
  });
  if (!customer) return null;

  const { fromDate, toDate } = await parseReportDateRange(dateFrom, dateTo);
  const to = toDate ?? new Date();

  const movements = await loadMovements(customer.id, to);

  let opening = 0;
  let running = 0;
  const lines: StatementLine[] = [];
  for (const m of movements) {
    if (fromDate && m.date < fromDate) {
      opening += m.debit - m.credit;
      continue;
    }
    if (lines.length === 0) running = opening;
    running += m.debit - m.credit;
    lines.push({
      date: m.date.toISOString(),
      type: m.type,
      ref: m.ref,
      description: m.description,
      remarks: m.remarks ?? m.description,
      payment_method: m.payment_method ?? null,
      debit: round2(m.debit),
      credit: round2(m.credit),
      running_balance: round2(running),
      document_id: m.document_id,
    });
  }
  const closing = lines.length > 0 ? running : opening;

  const [ageing, advances, openCredits] = await Promise.all([
    computeARAgeing({ asOf: to, customerId: customer.id }),
    prisma.advance.findMany({
      where: {
        party_type: 'Customer',
        party_id: customer.id,
        direction: 'Received',
        status: { in: ['Open', 'PartiallyApplied'] },
        advance_date: { lte: to },
      },
      select: { remaining_amount: true },
    }),
    prisma.creditNote.findMany({
      where: { customerId: customer.id, status: 'Issued', remaining_amount: { gt: 0 }, credit_date: { lte: to } },
      select: { remaining_amount: true },
    }),
  ]);
  const g = ageing.grand_total;

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.whatsapp_number || customer.contact_phone || customer.primary_contact_phone || null,
      payment_terms: customer.payment_terms ?? null,
    },
    date_from: fromDate ? fromDate.toISOString() : null,
    date_to: to.toISOString(),
    opening_balance: round2(opening),
    lines,
    total_debit: round2(lines.reduce((s, l) => s + l.debit, 0)),
    total_credit: round2(lines.reduce((s, l) => s + l.credit, 0)),
    closing_balance: round2(closing),
    ageing: {
      current: round2(g.current),
      days_1_30: round2(g.days_1_30),
      days_31_60: round2(g.days_31_60),
      days_61_90: round2(g.days_61_90),
      days_90_plus: round2(g.days_90_plus),
      total: round2(g.total),
    },
    unapplied_advances: round2(advances.reduce((s, a) => s + Number(a.remaining_amount || 0), 0)),
    // Credit notes with credit not yet used on an invoice or refunded (as of today, not `to`)
    unapplied_credits: round2(openCredits.reduce((s, n) => s + Number(n.remaining_amount || 0), 0)),
  };
}

export const getCustomerStatementLedger = async (req: Request, res: Response) => {
  try {
    const customerId = String(req.query.customer_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_CUSTOMER_ID', message: 'customer_id is required' } });
    }
    const data = await buildCustomerStatement(
      customerId,
      req.query.date_from ? String(req.query.date_from) : undefined,
      req.query.date_to ? String(req.query.date_to) : undefined,
    );
    if (!data) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Customer not found' } });
    }
    return res.json({ success: true, data });
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to build customer statement');
    return res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

const VOUCHER_TYPE: Record<StatementLineType, string> = {
  Invoice: 'Sales Invoice',
  Payment: 'Payment Slip',
  AdvanceApplied: 'Advance Applied',
  InvoiceVoided: 'Invoice Voided',
  CreditNote: 'Credit Note',
  CreditNoteVoided: 'Credit Note Voided',
  Refund: 'Refund',
  RefundVoided: 'Refund Voided',
};

/** The statement as the rows of the printed sheet: opening balance, each movement, closing balance. */
export function statementRows(data: NonNullable<Awaited<ReturnType<typeof buildCustomerStatement>>>, timezone: string): TablePdfRow[] {
  const day = (iso: string) => { const p = dayParts(new Date(iso), timezone); return `${Number(p.d)}-${Number(p.m)}-${p.y}`; };
  return [
    { cells: ['', 'Opening Balance', '', '', null, null, data.opening_balance || '0'], style: 'strong' },
    ...data.lines.map((l): TablePdfRow => ({
      cells: [
        day(l.date),
        l.type === 'Payment' ? l.payment_method || 'Payment' : l.ref,
        VOUCHER_TYPE[l.type],
        l.remarks,
        l.debit || null,
        l.credit || null,
        l.running_balance,
      ],
      ...(l.type === 'CreditNote' ? { style: 'strong' as const } : {}),
    })),
    { cells: ['Closing Balance', null, null, null, null, null, data.closing_balance], style: 'total', span: 6 },
  ];
}

/** GET /finance/reports/customer-statement/pdf — the statement of account on the company's letterhead, stamped. */
export const getCustomerStatementPdf = async (req: Request, res: Response) => {
  try {
    const customerId = String(req.query.customer_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId)) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_CUSTOMER_ID', message: 'customer_id is required' } });
    }
    const [data, { company, currency, timezone }] = await Promise.all([
      buildCustomerStatement(customerId, req.query.date_from ? String(req.query.date_from) : undefined, req.query.date_to ? String(req.query.date_to) : undefined),
      loadCompanyLetterhead(),
    ]);
    if (!data) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Customer not found' } });
    const to = dashDay(new Date(data.date_to), timezone);
    pdfHeaders(res, `SOA-${data.customer.name}-${to}`);
    await renderTablePdf(
      {
        title: `SOA ${data.customer.name}`,
        subtitle: data.date_from ? `${dashDay(new Date(data.date_from), timezone)} to ${to}` : `Up to ${to}`,
        columns: [
          { label: 'Date', kind: 'date' },
          { label: 'Invoice No', align: 'center' },
          { label: 'Voucher Type', align: 'center' },
          { label: 'Remarks', align: 'center' },
          { label: `Debit (${currency})`, kind: 'money' },
          { label: `Credit (${currency})`, kind: 'money' },
          { label: `Balance (${currency})`, kind: 'money' },
        ],
        rows: statementRows(data, timezone),
        orientation: 'portrait',
        stamp: true,
        company,
        timezone,
      },
      res,
    );
  } catch (error: any) {
    logger.error({ err: error }, 'Failed to build the statement PDF');
    if (!res.headersSent) res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Failed to build the PDF' } });
    else res.end();
  }
};
