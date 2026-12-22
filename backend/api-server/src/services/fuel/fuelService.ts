/**
 * Fuel log — the office copies each Petro app fill in by hand (no integration; owner, 17 Nov).
 * A fill is an Expense with category "Fuel" plus litres, price per litre, odometer, station and
 * the receipt. It counts in Truck P&L and Trip profitability like every expense already does.
 *
 *  - The company diesel price (Settings) prefills the price.
 *  - The trip is matched from the truck and the fill time when the office doesn't pick one.
 *  - Km per litre per truck comes from the fills' odometer readings (shared-types kmPerLitre);
 *    km driven in a period comes from the trips' GPS paths (shared-types pathKm).
 */
import { Prisma } from '@prisma/client';
import { FUEL_CATEGORY, fuelAmount, kmPerLitre, odometerGoesBack, pathKm, type FuelFill } from '@mercon/shared-types';
import { prisma } from '../../db';
import { deploymentTimezone } from '../sameDayTrips';
import { dayStartInZone } from '../reports/transitDelayReport';
import { inlineImageLink } from '../inlineImages';

const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? null : Number(v));
const dayIn = (d: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);

/* ── Company price ─────────────────────────────────────────────────────── */

export async function getFuelPrice() {
  const s = await prisma.settings.findUnique({ where: { id: 'singleton' }, select: { fuelPricePerLitre: true, fuelPriceUpdatedAt: true, fuelPriceUpdatedBy: true } });
  let by: string | null = null;
  if (s?.fuelPriceUpdatedBy) {
    const u = await prisma.user.findUnique({ where: { id: s.fuelPriceUpdatedBy }, select: { name: true, username: true } }).catch(() => null);
    by = u ? u.name || u.username : null;
  }
  return { price: num(s?.fuelPricePerLitre), updated_at: s?.fuelPriceUpdatedAt?.toISOString() ?? null, updated_by: by };
}

export async function setFuelPrice(price: number, userId: string | null) {
  await prisma.settings.update({ where: { id: 'singleton' }, data: { fuelPricePerLitre: price, fuelPriceUpdatedAt: new Date(), fuelPriceUpdatedBy: userId } });
  return getFuelPrice();
}

/* ── Fills ─────────────────────────────────────────────────────────────── */

const fillSelect = {
  id: true, ref_id: true, amount: true, vat_amount: true, expense_date: true, payment_method: true, description: true,
  fuel_litres: true, fuel_price_per_litre: true, odometer_km: true, fuel_period_start: true, station: true, receipt_url: true, entered_via: true, createdAt: true,
  vehicle: { select: { id: true, plate_number: true, image_url: true } },
  driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true } },
  trip: { select: { id: true, ref_id: true, customerId: true, customer: { select: { name: true, logo_url: true } }, driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true } } } },
} satisfies Prisma.ExpenseSelect;

type FillRow = Prisma.ExpenseGetPayload<{ select: typeof fillSelect }>;

export interface FuelEntry {
  id: string;
  ref_id: string | null;
  at: string;
  /** Set when the entry covers several days (petrol pump totals); the period ends at `at`. */
  period_start: string | null;
  amount: number;
  vat: number;
  litres: number | null;
  price_per_litre: number | null;
  odometer_km: number | null;
  station: string | null;
  payment_method: string | null;
  note: string | null;
  receipt_url: string | null;
  entered_via: string;
  vehicle: { id: string; plate: string; image: string | null } | null;
  driver: { id: string; name: string; avatar: string | null } | null;
  trip: { id: string; ref: string | null; customer: string | null; customer_logo: string | null } | null;
}

function toEntry(e: FillRow): FuelEntry {
  const d = e.driver ?? e.trip?.driver ?? null;
  return {
    id: e.id,
    ref_id: e.ref_id,
    at: e.expense_date.toISOString(),
    period_start: e.fuel_period_start?.toISOString() ?? null,
    amount: Number(e.amount),
    vat: Number(e.vat_amount),
    litres: num(e.fuel_litres),
    price_per_litre: num(e.fuel_price_per_litre),
    odometer_km: e.odometer_km,
    station: e.station,
    payment_method: e.payment_method,
    note: e.description,
    receipt_url: e.receipt_url,
    entered_via: e.entered_via,
    vehicle: e.vehicle ? { id: e.vehicle.id, plate: e.vehicle.plate_number, image: inlineImageLink('vehicle', e.vehicle.id, e.vehicle.image_url) } : null,
    driver: d ? { id: d.id, name: `${d.first_name} ${d.last_name}`.trim(), avatar: inlineImageLink('driver', d.id, d.avatar_url) } : null,
    trip: e.trip ? { id: e.trip.id, ref: e.trip.ref_id, customer: e.trip.customer?.name ?? null, customer_logo: inlineImageLink('customer', e.trip.customerId, e.trip.customer?.logo_url) } : null,
  };
}

async function rangeOf(q: { startDate?: string; endDate?: string }) {
  const tz = await deploymentTimezone();
  const today = dayIn(new Date(), tz);
  const endDay = q.endDate && /^\d{4}-\d{2}-\d{2}/.test(q.endDate) ? q.endDate.slice(0, 10) : today;
  const startDay = q.startDate && /^\d{4}-\d{2}-\d{2}/.test(q.startDate) ? q.startDate.slice(0, 10) : `${today.slice(0, 8)}01`;
  const next = new Date(`${endDay}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return { tz, start: dayStartInZone(startDay, tz), end: new Date(dayStartInZone(next.toISOString().slice(0, 10), tz).getTime() - 1), startDay, endDay };
}

export async function listFuel(q: { startDate?: string; endDate?: string; vehicle_id?: string; search?: string }) {
  const r = await rangeOf(q);
  const rows = await prisma.expense.findMany({
    where: { deletedAt: null, category: FUEL_CATEGORY, expense_date: { gte: r.start, lte: r.end }, ...(q.vehicle_id ? { vehicleId: q.vehicle_id } : {}) },
    select: fillSelect,
    orderBy: [{ expense_date: 'desc' }, { createdAt: 'desc' }],
    take: 2000,
  });
  const t = (q.search || '').trim().toLowerCase();
  const entries = rows.map(toEntry).filter((e) => !t || [e.vehicle?.plate, e.station, e.driver?.name, e.trip?.ref, e.ref_id].filter(Boolean).join(' ').toLowerCase().includes(t));
  return { range: { start: r.startDay, end: r.endDay }, entries };
}

/** km driven by a set of trips, from their GPS paths: the truck tracker when it sent, else the phone. */
export async function tripsKm(tripIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!tripIds.length) return out;
  const points = await prisma.tripLocation.findMany({
    where: { tripId: { in: tripIds } },
    select: { tripId: true, lat: true, lng: true, recordedAt: true, source: true },
    orderBy: { recordedAt: 'asc' },
  });
  const byTrip = new Map<string, { vehicle: typeof points; driver: typeof points }>();
  for (const p of points) {
    const g = byTrip.get(p.tripId) ?? { vehicle: [], driver: [] };
    (p.source === 'vehicle' ? g.vehicle : g.driver).push(p);
    byTrip.set(p.tripId, g);
  }
  for (const [id, g] of byTrip) {
    const use = g.vehicle.length >= 2 ? g.vehicle : g.driver;
    out.set(id, pathKm(use.map((p) => ({ lat: p.lat, lng: p.lng, at: p.recordedAt.getTime() }))));
  }
  return out;
}

export interface TruckFuel {
  vehicle: { id: string; plate: string; image: string | null };
  fills: number;
  litres: number;
  cost: number;
  avg_price: number | null;
  /** km in the period: odometer span of its fills, else the GPS paths of its trips. */
  km: number | null;
  km_source: 'odometer' | 'gps' | null;
  /** From the last 90 days of fills with odometer readings. */
  km_per_litre: number | null;
  cost_per_km: number | null;
  last_odometer: number | null;
  last_fill_at: string | null;
}

export async function fuelOverview(q: { startDate?: string; endDate?: string }) {
  const r = await rangeOf(q);
  const since90 = new Date(Math.min(r.start.getTime(), Date.now() - 90 * 86_400_000));
  const [fills, price] = await Promise.all([
    prisma.expense.findMany({
      where: { deletedAt: null, category: FUEL_CATEGORY, vehicleId: { not: null }, expense_date: { gte: since90, lte: r.end } },
      select: { vehicleId: true, amount: true, fuel_litres: true, fuel_price_per_litre: true, odometer_km: true, expense_date: true, vehicle: { select: { id: true, plate_number: true, image_url: true } } },
      orderBy: { expense_date: 'asc' },
    }),
    getFuelPrice(),
  ]);
  const inPeriod = fills.filter((f) => f.expense_date >= r.start);
  const trips = await prisma.trip.findMany({
    where: { deletedAt: null, vehicleId: { in: [...new Set(inPeriod.map((f) => f.vehicleId!))] }, OR: [{ actual_start: { gte: r.start, lte: r.end } }, { actual_end: { gte: r.start, lte: r.end } }] },
    select: { id: true, vehicleId: true },
  });
  const km = await tripsKm(trips.map((t) => t.id));
  const gpsKmByTruck = new Map<string, number>();
  for (const t of trips) gpsKmByTruck.set(t.vehicleId!, (gpsKmByTruck.get(t.vehicleId!) ?? 0) + (km.get(t.id) ?? 0));

  const byTruck = new Map<string, typeof fills>();
  for (const f of fills) byTruck.set(f.vehicleId!, [...(byTruck.get(f.vehicleId!) ?? []), f]);

  const trucks: TruckFuel[] = [];
  for (const [vid, all] of byTruck) {
    const period = all.filter((f) => f.expense_date >= r.start);
    if (!period.length) continue;
    const litres = period.reduce((s, f) => s + (num(f.fuel_litres) ?? 0), 0);
    const cost = period.reduce((s, f) => s + Number(f.amount), 0);
    const toFill = (f: (typeof all)[number]): FuelFill => ({ litres: num(f.fuel_litres) ?? 0, odometer_km: f.odometer_km, day: dayIn(f.expense_date, r.tz) });
    const span = kmPerLitre(period.map(toFill));
    const eff = kmPerLitre(all.map(toFill));
    const gps = gpsKmByTruck.get(vid) ?? 0;
    const kmVal = span ? span.km : gps > 0 ? Math.round(gps) : null;
    const v = all[0].vehicle!;
    const lastOdo = [...all].reverse().find((f) => f.odometer_km)?.odometer_km ?? null;
    trucks.push({
      vehicle: { id: v.id, plate: v.plate_number, image: inlineImageLink('vehicle', v.id, v.image_url) },
      fills: period.length,
      litres: Math.round(litres * 100) / 100,
      cost: Math.round(cost * 100) / 100,
      avg_price: litres > 0 ? Math.round((cost / litres) * 1000) / 1000 : null,
      km: kmVal,
      km_source: span ? 'odometer' : gps > 0 ? 'gps' : null,
      km_per_litre: eff?.kmPerLitre ?? null,
      cost_per_km: kmVal ? Math.round((cost / kmVal) * 100) / 100 : null,
      last_odometer: lastOdo,
      last_fill_at: all[all.length - 1].expense_date.toISOString(),
    });
  }
  trucks.sort((a, b) => b.cost - a.cost);
  const litres = trucks.reduce((s, t) => s + t.litres, 0);
  const cost = trucks.reduce((s, t) => s + t.cost, 0);
  const missingOdometer = inPeriod.filter((f) => !f.odometer_km).length;
  return {
    range: { start: r.startDay, end: r.endDay },
    price,
    totals: {
      fills: inPeriod.length,
      litres: Math.round(litres * 100) / 100,
      cost: Math.round(cost * 100) / 100,
      avg_price: litres > 0 ? Math.round((cost / litres) * 1000) / 1000 : null,
      trucks: trucks.length,
      missing_odometer: missingOdometer,
    },
    trucks,
  };
}

/** What the add form prefills for a truck: company price, its last reading, km/L, and the trip it was on. */
export async function fuelContext(vehicleId: string, at?: string) {
  const when = at && !isNaN(Date.parse(at)) ? new Date(at) : new Date();
  const [price, last, recent, trip] = await Promise.all([
    getFuelPrice(),
    prisma.expense.findFirst({
      where: { deletedAt: null, category: FUEL_CATEGORY, vehicleId, odometer_km: { not: null } },
      orderBy: { expense_date: 'desc' },
      select: { odometer_km: true, expense_date: true, fuel_litres: true, station: true },
    }),
    prisma.expense.findMany({
      where: { deletedAt: null, category: FUEL_CATEGORY, vehicleId, expense_date: { gte: new Date(Date.now() - 90 * 86_400_000) } },
      select: { fuel_litres: true, odometer_km: true, expense_date: true },
    }),
    matchTrip(vehicleId, when),
  ]);
  const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { current_odometer: true } });
  const eff = kmPerLitre(recent.map((f) => ({ litres: num(f.fuel_litres) ?? 0, odometer_km: f.odometer_km, day: '' })));
  return {
    price,
    last_fill: last ? { odometer_km: last.odometer_km, at: last.expense_date.toISOString(), litres: num(last.fuel_litres), station: last.station } : null,
    tracker_odometer: vehicle?.current_odometer || null,
    km_per_litre: eff?.kmPerLitre ?? null,
    trip,
  };
}

/** The trip a truck was on at that moment (running then), else the one it started that day. */
async function matchTrip(vehicleId: string, when: Date) {
  const select = { id: true, ref_id: true, customerId: true, customer: { select: { name: true, logo_url: true } }, driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true } } } as const;
  const running = await prisma.trip.findFirst({
    where: { deletedAt: null, vehicleId, actual_start: { lte: when }, OR: [{ actual_end: null }, { actual_end: { gte: when } }] },
    orderBy: { actual_start: 'desc' },
    select,
  });
  const t = running ?? (await prisma.trip.findFirst({
    where: { deletedAt: null, vehicleId, planned_start: { gte: new Date(when.getTime() - 12 * 3_600_000), lte: new Date(when.getTime() + 12 * 3_600_000) } },
    orderBy: { planned_start: 'asc' },
    select,
  }));
  return t ? { id: t.id, ref: t.ref_id, customer: t.customer?.name ?? null, customer_logo: inlineImageLink('customer', t.customerId, t.customer?.logo_url), driver: t.driver ? { id: t.driver.id, name: `${t.driver.first_name} ${t.driver.last_name}`.trim(), avatar: inlineImageLink('driver', t.driver.id, t.driver.avatar_url) } : null } : null;
}

export interface NewFill {
  vehicle_id: string;
  trip_id?: string | null;
  /** 'auto' = match the trip from the truck and time. */
  match_trip?: boolean;
  at?: string;
  /** A date range ending at `at`: the petrol pump's totals for those days, not one fill. */
  period_start?: string | null;
  litres: number;
  price_per_litre: number;
  amount?: number | null;
  vat_amount?: number | null;
  odometer_km?: number | null;
  /** Save even though the reading is lower than the truck's last one. */
  odometer_ok?: boolean;
  station?: string | null;
  payment_method?: string | null;
  note?: string | null;
  receipt_url?: string | null;
}

export type FillCheck = { ok: true; data: Prisma.ExpenseUncheckedCreateInput } | { ok: false; status: number; code: string; message: string };

/** Validates a fill and turns it into an Expense row (ref id is added by the caller). */
export async function prepareFill(f: NewFill, userId: string | null, via: 'web' | 'operator_app'): Promise<FillCheck> {
  if (!(f.price_per_litre > 0) || f.price_per_litre > 50) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'Price per litre looks wrong.' };
  const vehicle = await prisma.vehicle.findFirst({ where: { id: f.vehicle_id, deletedAt: null }, select: { id: true } });
  if (!vehicle) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'Pick the truck.' };
  const at = f.at && !isNaN(Date.parse(f.at)) ? new Date(f.at) : new Date();
  if (at.getTime() > Date.now() + 10 * 60_000) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'The fill time is in the future.' };
  let periodStart: Date | null = null;
  if (f.period_start) {
    if (isNaN(Date.parse(f.period_start))) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'Pick the start of the period.' };
    periodStart = new Date(f.period_start);
    if (periodStart.getTime() > at.getTime()) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'The period starts after it ends.' };
    if (at.getTime() - periodStart.getTime() > 62 * 86_400_000) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'The period is longer than two months.' };
  }
  // A period's litres are the sum of many fills.
  const maxLitres = periodStart ? 50_000 : 2000;
  if (!(f.litres > 0) || f.litres > maxLitres) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: `Litres must be between 0 and ${maxLitres.toLocaleString('en-US')}.` };

  if (f.odometer_km != null && f.odometer_km > 0 && !f.odometer_ok) {
    const before = await prisma.expense.findFirst({
      where: { deletedAt: null, category: FUEL_CATEGORY, vehicleId: f.vehicle_id, odometer_km: { not: null }, expense_date: { lt: at } },
      orderBy: { expense_date: 'desc' },
      select: { odometer_km: true },
    });
    if (odometerGoesBack(f.odometer_km, before?.odometer_km)) {
      return { ok: false, status: 409, code: 'ODOMETER_BACK', message: `The odometer was ${Math.round(before!.odometer_km!)} km at the last fill — ${Math.round(f.odometer_km)} km is lower. Check it, or save anyway.` };
    }
  }

  // Fuel links to a trip or a truck only (shared-types EXPENSE_CATEGORY_RULES); the driver
  // shows through the trip.
  let tripId: string | null = null;
  if (f.trip_id) {
    const t = await prisma.trip.findFirst({ where: { id: f.trip_id, deletedAt: null }, select: { id: true } });
    if (!t) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'That trip was not found.' };
    tripId = t.id;
  } else if (f.match_trip !== false && !periodStart) {
    // A period spans many trips: it counts on the truck only.
    tripId = (await matchTrip(f.vehicle_id, at))?.id ?? null;
  }

  const computed = fuelAmount(f.litres, f.price_per_litre);
  const amount = f.amount != null && f.amount > 0 ? Math.round(f.amount * 100) / 100 : computed;
  const vat = f.vat_amount != null && f.vat_amount > 0 ? f.vat_amount : 0;
  if (vat > amount) return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'VAT is more than the amount.' };

  return {
    ok: true,
    data: {
      category: FUEL_CATEGORY,
      status: 'Paid',
      vehicleId: f.vehicle_id,
      tripId,
      amount,
      vat_amount: vat,
      currency: 'SAR',
      expense_date: at,
      payment_method: f.payment_method?.trim() || 'Petro app',
      payee: f.station?.trim() || null,
      description: f.note?.trim() || null,
      fuel_litres: f.litres,
      fuel_price_per_litre: f.price_per_litre,
      odometer_km: f.odometer_km && f.odometer_km > 0 ? f.odometer_km : null,
      fuel_period_start: periodStart,
      station: f.station?.trim() || null,
      receipt_url: f.receipt_url || null,
      entered_via: via,
      created_by: userId,
    },
  };
}
