/**
 * Bills to pay (accounts payable) and the company's bank & cash accounts — the web's
 * Finance → Bills and Finance → Bank accounts endpoints (/bills, /bank-accounts). Admin and
 * Operator, finance module on. Money comes back as Decimal strings; turned into numbers here.
 *
 * Bill life: Draft → Approve (posts the bill to the ledger) → payments (PartiallyPaid → Paid);
 * Void undoes an approved bill with no payments. A transfer moves money between two of the
 * company's own accounts (with optional bank charges).
 */
import { api } from '@mercon/mobile-shared/lib/api';
import { ApiProblem } from '../costs/costsApi';

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
/** These routes send errors as `{ error: 'CODE' | { code, message }, message? }`. */
const problem = (e: any): never => {
  const d = e?.response?.data ?? {};
  const err = d.error;
  const message = d.message || (typeof err === 'object' ? err?.message : null) || (typeof err === 'string' && !/^[A-Z_]+$/.test(err) ? err : null) || e?.message || 'Something went wrong. Try again.';
  throw new ApiProblem(typeof err === 'object' ? err?.code ?? 'ERROR' : typeof err === 'string' ? err : 'ERROR', message);
};

/* ───────────────────────── Bills ───────────────────────── */

export type BillStatus = 'Draft' | 'Approved' | 'PartiallyPaid' | 'Paid' | 'Void';

export interface BillLine { id: string; description: string; amount: number; account: { id: string; name: string; account_code: string } | null }
export interface BillPayment { id: string; amount: number; payment_date: string; payment_method: string | null; reference: string | null; account: { id: string; name: string } | null }
export interface Bill {
  id: string;
  ref_id: string | null;
  supplier: string;
  providerId: string | null;
  payee_name: string | null;
  bill_date: string;
  due_date: string | null;
  status: BillStatus;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  lines: BillLine[];
  payments: BillPayment[];
}
export interface BillsSummary { totalBilled: number; totalPaid: number; totalOutstanding: number }

const toBill = (b: any): Bill => ({
  id: b.id,
  ref_id: b.ref_id ?? null,
  supplier: b.provider?.name || b.payee_name || 'Supplier',
  providerId: b.providerId ?? null,
  payee_name: b.payee_name ?? null,
  bill_date: b.bill_date,
  due_date: b.due_date ?? null,
  status: b.status,
  subtotal: n(b.subtotal),
  tax_amount: n(b.tax_amount),
  total_amount: n(b.total_amount),
  paid_amount: n(b.paid_amount),
  balance_due: n(b.balance_due),
  lines: (b.lines ?? []).map((l: any) => ({ id: l.id, description: l.description, amount: n(l.amount), account: l.account ? { id: l.account.id, name: l.account.name, account_code: l.account.account_code } : null })),
  payments: (b.payments ?? []).map((p: any) => ({ id: p.id, amount: n(p.amount), payment_date: p.payment_date, payment_method: p.payment_method ?? null, reference: p.reference ?? null, account: p.account ? { id: p.account.id, name: p.account.name } : null })),
});

export interface NewBill {
  providerId?: string | null;
  payee_name?: string | null;
  bill_date: string;
  due_date?: string | null;
  tax_amount: number;
  lines: { description: string; amount: number; accountId?: string | null }[];
}

/* ───────────────────────── Bank & cash ───────────────────────── */

export interface BankAccount {
  id: string;
  /** The ledger account a payment / transfer uses. */
  accountId: string;
  name: string;
  bank_name: string | null;
  account_number: string | null;
  iban: string | null;
  is_cash: boolean;
  book_balance: number;
  month_in: number;
  month_out: number;
  unreconciled_count: number;
  last_reconciled_at: string | null;
  balance_series: { date: string; balance: number }[];
}
export interface BankTxn {
  line_id: string;
  date: string;
  description: string | null;
  ref: string | null;
  source_type: string | null;
  source_id: string | null;
  money_in: number;
  money_out: number;
  running_balance: number;
  reconciled: boolean;
}

const toBank = (a: any): BankAccount => ({
  id: a.id,
  accountId: a.accountId,
  name: a.account?.name || a.bank_name || (a.is_cash ? 'Cash' : 'Bank account'),
  bank_name: a.bank_name ?? null,
  account_number: a.account_number ?? null,
  iban: a.iban ?? null,
  is_cash: !!a.is_cash,
  book_balance: n(a.book_balance),
  month_in: n(a.month_in),
  month_out: n(a.month_out),
  unreconciled_count: n(a.unreconciled_count),
  last_reconciled_at: a.last_reconciled_at ?? null,
  balance_series: (a.balance_series ?? []).map((p: any) => ({ date: p.date, balance: n(p.balance) })),
});

export const payablesApi = {
  /* Bills */
  async bills(q: { status?: string; search?: string } = {}): Promise<{ rows: Bill[]; summary: BillsSummary }> {
    try {
      const { data } = await api.get('/bills', { params: { status: q.status && q.status !== 'all' ? q.status : undefined, search: q.search || undefined, per_page: 200 } });
      const s = data.summary ?? {};
      return { rows: (data.data ?? []).map(toBill), summary: { totalBilled: n(s.totalBilled), totalPaid: n(s.totalPaid), totalOutstanding: n(s.totalOutstanding) } };
    } catch (e) { return problem(e); }
  },
  async bill(id: string): Promise<Bill> {
    try { const { data } = await api.get(`/bills/${id}`); return toBill(data.data); } catch (e) { return problem(e); }
  },
  async createBill(body: NewBill): Promise<Bill> {
    try { const { data } = await api.post('/bills', body); return toBill(data.data); } catch (e) { return problem(e); }
  },
  async updateBill(id: string, body: Partial<NewBill>): Promise<Bill> {
    try { const { data } = await api.patch(`/bills/${id}`, body); return toBill(data.data); } catch (e) { return problem(e); }
  },
  async deleteBill(id: string): Promise<void> {
    try { await api.delete(`/bills/${id}`); } catch (e) { problem(e); }
  },
  async approveBill(id: string): Promise<void> {
    try { await api.post(`/bills/${id}/approve`); } catch (e) { problem(e); }
  },
  async voidBill(id: string): Promise<void> {
    try { await api.post(`/bills/${id}/void`); } catch (e) { problem(e); }
  },
  async payBill(id: string, body: { amount: number; payment_date: string; accountId: string; payment_method?: string | null; reference?: string | null }): Promise<void> {
    try { await api.post(`/bills/${id}/payments`, body); } catch (e) { problem(e); }
  },

  /* Lookups for a new bill */
  async suppliers(): Promise<{ id: string; name: string }[]> {
    try {
      const { data } = await api.get('/third-party-providers', { params: { per_page: 500 } });
      const rows = Array.isArray(data?.data) ? data.data : data?.data?.data ?? [];
      return rows.map((p: any) => ({ id: p.id, name: p.name })).filter((p: any) => p.id && p.name);
    } catch { return []; }
  },
  async expenseAccounts(): Promise<{ id: string; name: string; code: string }[]> {
    try {
      const { data } = await api.get('/accounts', { params: { type: 'Expense' } });
      const rows = Array.isArray(data?.data) ? data.data : data?.data?.data ?? [];
      return rows.filter((a: any) => a.is_postable !== false && a.isActive !== false).map((a: any) => ({ id: a.id, name: a.name, code: a.account_code }));
    } catch { return []; }
  },

  /* Bank & cash */
  async banks(): Promise<BankAccount[]> {
    try { const { data } = await api.get('/bank-accounts'); return (data.data ?? []).filter((a: any) => a.isActive !== false).map(toBank); } catch (e) { return problem(e); }
  },
  async bank(id: string): Promise<BankAccount> {
    try { const { data } = await api.get(`/bank-accounts/${id}`); return toBank(data.data); } catch (e) { return problem(e); }
  },
  async transactions(id: string, q: { direction?: 'in' | 'out'; search?: string; date_from?: string; date_to?: string } = {}): Promise<{ rows: BankTxn[]; opening: number; closing: number }> {
    try {
      const { data } = await api.get(`/bank-accounts/${id}/transactions`, { params: { ...q, per_page: 200 } });
      const d = data.data ?? {};
      const rows = (d.rows ?? d.transactions ?? d.items ?? []).map((r: any): BankTxn => ({
        line_id: r.line_id,
        date: r.date,
        description: r.description ?? null,
        ref: r.journal_entry?.ref_id ?? null,
        source_type: r.journal_entry?.source_type ?? null,
        source_id: r.journal_entry?.source_id ?? null,
        money_in: n(r.money_in),
        money_out: n(r.money_out),
        running_balance: n(r.running_balance),
        reconciled: !!r.reconciled,
      }));
      return { rows, opening: n(d.opening_balance), closing: n(d.closing_balance) };
    } catch (e) { return problem(e); }
  },
  async transfer(body: { fromAccountId: string; toAccountId: string; amount: number; date: string; memo?: string | null; reference?: string | null; charges_amount?: number | null; charges_account_id?: string | null }): Promise<void> {
    try { await api.post('/bank-accounts/transfer', body); } catch (e) { problem(e); }
  },
};
