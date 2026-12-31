import { Request, Response } from 'express';
import { prisma } from '../db';
import { recordAdvance, applyAdvance, voidAdvance } from '../utils/advanceEngine';
import { returnAdvance, reverseAdvanceApplication } from '../utils/advanceSettle';
import { AccountingError } from '../utils/accountingEngine';
import { logAuditEvent } from '../services/auditService';
import { loadCompanyLetterhead, pdfHeaders } from '../services/companyLetterhead';
import { dashDay } from '../services/letterheadKit';
import { renderVoucherPdf } from '../services/voucherPdf';

export const createAdvance = async (req: Request, res: Response) => {
  try {
    const { party_type, party_id, direction, amount, advance_date, accountId, memo, currency, trip_id } = req.body;
    const userId = (req as any).user?.id;

    if (!party_type || !direction || !amount || !advance_date || !accountId) {
      return res.status(400).json({
        success: false,
        error: 'party_type, direction, amount, advance_date, and accountId are required',
      });
    }

    const advance = await recordAdvance(
      {
        party_type,
        party_id,
        direction,
        amount,
        advance_date,
        accountId,
        memo,
        currency,
        trip_id: trip_id || null,
      },
      userId,
    );

    res.status(201).json({ success: true, data: advance });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    res.status(500).json({ success: false, error: error.message });
  }
};

export const attachPartyNames = async (advances: any[]) => {
  if (!advances || advances.length === 0) return advances;

  const customerIds = Array.from(new Set(advances.filter((a) => a.party_type === 'Customer' && a.party_id).map((a) => a.party_id)));
  const providerIds = Array.from(new Set(advances.filter((a) => a.party_type === 'Provider' && a.party_id).map((a) => a.party_id)));
  const employeeIds = Array.from(new Set(advances.filter((a) => a.party_type === 'Employee' && a.party_id).map((a) => a.party_id)));

  let customers: any[] = [];
  let providers: any[] = [];
  let drivers: any[] = [];

  try {
    [customers, providers, drivers] = await Promise.all([
      customerIds.length > 0
        ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
        : [],
      providerIds.length > 0
        ? prisma.thirdPartyProvider.findMany({ where: { id: { in: providerIds } }, select: { id: true, name: true } })
        : [],
      employeeIds.length > 0
        ? prisma.driver.findMany({ where: { id: { in: employeeIds } }, select: { id: true, first_name: true, last_name: true } })
        : [],
    ]);
  } catch (err) {
    console.error('Failed to resolve party names for advances:', err);
  }

  const customerMap = new Map(customers.map((c) => [c.id, c.name]));
  const providerMap = new Map(providers.map((p) => [p.id, p.name]));
  const driverMap = new Map(
    drivers.map((d) => [d.id, `${d.first_name || ''} ${d.last_name || ''}`.trim() || 'Driver']),
  );

  // Not a driver: on the payroll list. By number, as salaries and staff loans are for Admins only
  const others = employeeIds.filter((id) => !driverMap.has(id as string)) as string[];
  const staff = others.length ? await prisma.employee.findMany({ where: { id: { in: others } }, select: { id: true, ref_id: true } }) : [];
  for (const e of staff) driverMap.set(e.id, `Employee ${e.ref_id ?? ''}`.trim());

  return advances.map((a) => {
    let partyObj: { id: string; name: string; type: any } | null = null;
    if (a.party_id) {
      if (a.party_type === 'Customer' && customerMap.has(a.party_id)) {
        partyObj = { id: a.party_id, name: customerMap.get(a.party_id)!, type: 'Customer' };
      } else if (a.party_type === 'Provider' && providerMap.has(a.party_id)) {
        partyObj = { id: a.party_id, name: providerMap.get(a.party_id)!, type: 'Provider' };
      } else if (a.party_type === 'Employee' && driverMap.has(a.party_id)) {
        partyObj = { id: a.party_id, name: driverMap.get(a.party_id)!, type: 'Employee' };
      }
    }
    return {
      ...a,
      party: partyObj,
    };
  });
};

export const listAdvances = async (req: Request, res: Response) => {
  try {
    const { party_type, party_id, status, direction } = req.query;

    const advances = await prisma.advance.findMany({
      where: {
        party_type: party_type ? (String(party_type) as any) : undefined,
        party_id: party_id ? String(party_id) : undefined,
        status: status ? (String(status) as any) : undefined,
        direction: direction ? (String(direction) as any) : undefined,
      },
      include: {
        account: true,
        journalEntry: true,
        _count: { select: { applications: true } },
      },
      orderBy: {
        advance_date: 'desc',
      },
    });

    const advancesWithParty = await attachPartyNames(advances);

    res.json({ success: true, data: advancesWithParty });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getAdvanceById = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;

    const advance = await prisma.advance.findUnique({
      where: { id },
      include: {
        account: true,
        journalEntry: {
          include: { lines: { include: { account: true } } },
        },
        applications: {
          include: {
            invoice: true,
            bill: true,
            journalEntry: { include: { lines: { include: { account: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!advance) {
      return res.status(404).json({ success: false, error: 'Advance not found' });
    }

    const [withParty] = await attachPartyNames([advance]);

    res.json({ success: true, data: withParty });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const applyAdvanceHandler = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const { targetId, targetType, amount } = req.body;
    const userId = (req as any).user?.id;

    if (!targetId || !targetType || !amount) {
      return res.status(400).json({
        success: false,
        error: 'targetId, targetType (Invoice or Bill), and amount are required',
      });
    }

    if (targetType !== 'Invoice' && targetType !== 'Bill') {
      return res.status(400).json({
        success: false,
        error: 'targetType must be either Invoice or Bill',
      });
    }

    const result = await applyAdvance(id, targetId, targetType, amount, userId);
    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    res.status(500).json({ success: false, error: error.message });
  }
};

export const voidAdvanceHandler = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const userId = (req as any).user?.id;

    const result = await voidAdvance(id, userId);
    res.json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof AccountingError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    res.status(500).json({ success: false, error: error.message });
  }
};

/** POST /advances/applications/:applicationId/reverse { reason } — undo a use of an advance (or a money-back). */
export const reverseAdvanceApplicationHandler = async (req: Request, res: Response) => {
  try {
    const r = await reverseAdvanceApplication(String(req.params.applicationId), String(req.body?.reason ?? ''), (req as any).user?.id);
    await logAuditEvent({ req, action: 'ADVANCE_APPLICATION_REVERSED', entityType: 'Advance', entityId: r.advanceId, metadata: { ref_id: r.advanceRef, amount: r.amount, reason: r.reason, kind: r.kind } });
    if (r.invoiceId) await logAuditEvent({ req, action: 'ADVANCE_USE_REVERSED', entityType: 'Invoice', entityId: r.invoiceId, metadata: { ref_id: r.advanceRef, amount: r.amount, reason: r.reason } });
    if (r.billId) await logAuditEvent({ req, action: 'ADVANCE_USE_REVERSED', entityType: 'Bill', entityId: r.billId, metadata: { ref_id: r.advanceRef, amount: r.amount, reason: r.reason } });
    res.json({ success: true, data: r });
  } catch (error: any) {
    if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** POST /advances/:id/return { amount, return_date, account_id, payment_method?, reference? } — pay back / receive back unused advance money. */
export const returnAdvanceHandler = async (req: Request, res: Response) => {
  try {
    const b = req.body ?? {};
    const amount = Number(b.amount);
    if (!(amount > 0) || typeof b.return_date !== 'string' || typeof b.account_id !== 'string') {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Amount, date and account are required' } });
    }
    const r = await returnAdvance({ advanceId: String(req.params.id), amount, returnDate: b.return_date, accountId: b.account_id, paymentMethod: b.payment_method ?? null, reference: b.reference ?? null, userId: (req as any).user?.id });
    await logAuditEvent({ req, action: 'ADVANCE_RETURNED', entityType: 'Advance', entityId: String(req.params.id), metadata: { ref_id: r.advanceRef, amount, direction: r.direction, reference: b.reference ?? null } });
    res.status(201).json({ success: true, data: r });
  } catch (error: any) {
    if (error instanceof AccountingError) return res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message } });
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: error.message } });
  }
};

/** GET /advances/:id/pdf — receipt voucher (money received) or payment voucher (money paid out). */
export const getAdvancePdf = async (req: Request, res: Response) => {
  try {
    const advance = await prisma.advance.findUnique({
      where: { id: String(req.params.id) },
      include: { account: { select: { name: true, account_code: true } }, trip: { select: { ref_id: true } } },
    });
    if (!advance) return res.status(404).json({ success: false, error: 'Advance not found' });
    const [[withParty], { company, currency, timezone }] = await Promise.all([attachPartyNames([advance]), loadCompanyLetterhead()]);
    const receipt = advance.direction === 'Received';
    pdfHeaders(res, `${receipt ? 'receipt' : 'payment'}-voucher-${advance.ref_id ?? 'advance'}`);
    renderVoucherPdf(
      {
        titleEn: receipt ? 'RECEIPT VOUCHER' : 'PAYMENT VOUCHER',
        titleAr: receipt ? 'سند قبض' : 'سند صرف',
        number: advance.ref_id ?? '',
        date: dashDay(advance.advance_date, timezone),
        rows: [
          [receipt ? 'Received from' : 'Paid to', withParty.party?.name ?? 'Not specified'],
          [receipt ? 'Deposited to' : 'Paid from', `${advance.account.name} (${advance.account.account_code})`],
          ['For', receipt ? 'Advance payment' : 'Advance'],
          ['Trip', advance.trip?.ref_id],
        ],
        amount: Number(advance.amount),
        currency: advance.currency || currency,
        notes: advance.memo,
        signatures: ['Prepared by', 'Approved by', receipt ? 'Received by' : 'Receiver signature'],
        voided: advance.status === 'Void',
        company,
      },
      res,
    );
  } catch (error: any) {
    if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
    else res.end();
  }
};
