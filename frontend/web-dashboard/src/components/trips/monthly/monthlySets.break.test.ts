import { describe, expect, it } from 'vitest';
import { monthlySetDay } from '@mercon/shared-types';
import type { MonthlyBoardCompany, MonthlyBoardTrip } from '@/services/tripService';
import { previousSetBanner, setCounts, setWhatsAppMessage, tripsInSet, loadingSpan, setDayOf } from './monthlySets';

const TZ = 'Asia/Riyadh';
let n = 0;
const trip = (iso: string | null, over: Partial<MonthlyBoardTrip> = {}): MonthlyBoardTrip => ({
  id: `b${++n}`, ref_id: `TRP-${n}`, status: 'Scheduled', date: iso ? iso.slice(0, 10) : '2026-11-09',
  planned_start: iso, planned_end: null, actual_start: null, actual_end: null, date_is_inferred: false,
  driver: { id: `d${n}`, ref_id: null, name: `Driver ${n}`, phone_primary: '0510785259' },
  vehicle: { id: `v${n}`, ref_id: null, plate_number: `PLT-${n}`, asset_type: 'Truck' },
  vehicle_type: '10 TON', rate_category: 'Round Trip', billing_type: 'Monthly', billing_amount: 1, currency: 'SAR',
  rate_card: null, origin: 'RUH — Riyadh', destination: 'HOF — Hofuf', ...over,
} as MonthlyBoardTrip);
const co = (id: string, trips: MonthlyBoardTrip[]): MonthlyBoardCompany => ({
  customer: { id, name: id.toUpperCase(), contact_phone: '' }, total_trips: trips.length, total_billed: 0,
  unassigned_trips: 0, drivers: [], vehicles: [], categories: [],
  days: [{ date: '2026-11-09', trips }],
} as MonthlyBoardCompany);

describe('break: boundaries and zones', () => {
  it('05:59:59 vs 06:00:00 Riyadh (seconds precision)', () => {
    expect(monthlySetDay('2026-11-10T05:59:59+03:00', TZ)).toBe('2026-11-09');
    expect(monthlySetDay('2026-11-10T06:00:00+03:00', TZ)).toBe('2026-11-10');
  });
  it('Kolkata (+5:30) and UTC use local cutoff', () => {
    expect(monthlySetDay('2026-11-10T05:59:00+05:30', 'Asia/Kolkata')).toBe('2026-11-09');
    expect(monthlySetDay('2026-11-10T06:00:00+05:30', 'Asia/Kolkata')).toBe('2026-11-10');
    expect(monthlySetDay('2026-11-10T05:59:59Z', 'UTC')).toBe('2026-11-09');
    expect(monthlySetDay('2026-11-10T06:00:00Z', 'UTC')).toBe('2026-11-10');
  });
  it('New York DST fall-back (3 Nov 2026): 06:00 local is still new day, 05:59 previous', () => {
    // EST after 01:00-ish fallback; 06:00 EST = 11:00Z
    expect(monthlySetDay('2026-11-03T10:59:00Z', 'America/New_York')).toBe('2026-11-02');
    expect(monthlySetDay('2026-11-03T11:00:00Z', 'America/New_York')).toBe('2026-11-03');
    // day of the change itself (1 Nov, 06:00 EST = 11:00Z; 05:59 EST = 10:59Z)
    expect(monthlySetDay('2026-11-01T10:59:00Z', 'America/New_York')).toBe('2026-10-31');
    expect(monthlySetDay('2026-11-01T11:00:00Z', 'America/New_York')).toBe('2026-11-01');
  });
  it('1 Jan 00:30 belongs to 31 Dec set across the year; set is found on the 31 Dec query', () => {
    const t = trip('2027-01-01T00:30:00+03:00', { date: '2027-01-01' });
    expect(tripsInSet([co('a', [t])], 'a', '2026-12-31', TZ)).toHaveLength(1);
    expect(tripsInSet([co('a', [t])], 'a', '2027-01-01', TZ)).toHaveLength(0);
  });
});

describe('break: filtering', () => {
  it('billing_type variants', () => {
    const iso = '2026-11-09T12:00:00+03:00';
    const ts = [
      trip(iso, { billing_type: 'MONTHLY' }), trip(iso, { billing_type: 'monthly' }),
      trip(iso, { billing_type: null }), trip(iso, { billing_type: 'Extra' }), trip(iso, { billing_type: 'Bi-monthly' }),
    ];
    const got = tripsInSet([co('a', ts)], 'a', '2026-11-09', TZ).map((t) => t.billing_type);
    expect(got).toEqual(['MONTHLY', 'monthly']); // "Bi-monthly" must not match
  });
  it('no planned_start falls back to board date; duplicates across two month boards counted once; cancelled excluded', () => {
    const noStart = trip(null, { date: '2026-11-09' });
    const cancelled = trip('2026-11-09T13:00:00+03:00', { status: 'Cancelled' });
    const dup = trip('2026-11-10T01:00:00+03:00', { date: '2026-11-10' });
    const got = tripsInSet([co('a', [noStart, cancelled, dup]), co('a', [dup])], 'a', '2026-11-09', TZ);
    expect(got.map((t) => t.id).sort()).toEqual([noStart.id, dup.id].sort());
    expect(setDayOf(noStart, TZ)).toBe('2026-11-09');
  });
  it('ordering: null-start trip must not displace timed ones in loading span / sorted by time', () => {
    const late = trip('2026-11-09T23:00:00+03:00'), early = trip('2026-11-09T11:00:00+03:00');
    const noStart = trip(null, { date: '2026-11-09' });
    const got = tripsInSet([co('a', [late, noStart, early])], 'a', '2026-11-09', TZ);
    expect(got.filter((t) => t.planned_start).map((t) => t.id)).toEqual([early.id, late.id]);
    expect(loadingSpan(got, '2026-11-09', TZ)!.first.time).toBe('11:00');
  });
  it('mixed-offset ISO strings still sort chronologically', () => {
    const a = trip('2026-11-09T23:00:00+03:00'); // 20:00Z
    const b = trip('2026-11-09T21:00:00Z');      // 00:00 Riyadh next day, later
    const got = tripsInSet([co('a', [b, a])], 'a', '2026-11-09', TZ).map((t) => t.id);
    expect(got).toEqual([a.id, b.id]);
  });
});

describe('break: banner and WhatsApp', () => {
  it('no banner when previous set is entirely done/invoiced; banner when one remains; cancelled-only ignored', () => {
    const done = [trip('2026-11-08T12:00:00+03:00', { status: 'Completed' }), trip('2026-11-09T02:00:00+03:00', { status: 'Invoiced' })];
    expect(previousSetBanner([co('a', done)], 'a', '2026-11-09', TZ)).toBeNull();
    const open = [...done, trip('2026-11-08T15:00:00+03:00', { status: 'Loading' })];
    expect(previousSetBanner([co('a', open)], 'a', '2026-11-09', TZ)!.counts.running).toBe(1);
    expect(previousSetBanner([co('a', [trip('2026-11-08T15:00:00+03:00', { status: 'Cancelled' })])], 'a', '2026-11-09', TZ)).toBeNull();
  });
  it('WhatsApp message is one message with only the set trips', () => {
    const inSet = [trip('2026-11-09T11:00:00+03:00', { driver: { id: 'x', ref_id: null, name: 'INSET_ONE', phone_primary: '1' } }),
      trip('2026-11-10T02:00:00+03:00', { date: '2026-11-10', driver: { id: 'y', ref_id: null, name: 'INSET_TWO', phone_primary: '2' } })];
    const out = trip('2026-11-10T07:00:00+03:00', { date: '2026-11-10', driver: { id: 'z', ref_id: null, name: 'OUTSIDER', phone_primary: '3' } });
    const set = tripsInSet([co('a', [...inSet, out])], 'a', '2026-11-09', TZ);
    expect(setCounts(set).total).toBe(2);
    const msg = setWhatsAppMessage(set, 'A', TZ);
    expect(msg).toContain('INSET_ONE'); expect(msg).toContain('INSET_TWO'); expect(msg).not.toContain('OUTSIDER');
    expect(setWhatsAppMessage([], 'A', TZ)).toBe('');
  });
});
