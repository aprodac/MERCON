import { describe, expect, it } from 'vitest';
import type { TimeToCheck } from '@/services/timeCheckService';
import {
  draftFor, groupsOf, isFresh, leftOnClock, matchesSearch, nextOpen, nextTripAfter, rowsOf, sortedStops, waitOf, wallToIso,
  clockOf, dateOf, departBefore, type CheckTrip,
} from '../timeCheckModel';

const TZ = 'Asia/Riyadh';
const H = 3_600_000;

const send = (id: string, trip: string, at: string, kind: 'screenshot' | 'photo' = 'screenshot'): TimeToCheck => ({
  id, entity_id: trip, kind, created_at: at, thumb: `/uploads/${id}.jpg`,
  trip: { ref_id: `TRP-${trip}`, customer: trip === 'a' ? 'JD' : 'Shipa', plate: '1234', driver: 'Ali Khan', from: 'Riyadh', to: 'Jeddah', round: false, planned_start: null, customer_app: kind === 'screenshot' },
});

const doc = (id: string, entry: string, at: string, opts: { stop?: string; status?: string } = {}) => ({
  id, file_url: `/uploads/${id}.jpg`, createdAt: at, status: opts.status ?? 'PendingReview',
  ai_extracted_json: { operation: 'log', log_entry: entry, ...(opts.stop ? { stop_id: opts.stop } : {}) },
});

const trip = (docs: ReturnType<typeof doc>[]): CheckTrip => ({
  id: 't1', ref_id: 'TRP-1', driver_workflow: 'EXTERNAL_APP', rate_category: 'Single Trip',
  stops: [
    { id: 's1', stop_sequence: 1, stop_type: 'Pickup', location_name: 'Riyadh DC', actual_arrival: null, actual_departure: null },
    { id: 's2', stop_sequence: 2, stop_type: 'Dropoff', location_name: 'Jeddah Hub', actual_arrival: null, actual_departure: null },
  ],
  documents: docs,
});

describe('queue', () => {
  it('groups sends per trip, longest waiting first', () => {
    const g = groupsOf([send('1', 'b', '2026-11-30T08:00:00Z', 'photo'), send('2', 'a', '2026-11-30T05:00:00Z'), send('3', 'a', '2026-11-30T09:00:00Z')]);
    expect(g.map((x) => [x.tripId, x.count])).toEqual([['a', 2], ['b', 1]]);
    expect(g[0].screenshots).toBe(true);
    expect(g[1].screenshots).toBe(false);
  });

  it('folds trips quiet for 3 days and picks the next trip', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    const [old, fresh] = groupsOf([send('1', 'a', '2026-11-20T08:00:00Z'), send('2', 'b', '2026-11-30T08:00:00Z')]);
    expect(isFresh(old, now)).toBe(false);
    expect(isFresh(fresh, now)).toBe(true);
    expect(nextTripAfter([old, fresh], 'x', now)?.tripId).toBe('b');
    expect(nextTripAfter([old, fresh], 'b', now)?.tripId).toBe('a');
  });

  it('says how long it waited', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(waitOf(now - 30 * 60_000, now)).toEqual({ text: '30m', tone: 'blue' });
    expect(waitOf(now - 5 * H, now)).toEqual({ text: '5h', tone: 'amber' });
    expect(waitOf(now - 72 * H, now)).toEqual({ text: '3d', tone: 'red' });
  });

  it('searches trip, customer, driver and truck', () => {
    const [g] = groupsOf([send('1', 'a', '2026-11-30T08:00:00Z')]);
    expect(matchesSearch(g, 'ali')).toBe(true);
    expect(matchesSearch(g, 'trp-a')).toBe(true);
    expect(matchesSearch(g, 'dammam')).toBe(false);
  });
});

describe('one trip', () => {
  const t = trip([
    doc('d1', 'e1', '2026-11-30T05:00:00Z', { stop: 's1', status: 'Verified' }),
    doc('d2', 'e2', '2026-11-30T09:00:00Z'),
    doc('d3', 'e3', '2026-11-30T11:00:00Z'),
  ]);
  const stops = sortedStops(t);
  const rows = rowsOf(t, stops);

  it('numbers the sends oldest first and marks the checked one', () => {
    expect(rows.map((r) => [r.n, r.e.id, r.checked])).toEqual([[1, 'e1', true], [2, 'e2', false], [3, 'e3', false]]);
    expect(rows[0].kind).toBe('Pickup');
  });

  it('opens the next unchecked one after a save, then earlier ones', () => {
    expect(nextOpen(rows, null)?.e.id).toBe('e2');
    expect(nextOpen(rows, 'e2')?.e.id).toBe('e3');
    expect(nextOpen(rows, 'e3')?.e.id).toBe('e2');
  });

  it('starts an unplaced send on the first stop no other send is on, at the time it was sent', () => {
    const d = draftFor(rows[1], rows, stops, false, undefined);
    expect(d.target).toBe('s2');
    expect(d.kind).toBe('Dropoff');
    expect(d.arrive).toBe('2026-11-30T09:00:00.000Z');
  });

  it('a duty never picks a planned stop', () => {
    expect(draftFor(rows[1], rows, stops, true, undefined).target).toBe('new');
  });
});

describe('times in the deployment zone', () => {
  it('round-trips wall date + clock', () => {
    const iso = wallToIso('2026-11-30', '14:05', TZ);
    expect(iso).toBe('2026-11-30T11:05:00.000Z');
    expect(clockOf(iso, TZ)).toBe('14:05');
    expect(dateOf(iso, TZ)).toBe('2026-11-30');
  });

  it('a Left clock earlier than Arrived is the next day', () => {
    const arrive = wallToIso('2026-11-30', '23:30', TZ);
    expect(dateOf(leftOnClock(arrive, '00:40', TZ), TZ)).toBe('2026-12-01');
    expect(dateOf(leftOnClock(arrive, '23:50', TZ), TZ)).toBe('2026-11-30');
  });

  it('flags Left before Arrived to the minute', () => {
    expect(departBefore('2026-11-30T10:00:30Z', '2026-11-30T10:00:00Z')).toBe(false);
    expect(departBefore('2026-11-30T10:01:00Z', '2026-11-30T10:00:00Z')).toBe(true);
  });
});
