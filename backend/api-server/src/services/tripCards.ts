/**
 * Compact "who / what / when" cards for the operator app's Notifications tabs
 * (From drivers, To do, Activity): the faces and tags a row shows instead of a
 * sentence — driver photo, customer logo, trip no., date, from → to, round trip
 * or one-way (or 10 / 12 h duty), truck plate. Read-only, one query per kind.
 */
import type { PrismaClient } from '@prisma/client';
import { dutyHours, tripEnds } from '@mercon/shared-types';

export interface TripCard {
  id: string;
  ref_id: string | null;
  status: string;
  planned_start: Date | null;
  actual_start: Date | null;
  actual_end: Date | null;
  from: string | null;
  to: string | null;
  /** A round trip's last stop (null one-way). */
  back: string | null;
  round: boolean;
  /** 10 or 12 for an hourly duty trip, else null. */
  duty_hours: number | null;
  stops: number;
  third_party: boolean;
  carrier_name: string | null;
  plate: string | null;
  /** Billed on the monthly contract (quotation "Per Month"); else an extra trip. */
  monthly: boolean;
  /** Truck size it was quoted for ("10 TON"), when known. */
  size: string | null;
  customer: { id: string; name: string; logo_url: string | null } | null;
  driver: { id: string; name: string; avatar_url: string | null; phone: string | null } | null;
}

/** Same rule as the operator app's isMonthly: the quotation's pricing basis is "Per Month". */
const isPerMonth = (v: string | null | undefined) => /^per[\s_]*month$/i.test(String(v ?? '').trim());

export interface DriverCard {
  id: string;
  ref_id: string | null;
  name: string;
  avatar_url: string | null;
  phone: string | null;
}

/** At most this many of each per request — a feed is 50 notifications. */
export const MAX_CARDS = 100;

const place = (st: { location_name: string | null } | null) =>
  (st?.location_name || '').replace(/\[RETURN:.*?\]/gi, '').split(',')[0].trim() || null;

const fullName = (d: { first_name: string; last_name: string }) => `${d.first_name} ${d.last_name}`.trim();

export async function loadTripCards(prisma: PrismaClient, ids: string[]): Promise<TripCard[]> {
  if (ids.length === 0) return [];
  const trips = await prisma.trip.findMany({
    where: { id: { in: ids.slice(0, MAX_CARDS) } },
    select: {
      id: true, ref_id: true, status: true, planned_start: true, actual_start: true, actual_end: true, rate_category: true,
      is_third_party: true, carrier_name: true,
      customer: { select: { id: true, name: true, logo_url: true } },
      vehicle: { select: { plate_number: true } },
      quotation: { select: { pricing_basis: true, vehicle_class: true } },
      financials: { select: { quotation_pricing_basis: true, quotation_vehicle_class: true } },
      driver: { select: { id: true, first_name: true, last_name: true, avatar_url: true, phone_primary: true } },
      stops: {
        where: { deletedAt: null },
        select: { stop_sequence: true, stop_type: true, leg_index: true, location_name: true },
        orderBy: { stop_sequence: 'asc' },
      },
    },
  });
  return trips.map((t) => {
    const ends = tripEnds(t.stops, t.rate_category);
    return {
      id: t.id,
      ref_id: t.ref_id,
      status: String(t.status),
      planned_start: t.planned_start,
      actual_start: t.actual_start,
      actual_end: t.actual_end,
      from: place(ends.from),
      to: place(ends.to),
      back: place(ends.back),
      round: ends.round,
      duty_hours: dutyHours(t.rate_category),
      stops: t.stops.length,
      third_party: t.is_third_party,
      carrier_name: t.carrier_name,
      plate: t.vehicle?.plate_number ?? null,
      // The pictures on a card say what kind of trip it is (UI/UX plan rule 6): Monthly / Extra, size.
      monthly: isPerMonth(t.quotation?.pricing_basis ?? t.financials?.quotation_pricing_basis),
      size: (t.quotation?.vehicle_class ?? t.financials?.quotation_vehicle_class ?? null)?.trim() || null,
      customer: t.customer ? { id: t.customer.id, name: t.customer.name, logo_url: t.customer.logo_url } : null,
      // A third-party trip's driver is the partner's, never one of ours with a photo on file.
      driver: t.driver && !t.is_third_party
        ? { id: t.driver.id, name: fullName(t.driver), avatar_url: t.driver.avatar_url, phone: t.driver.phone_primary }
        : null,
    };
  });
}

export async function loadDriverCards(prisma: PrismaClient, ids: string[]): Promise<DriverCard[]> {
  if (ids.length === 0) return [];
  const drivers = await prisma.driver.findMany({
    where: { id: { in: ids.slice(0, MAX_CARDS) } },
    select: { id: true, ref_id: true, first_name: true, last_name: true, avatar_url: true, phone_primary: true },
  });
  return drivers.map((d) => ({ id: d.id, ref_id: d.ref_id, name: fullName(d), avatar_url: d.avatar_url, phone: d.phone_primary }));
}
