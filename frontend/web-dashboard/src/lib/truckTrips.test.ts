import { describe, expect, it } from 'vitest';
import { clashingTrips, currentTripOf } from './truckTrips';
import { unitNote } from './fleetLive';
import { buildAlerts } from '@/components/dashboard/inbox/OperatorInbox';

const t = (id: string, status: string, start: string, driver = id, over = {}) => ({
  id, ref_id: id, status, planned_start: start, actual_start: ['InTransit', 'Loading'].includes(status) ? start : null, driver: { id: driver, first_name: driver }, ...over,
});

describe('a truck\'s trips', () => {
  it('talks about the trip it is out on, not the first or a finished one', () => {
    expect(currentTripOf([t('done', 'Completed', '2026-12-26'), t('next', 'Scheduled', '2026-12-27'), t('out', 'InTransit', '2026-12-28')])?.id).toBe('out');
    expect(currentTripOf([t('late', 'Delayed', '2026-12-26'), t('out', 'InTransit', '2026-12-28')])?.id).toBe('out');
    expect(currentTripOf([t('b', 'Scheduled', '2026-12-30'), t('a', 'Scheduled', '2026-12-29')])?.id).toBe('a');
    expect(currentTripOf([t('done', 'Completed', '2026-12-26')])).toBeUndefined();
  });
  it('flags one truck out with two drivers, first to leave first', () => {
    expect(clashingTrips([t('malak', 'InTransit', '2026-12-29'), t('iqbal', 'InTransit', '2026-12-28')]).map((x) => x.id)).toEqual(['iqbal', 'malak']);
    expect(clashingTrips([t('a', 'InTransit', '2026-12-28', 'same'), t('b', 'InTransit', '2026-12-29', 'same')])).toEqual([]);
    expect(clashingTrips([t('a', 'InTransit', '2026-12-28'), t('b', 'Delayed', '2026-12-29')])).toEqual([]);
  });
});

describe('the map says who really has the truck', () => {
  const unit: any = {
    key: 'v:1', vehicle: { plate_number: 'VRA-3358' }, driver: { name: 'Iqbal' }, position: { recorded_at: new Date().toISOString() }, feeds_gap_m: null,
    trip: { id: 't1', ref_id: 'TRP-0748', phase: 'active', next_stop_index: null, stops: [] },
    also_on: [{ trip_id: 't2', ref_id: 'TRP-0766', driver: 'Malak', plate: 'VRA-3358' }],
  };
  it('names the other trip, and the driver who is away', () => {
    expect(unitNote(unit)).toBe('Also on TRP-0766 (Malak). One of these trips has the wrong truck.');
    expect(unitNote({ ...unit, trip: null, also_on: [], driver_away: { ref_id: 'TRP-0748', driver: 'Iqbal', plate: 'VRA-3358' } })).toBe('Iqbal is out on TRP-0748 in VRA-3358, not in this truck.');
    expect(unitNote({ ...unit, also_on: undefined })).toBeNull();
  });
  it('raises an alert', () => {
    expect(buildAlerts([unit], []).map((a) => [a.title, a.detail])).toEqual([['VRA-3358 is on 2 trips at once', 'TRP-0748 Iqbal · TRP-0766 Malak']]);
    expect(buildAlerts([{ ...unit, also_on: [] }], [])).toEqual([]);
  });
});
