import { api, type ApiResponse } from '@/lib/api';

/** The driver's trip kanakku (GET /trips/:id/kanakku). See backend services/driverKanakku.ts. */
export interface TripKanakku {
  trip: { id: string; ref_id: string | null; status: string; driverId: string | null; driver_name: string | null; start: string | null; end: string | null };
  currency: string;
  bata: { days: number; rate: number | null; rate_source: 'driver' | 'company' | null; suggested: number | null; recorded: number };
  advances: { id: string; ref_id: string | null; date: string; amount: number; remaining: number; status: string; memo: string | null }[];
  lines: {
    id: string;
    ref_id: string | null;
    category: string;
    amount: number;
    expense_date: string;
    status: string;
    paid_by: 'office' | 'advance' | 'own';
    advance_ref: string | null;
    description: string | null;
  }[];
  totals: {
    advance_given: number;
    spent_from_advance: number;
    own_money: number;
    with_driver: number;
    settled: number;
    bata: number;
    driver_spend: number;
    office_paid: number;
    trip_costs: number;
    balance: number;
  };
  freight: { billing: number; charges: number; driver_pay: number; margin: number };
}

export const kanakkuService = {
  async trip(tripId: string): Promise<TripKanakku> {
    const res = await api.get<ApiResponse<TripKanakku>>(`/trips/${tripId}/kanakku`);
    return res.data.data;
  },
  /** Pays what the driver spent from their own money out of the cash left on the trip's advances. */
  async offset(tripId: string): Promise<{ result: { offset: number; amount: number; left_owed: number }; kanakku: TripKanakku }> {
    const res = await api.post<ApiResponse<{ result: { offset: number; amount: number; left_owed: number }; kanakku: TripKanakku }>>(`/trips/${tripId}/kanakku/offset`);
    return res.data.data;
  },
};

/** Money as the kanakku shows it: ₹ with Indian grouping for INR, else "SAR 1,234". */
export function kanakkuMoney(value: number, currency: string): string {
  const n = Math.round(value * 100) / 100;
  const whole = Number.isInteger(n);
  if (currency === 'INR') {
    return `₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
  }
  return `${currency} ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** The kanakku as a WhatsApp message for the owner or the driver. */
export function kanakkuText(k: TripKanakku): string {
  const m = (v: number) => kanakkuMoney(v, k.currency);
  const out: string[] = [];
  out.push(`*Trip ${k.trip.ref_id ?? ''} · driver kanakku*`);
  if (k.trip.driver_name) out.push(`Driver: ${k.trip.driver_name}`);
  out.push('');
  out.push(`Advance given: ${m(k.totals.advance_given)}`);
  for (const l of k.lines.filter((x) => x.paid_by !== 'office')) {
    out.push(`− ${l.category}${l.description ? ` (${l.description})` : ''}: ${m(l.amount)}${l.paid_by === 'own' && l.status === 'Pending' ? ' (own money)' : ''}`);
  }
  if (k.totals.settled > 0.005) out.push(`− Already returned / recovered: ${m(k.totals.settled)}`);
  out.push('');
  if (k.bata.rate != null) out.push(`Bata: ${k.bata.days} day${k.bata.days === 1 ? '' : 's'} × ${m(k.bata.rate)}`);
  const b = k.totals.balance;
  out.push(b > 0.005 ? `*Balance to collect from driver: ${m(b)}*` : b < -0.005 ? `*Balance to pay driver: ${m(-b)}*` : '*Kanakku settled — nothing due*');
  return out.join('\n');
}
