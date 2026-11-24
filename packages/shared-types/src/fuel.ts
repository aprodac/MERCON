/**
 * Fuel: one set of rules for the API, the web and the operator app (owner, 17 Nov).
 *
 *  - Fuel is bought through the Petro app; integrating it costs too much, so the office copies
 *    each fill in by hand. A fuel entry is an Expense with category "Fuel": litres × price per
 *    litre = amount, the odometer at the pump, the station and the receipt (screenshot).
 *  - The company's diesel price prefills every entry and estimates fuel on trips with no receipt.
 *  - Km per litre per truck comes from the fuel log itself: the km between the first and last
 *    odometer readings over the litres filled in between (the last fill is fuel for the km after
 *    it, so it is left out). Nobody types it.
 *  - Km driven comes from the GPS path a trip already records.
 */
import { haversineKm } from './fleetRules';

export const FUEL_CATEGORY = 'Fuel';

export type EnteredVia = 'web' | 'operator_app';

/** How the fuel was paid: the Petro app (almost always), or cash. */
export const FUEL_PAYMENT_METHODS = ['Petro app', 'Company cash', 'Driver paid'] as const;
export type FuelPaymentMethod = (typeof FUEL_PAYMENT_METHODS)[number];

/** litres × price, to the halala. */
export const fuelAmount = (litres: number, pricePerLitre: number) => Math.round(litres * pricePerLitre * 100) / 100;

/** A filled amount that doesn't match litres × price by more than 1 SAR is probably a typo. */
export const fuelAmountMismatch = (amount: number, litres: number, pricePerLitre: number) =>
  Math.abs(amount - fuelAmount(litres, pricePerLitre)) > 1;

export interface FuelFill { litres: number; odometer_km: number | null; day: string }

/**
 * Km per litre from a truck's fills (any order): km between the first and last odometer readings
 * over the litres of every fill except the last. Null with fewer than two readings or no distance.
 */
export function kmPerLitre(fills: FuelFill[]): { kmPerLitre: number; km: number; litres: number } | null {
  const read = fills.filter((f) => f.odometer_km != null && f.odometer_km > 0 && f.litres > 0).sort((a, b) => a.odometer_km! - b.odometer_km!);
  if (read.length < 2) return null;
  const km = read[read.length - 1].odometer_km! - read[0].odometer_km!;
  const litres = read.slice(0, -1).reduce((s, f) => s + f.litres, 0);
  if (km <= 0 || litres <= 0) return null;
  return { kmPerLitre: Math.round((km / litres) * 100) / 100, km: Math.round(km), litres: Math.round(litres * 100) / 100 };
}

/** A new reading lower than the truck's last one is almost always a typo. */
export const odometerGoesBack = (reading: number, lastReading: number | null | undefined) =>
  lastReading != null && lastReading > 0 && reading > 0 && reading < lastReading - 1;

export interface PathPoint { lat: number; lng: number; at: number }

/**
 * Km along a GPS path, in time order: jumps a truck can't make (over 160 km/h between two fixes,
 * a phone swapping to a cell-tower fix) and jitter under 30 m are left out.
 */
export function pathKm(points: PathPoint[]): number {
  const pts = [...points].filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0)).sort((a, b) => a.at - b.at);
  let km = 0;
  let prev: PathPoint | null = null;
  for (const p of pts) {
    if (!prev) { prev = p; continue; }
    const d = haversineKm(prev, p);
    const hours = Math.max((p.at - prev.at) / 3_600_000, 1 / 3600);
    if (d < 0.03) continue;
    if (d / hours > 160) continue; // a bad fix: measure from the last good point
    km += d;
    prev = p;
  }
  return Math.round(km * 10) / 10;
}

/** Fuel a trip should have used: km ÷ km per litre × price. Null without all three. */
export function estimatedFuelCost(km: number | null, kmPerL: number | null, price: number | null): number | null {
  if (!km || !kmPerL || !price) return null;
  return Math.round((km / kmPerL) * price * 100) / 100;
}
