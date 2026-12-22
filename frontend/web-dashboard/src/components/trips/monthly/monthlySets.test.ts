import { describe, expect, it } from 'vitest';
import { monthlySetDay, shiftDay } from '@mercon/shared-types';
import type { MonthlyBoardCompany, MonthlyBoardTrip } from '@/services/tripService';
import {
  busiestMonthlyCustomer, loadingSpan, previousSetBanner, setCounts, setStatusChip, setWhatsAppMessage, tripsInSet,
} from './monthlySets';
import { buildGroups } from './monthlyGrid';

const TZ = 'Asia/Riyadh';
/** Riyadh is UTC+3, no DST: local "YYYY-MM-DD HH:mm" → ISO instant. */
const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+03:00`).toISOString();

describe('monthlySetDay', () => {
  it('23:30 stays on the same day', () => expect(monthlySetDay(at('2026-11-09', '23:30'), TZ)).toBe('2026-11-09'));
  it('00:30 and 02:00 belong to the previous day', () => {
    expect(monthlySetDay(at('2026-11-10', '00:30'), TZ)).toBe('2026-11-09');
    expect(monthlySetDay(at('2026-11-10', '02:00'), TZ)).toBe('2026-11-09');
    expect(monthlySetDay(at('2026-11-10', '05:59'), TZ)).toBe('2026-11-09');
  });
  it('06:00 is the new day', () => expect(monthlySetDay(at('2026-11-10', '06:00'), TZ)).toBe('2026-11-10'));
  it('crosses a month boundary', () => {
    expect(monthlySetDay(at('2026-12-01', '01:30'), TZ)).toBe('2026-11-30');
    expect(monthlySetDay(at('2027-01-01', '00:00'), TZ)).toBe('2026-12-31');
  });
  it('uses the deployment zone, not UTC', () => {
    // 22:30 UTC on the 9th is 01:30 on the 10th in Riyadh → 9th's set.
    expect(monthlySetDay('2026-11-09T22:30:00Z', TZ)).toBe('2026-11-09');
    expect(monthlySetDay('2026-11-09T22:30:00Z', 'UTC')).toBe('2026-11-09');
  });
  it('shiftDay', () => expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30'));
});

let n = 0;
const trip = (day: string, hm: string, over: Partial<MonthlyBoardTrip> = {}): MonthlyBoardTrip => ({
  id: `t${++n}`, ref_id: `TRP-${n}`, status: 'Scheduled', date: day, planned_start: at(day, hm), planned_end: null,
  actual_start: null, actual_end: null, date_is_inferred: false,
  driver: { id: `d${n}`, ref_id: null, name: `Driver ${n}`, phone_primary: '0510785259' },
  vehicle: { id: `v${n}`, ref_id: null, plate_number: `PLT-${n}`, asset_type: 'Truck' },
  vehicle_type: '10 TON', rate_category: 'Round Trip', billing_type: 'Monthly', billing_amount: 1000, currency: 'SAR',
  rate_card: null, origin: 'RUH — Riyadh', destination: 'HOF — Hofuf', ...over,
} as MonthlyBoardTrip);

const co = (id: string, trips: MonthlyBoardTrip[]): MonthlyBoardCompany => {
  const days = new Map<string, MonthlyBoardTrip[]>();
  for (const t of trips) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return {
    customer: { id, name: id.toUpperCase(), contact_phone: '' }, total_trips: trips.length, total_billed: 0,
    unassigned_trips: 0, drivers: [], vehicles: [], categories: [],
    days: [...days].map(([date, ts]) => ({ date, trips: ts })),
  };
};

describe('Daily sets — whole journey for JDL on 9 Nov', () => {
  const a = trip('2026-11-09', '11:00', { status: 'Completed', actual_end: at('2026-11-09', '20:00') });
  const b = trip('2026-11-09', '23:30', { status: 'InTransit' });
  const c = trip('2026-11-10', '02:00'); // board date = 10 Nov, but 9 Nov's set
  const d = trip('2026-11-10', '06:00'); // 10 Nov's set
  const extra = trip('2026-11-09', '14:00', { billing_type: 'Extra' });
  const cancelled = trip('2026-11-09', '15:00', { status: 'Cancelled' });
  const other = trip('2026-11-09', '12:00');
  const companies = [co('jdl', [a, b, c, d, extra, cancelled]), co('acme', [other])];

  it('lists 02:00 on 10 Nov in the 9 Nov set, 06:00 in 10 Nov', () => {
    const set9 = tripsInSet(companies, 'jdl', '2026-11-09', TZ).map((t) => t.id);
    expect(set9).toEqual([a.id, b.id, c.id]);
    expect(tripsInSet(companies, 'jdl', '2026-11-10', TZ).map((t) => t.id)).toEqual([d.id]);
  });
  it('counts match statuses; extra, cancelled and other customers excluded', () => {
    expect(setCounts(tripsInSet(companies, 'jdl', '2026-11-09', TZ))).toEqual({ total: 3, done: 1, running: 1, scheduled: 1 });
  });
  it('span tags past-midnight rows', () => {
    const span = loadingSpan(tripsInSet(companies, 'jdl', '2026-11-09', TZ), '2026-11-09', TZ)!;
    expect(span.first).toEqual({ time: '11:00', nextDay: false });
    expect(span.last).toEqual({ time: '02:00', nextDay: true });
  });
  it('status chips', () => {
    expect(setStatusChip(a, TZ)).toEqual({ label: 'Done · 20:00', tone: 'green' });
    expect(setStatusChip({ ...b, driver_workflow_state: 'IN_TRANSIT_RETURN' }, TZ).label).toBe('Leg 2 · returning');
    expect(setStatusChip(c, TZ).label).toBe('Scheduled');
    // TRP-0618 (TestFlight 20 Dec): the status lags; the stops say where the truck is.
    expect(setStatusChip({ ...c, actual_start: '2026-12-20T09:27:00Z' }, TZ).label).toBe('Started');
    expect(setStatusChip({ ...c, status: 'Loading', actual_start: '2026-12-20T09:27:00Z', loaded: true }, TZ).label).toBe('On the road');
  });
  it('Send set on WhatsApp = one message with exactly the set trips', () => {
    const set = tripsInSet(companies, 'jdl', '2026-11-09', TZ);
    const msg = setWhatsAppMessage(set, 'JDL', TZ);
    for (const t of set) expect(msg).toContain(t.vehicle!.plate_number);
    for (const t of [d, extra, cancelled, other]) expect(msg).not.toContain(t.vehicle!.plate_number);
    expect(msg.match(/^\d+\. /gm)).toHaveLength(3);
  });
  it('previous-set banner lists unfinished trips', () => {
    const banner = previousSetBanner(companies, 'jdl', '2026-11-10', TZ)!;
    expect(banner.day).toBe('2026-11-09');
    expect(banner.counts.done).toBe(1);
    expect(banner.unfinished.map((t) => t.id)).toEqual([b.id, c.id]);
    expect(previousSetBanner(companies, 'jdl', '2026-11-09', TZ)).toBeNull();
  });
  it('defaults to the customer with most monthly trips', () => expect(busiestMonthlyCustomer(companies)).toBe('jdl'));
  it('month grid keeps the board date rule (02:00 on 10 Nov stays on the 10th)', () => {
    const g = buildGroups(companies[0])[0];
    expect(g.trips.find((t) => t.id === c.id)!.date).toBe('2026-11-10');
  });
});

// Owner 21 Dec, Monthly trips: "which stop completed, which stop going, at what time loaded, due time".
import { boardProgress, setProgressLine } from '@mercon/shared-types';
describe('progress line', () => {
  const tz = 'Asia/Riyadh';
  // TRP-0597: Riyadh → Hofuf → Riyadh, booked 23:30, TT 4 h each way; loaded 23:41, at Hofuf 03:20.
  const stops = [
    { stop_sequence: 1, stop_type: 'Pickup', location_name: 'Riyadh', planned_arrival: '2026-12-20T20:30:00Z', actual_arrival: '2026-12-20T20:30:00Z', actual_departure: '2026-12-20T20:41:00Z', leg_index: 0 },
    { stop_sequence: 2, stop_type: 'Dropoff', location_name: 'Hofuf', planned_arrival: '2026-12-21T00:30:00Z', actual_arrival: '2026-12-21T00:20:00Z', actual_departure: '2026-12-21T00:50:00Z', leg_index: 0 },
    { stop_sequence: 3, stop_type: 'Pickup', location_name: 'Hofuf', planned_arrival: '2026-12-21T01:00:00Z', actual_arrival: '2026-12-21T00:50:00Z', actual_departure: '2026-12-21T00:55:00Z', leg_index: 1 },
    { stop_sequence: 4, stop_type: 'Dropoff', location_name: 'Riyadh', planned_arrival: '2026-12-21T05:00:00Z', leg_index: 1 },
  ];
  const base = { status: 'InTransit', rate_category: 'ROUND TRIP', planned_start: '2026-12-20T20:30:00Z', actual_start: '2026-12-20T20:10:00Z', stops };
  it('says loaded, the last stop done and the next stop with its due time', () => {
    const progress = boardProgress(base, Date.parse('2026-12-21T02:00:00Z'));
    expect(progress?.next?.name).toBe('Riyadh');
    const line = setProgressLine({ ...base, progress, actual_end: null } as unknown as MonthlyBoardTrip, tz);
    expect(line).toContain('Loaded 23:41');
    expect(line).toContain('✓ Hofuf left 03:55 (21 Dec)');
    expect(line).toMatch(/→ Riyadh due \d\d:\d\d \(21 Dec\)/);
  });
  it('shows nothing before the start or once done', () => {
    const fresh = { ...base, actual_start: null, stops: stops.map((s) => ({ ...s, actual_arrival: undefined, actual_departure: undefined })) };
    expect(setProgressLine({ ...fresh, progress: boardProgress(fresh) } as unknown as MonthlyBoardTrip, tz)).toBeNull();
    expect(setProgressLine({ ...base, status: 'Completed', progress: boardProgress(base) } as unknown as MonthlyBoardTrip, tz)).toBeNull();
  });
  // TestFlight 22 Dec, TRP-0630: 4/4 stops, not finished yet, still blue as if on the road.
  it('at the last stop it has arrived and waits for confirming, it is not on the road', () => {
    const there = { ...base, stops: stops.map((s, i) => (i === 3 ? { ...s, actual_arrival: '2026-12-21T04:47:00Z', actual_departure: '2026-12-21T05:10:00Z' } : s)) };
    const t = { ...there, progress: boardProgress(there), actual_end: null } as unknown as MonthlyBoardTrip;
    expect(setStatusChip(t, tz).label).toBe('Arrived 07:47 · to confirm');
    expect(setProgressLine(t, tz)).toContain('✓ Riyadh arrived 07:47');
    expect(setStatusChip({ ...t, status: 'Completed' }, tz).label).toBe('Done');
    // A duty has no last stop: the next load can always come.
    expect(setStatusChip({ ...t, rate_category: '12_HRS' }, tz).label).toBe('On the road');
  });
});
