/**
 * Fuel, costs, maintenance and trips-with-no-price — the data the profit reports need, entered in
 * the operator app (owner, 17 Nov). Fuel is copied in by hand from the Petro app.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';

const CLIENT = { headers: { 'X-Client': 'operator-app' } };

export interface FuelPrice { price: number | null; updated_at: string | null; updated_by: string | null }
export interface TripMatch { id: string; ref: string | null; customer: string | null; customer_logo: string | null; driver: { id: string; name: string; avatar: string | null } | null }
export interface FuelContext {
  price: FuelPrice;
  last_fill: { odometer_km: number | null; at: string; litres: number | null; station: string | null } | null;
  tracker_odometer: number | null;
  km_per_litre: number | null;
  trip: TripMatch | null;
}
export interface FuelEntry {
  id: string; ref_id: string | null; at: string; period_start?: string | null; amount: number; vat: number; litres: number | null; price_per_litre: number | null;
  odometer_km: number | null; station: string | null; payment_method: string | null; note: string | null; receipt_url: string | null; entered_via: string;
  vehicle: { id: string; plate: string; image: string | null } | null;
  driver: { id: string; name: string; avatar: string | null } | null;
  trip: { id: string; ref: string | null; customer: string | null; customer_logo: string | null } | null;
}
export interface TruckFuel {
  vehicle: { id: string; plate: string; image: string | null };
  fills: number; litres: number; cost: number; avg_price: number | null; km: number | null; km_source: 'odometer' | 'gps' | null;
  km_per_litre: number | null; cost_per_km: number | null; last_odometer: number | null; last_fill_at: string | null;
}
export interface FuelOverview {
  range: { start: string; end: string };
  price: FuelPrice;
  totals: { fills: number; litres: number; cost: number; avg_price: number | null; trucks: number; missing_odometer: number };
  trucks: TruckFuel[];
}
export interface NewFill {
  vehicle_id: string; trip_id?: string | null; match_trip?: boolean; at: string; period_start?: string | null; litres: number; price_per_litre: number; amount?: number | null;
  vat_amount?: number | null; odometer_km?: number | null; odometer_ok?: boolean; station?: string | null; payment_method?: string | null; note?: string | null; receipt_url?: string | null;
}
export interface CostRow {
  id: string; ref_id: string | null; category: string; amount: number; vat_amount: number; expense_date: string; payee: string | null; description: string | null;
  receipt_url?: string | null; vehicle?: { id: string; plate_number: string } | null; trip?: { id: string; ref_id: string | null } | null;
}
export interface UnpricedTrip { id: string; refId: string | null; day: string; customer: string; lane: string; vehicle: string | null; driver: string | null; status: string }
export interface Workshop { workshop_name: string; workshop_contact: string | null }

/** An error the API explained (code + message), so a form can say what to fix. */
export class ApiProblem extends Error {
  constructor(public code: string, message: string) { super(message); }
}
const problem = (e: any): never => {
  const err = e?.response?.data?.error;
  throw new ApiProblem(err?.code ?? 'ERROR', err?.message ?? e?.message ?? 'Something went wrong. Try again.');
};

export const costsApi = {
  async price(): Promise<FuelPrice> { const { data } = await api.get('/fuel/price'); return data.data; },
  async setPrice(price: number): Promise<FuelPrice> { try { const { data } = await api.put('/fuel/price', { price }); return data.data; } catch (e) { return problem(e); } },
  async context(vehicleId: string, at: string): Promise<FuelContext> { const { data } = await api.get('/fuel/context', { params: { vehicle_id: vehicleId, at } }); return data.data; },
  async fills(q: { startDate: string; endDate: string; vehicle_id?: string }): Promise<{ entries: FuelEntry[] }> { const { data } = await api.get('/fuel', { params: q }); return data.data; },
  async overview(q: { startDate: string; endDate: string }): Promise<FuelOverview> { const { data } = await api.get('/fuel/overview', { params: q }); return data.data; },
  async addFill(f: NewFill): Promise<{ id: string; ref_id: string | null }> { try { const { data } = await api.post('/fuel', f, CLIENT); return data.data; } catch (e) { return problem(e); } },
  async deleteCost(id: string) { try { await api.delete(`/expenses/${id}`); } catch (e) { problem(e); } },

  /** A receipt photo → /uploads/… */
  async uploadReceipt(photo: CapturedPhoto): Promise<string> {
    const name = photo.fileName || `receipt-${Date.now()}.jpg`;
    const form = new FormData();
    form.append('file', { uri: photo.uri, name, type: photo.mimeType || 'image/jpeg' } as any);
    try {
      const { data } = await api.post('/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      return data.data.file_url as string;
    } catch (e) { return problem(e); }
  },

  async costs(q: { startDate: string; endDate: string }): Promise<CostRow[]> {
    const { data } = await api.get('/expenses', { params: { date_from: q.startDate, date_to: q.endDate, per_page: 300 } });
    const list = Array.isArray(data?.data) ? data.data : data?.data?.data ?? [];
    return (list as any[]).map((e) => ({ ...e, amount: Number(e.amount), vat_amount: Number(e.vat_amount ?? 0) }));
  },
  async addCost(body: { category: string; amount: number; vat_amount?: number; expense_date: string; vehicle_id?: string | null; trip_id?: string | null; payee?: string | null; description?: string | null; payment_method?: string | null; receipt_url?: string | null }) {
    try { const { data } = await api.post('/expenses', { status: 'Paid', ...body }, CLIENT); return data.data; } catch (e) { return problem(e); }
  },

  async workshops(): Promise<Workshop[]> {
    const { data } = await api.get('/maintenance/workshops');
    const list = Array.isArray(data?.data) ? data.data : [];
    return list.map((w: any) => ({ workshop_name: w.workshop_name ?? w.name, workshop_contact: w.workshop_contact ?? w.contact ?? null })).filter((w: Workshop) => w.workshop_name);
  },
  async addMaintenance(body: Record<string, unknown>) { try { const { data } = await api.post('/maintenance', body); return data.data; } catch (e) { return problem(e); } },
  async maintenance(q: { vehicle_id?: string }): Promise<any[]> { const { data } = await api.get('/maintenance', { params: { ...q, per_page: 100 } }); return Array.isArray(data?.data) ? data.data : data?.data?.data ?? []; },

  async unpriced(q: { startDate?: string; endDate?: string }): Promise<{ total: number; rows: UnpricedTrip[] }> { const { data } = await api.get('/reports/unpriced-trips', { params: q }); return data.data; },
};
