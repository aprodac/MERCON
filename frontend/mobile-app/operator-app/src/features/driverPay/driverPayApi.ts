/**
 * Driver money on the phone (owner, 25 Nov: "pages from the web we don't have here"): what drivers
 * are owed for trips and paying them (GET/POST /driver-settlements), and advances — cash given to a
 * driver or supplier, or received from a customer, before the trip / invoice (GET/POST /advances).
 * Same endpoints as the web's Finance → Driver pay and Advances; Admin + Operator, finance module.
 * A driver's open advances are taken off their next pay.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import { ApiProblem } from '../costs/costsApi';

const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(typeof err === 'string' ? err : err?.message || e?.message || 'Something went wrong.', e?.response?.status);
};
const num = (v: unknown) => Number(v ?? 0) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ───────── Driver pay ───────── */

export interface OwedRow { driver_id: string; driver_ref: string | null; driver_name: string; owed: number; trips: number; oldest: string; open_advances: number }
export interface PayableTrip { tripId: string; refId: string | null; role: 'driver' | 'co_driver'; amount: number; day: string; customer: string; lane: string }
export interface OpenAdvance { id: string; ref_id: string | null; amount: number; remaining: number; date: string; memo: string | null }
export interface Payable { trips: PayableTrip[]; advances: OpenAdvance[]; driver_pay_account_id: string | null }
export interface Settlement {
  id: string; ref_id: string | null; driver_id: string; driver_name: string; status: 'Paid' | 'Voided'; paid_date: string;
  gross: number; deducted: number; net: number; trips: number; reference: string | null;
}
export interface SettlementDetail extends Omit<Settlement, 'trips'> {
  notes: string | null; voided_at: string | null; paid_from: string | null;
  lines: { trip_id: string; trip_ref: string | null; customer: string; day: string | null; role: 'driver' | 'co_driver'; amount: number }[];
  advances: { advance_id: string; ref_id: string | null; amount: number }[];
}
export interface NewSettlement {
  driver_id: string;
  lines: { trip_id: string; role: 'driver' | 'co_driver' }[];
  advances: { advance_id: string; amount: number }[];
  paid_date: string;
  payment_account_id?: string | null;
  driver_pay_account_id?: string | null;
  reference?: string | null;
  period_from?: string | null;
  period_to?: string | null;
}

/** Gross trip pay, less advances taken back, = what is paid out (mirrors the web and the API). */
export function settleTotals(tripAmounts: number[], recovered: number[]) {
  const gross = r2(tripAmounts.reduce((t, a) => t + a, 0));
  const deducted = r2(recovered.reduce((t, a) => t + (a > 0 ? a : 0), 0));
  return { gross, deducted, net: r2(gross - deducted) };
}

/** Advances taken back oldest first, up to the trip pay — the usual deduction; the operator can change it. */
export function suggestRecovery(gross: number, advances: { remaining: number }[]): number[] {
  let left = gross;
  return advances.map((a) => {
    const take = r2(Math.max(0, Math.min(a.remaining, left)));
    left = r2(left - take);
    return take;
  });
}

/** The expense account whose name fits driver trip pay best (as the web picks it). */
export function suggestPayAccount(accounts: { id: string; name: string }[]): string {
  return (
    accounts.find((a) => /driver.*(trip|pay)|trip\s*pay/i.test(a.name)) ??
    accounts.find((a) => /driver/i.test(a.name)) ??
    accounts.find((a) => /wage|salar/i.test(a.name))
  )?.id ?? '';
}

/* ───────── Advances ───────── */

export type PartyType = 'Customer' | 'Provider' | 'Employee';
export type Direction = 'Received' | 'Paid';
export type AdvanceStatus = 'Open' | 'PartiallyApplied' | 'FullyApplied' | 'Void';
export interface Advance {
  id: string; ref_id: string | null; party_type: PartyType; party_id: string | null; party_name: string;
  direction: Direction; amount: number; applied: number; remaining: number; date: string; status: AdvanceStatus;
  memo: string | null; account_name: string | null;
  applications: { id: string; amount: number; date: string | null; target: string | null }[];
}
export interface NewAdvance { party_type: PartyType; party_id: string | null; direction: Direction; amount: number; advance_date: string; accountId: string; memo?: string | null }

const toAdvance = (a: any): Advance => ({
  id: a.id,
  ref_id: a.ref_id ?? null,
  party_type: a.party_type,
  party_id: a.party_id ?? null,
  party_name: a.party?.name ?? (a.party_type === 'Employee' ? 'Driver' : a.party_type === 'Provider' ? 'Supplier' : 'Customer'),
  direction: a.direction,
  amount: num(a.amount),
  applied: num(a.applied_amount),
  remaining: num(a.remaining_amount),
  date: a.advance_date,
  status: a.status,
  memo: a.memo ?? null,
  account_name: a.account?.name ?? null,
  applications: (a.applications ?? []).map((x: any) => ({
    id: x.id,
    amount: num(x.amount),
    date: x.applied_date ?? x.createdAt ?? null,
    target: x.invoice?.invoice_number ?? x.invoice?.ref_id ?? x.bill?.bill_number ?? x.bill?.ref_id ?? (x.driverSettlementId ? 'Driver pay' : null),
  })),
});

export const driverPayApi = {
  async owed(): Promise<OwedRow[]> {
    try { const { data } = await api.get('/driver-settlements/queue'); return data.data ?? []; } catch (e) { return problem(e); }
  },
  async payable(driverId: string): Promise<Payable> {
    try { const { data } = await api.get('/driver-settlements/payable', { params: { driver_id: driverId } }); return data.data; } catch (e) { return problem(e); }
  },
  async settlements(q: { driver_id?: string } = {}): Promise<Settlement[]> {
    try { const { data } = await api.get('/driver-settlements', { params: { status: 'all', ...q } }); return data.data ?? []; } catch (e) { return problem(e); }
  },
  async settlement(id: string): Promise<SettlementDetail> {
    try { const { data } = await api.get(`/driver-settlements/${id}`); return data.data; } catch (e) { return problem(e); }
  },
  async pay(body: NewSettlement): Promise<{ id: string; ref_id: string; net: number }> {
    try { const { data } = await api.post('/driver-settlements', body); return data.data; } catch (e) { return problem(e); }
  },
  async voidSettlement(id: string): Promise<void> {
    try { await api.post(`/driver-settlements/${id}/void`); } catch (e) { problem(e); }
  },

  async advances(q: { party_type?: PartyType; party_id?: string } = {}): Promise<Advance[]> {
    try { const { data } = await api.get('/advances', { params: q }); return (data.data ?? []).map(toAdvance); } catch (e) { return problem(e); }
  },
  async advance(id: string): Promise<Advance> {
    try { const { data } = await api.get(`/advances/${id}`); return toAdvance(data.data); } catch (e) { return problem(e); }
  },
  async createAdvance(body: NewAdvance): Promise<Advance> {
    try { const { data } = await api.post('/advances', { ...body, currency: 'SAR' }); return toAdvance(data.data); } catch (e) { return problem(e); }
  },
  async voidAdvance(id: string): Promise<void> {
    try { await api.post(`/advances/${id}/void`); } catch (e) { problem(e); }
  },
};
