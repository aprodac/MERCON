import { describe, expect, it } from 'vitest';
import { stopTT } from './stopEvidence';

const R = (s: string) => new Date(`2026-12-${s}:00+03:00`).toISOString();
const trip = {
  rate_category: 'Round Trip',
  stops: [
    { id: 'a', stop_sequence: 1, leg_index: 0, stop_type: 'Pickup', location_name: 'Khamis Mushait', planned_arrival: R('21T17:30'), actual_arrival: R('21T19:56'), actual_departure: R('21T19:56') },
    { id: 'b', stop_sequence: 2, leg_index: 0, stop_type: 'Dropoff', location_name: 'najran', planned_arrival: R('21T22:30'), actual_arrival: R('22T01:14'), actual_departure: R('22T04:00') },
    { id: 'c', stop_sequence: 3, leg_index: 1, stop_type: 'Pickup', location_name: 'najran', actual_arrival: R('22T04:57'), actual_departure: R('22T07:57') },
    { id: 'd', stop_sequence: 4, leg_index: 1, stop_type: 'Dropoff', location_name: 'Khamis Mushait' },
  ],
};

describe('stopTT', () => {
  it('shows the sum the owner wrote: TT 5 h, left 19:56, due 00:56, reached 01:14, late 18', () => {
    expect(stopTT(trip, 'b')).toEqual({ ttMin: 300, ttFrom: 'planned', from: 'Khamis Mushait', leftAt: R('21T19:56'), due: R('22T00:56'), reachedAt: R('22T01:14'), late: 18 });
  });
  it('gives the way back its due time before it is reached, late only once overdue', () => {
    expect(stopTT(trip, 'd', Date.parse(R('22T12:00')))).toMatchObject({ ttMin: 300, ttFrom: 'way_out', from: 'najran', due: R('22T12:57'), reachedAt: null, late: null });
    expect(stopTT(trip, 'd', Date.parse(R('22T14:00')))).toMatchObject({ late: 63 });
  });
  it('uses the saved TT when nothing is planned, and nothing at a loading stop', () => {
    expect(stopTT({ ...trip, given_tt_min: { 1: 330 } }, 'd', 0)).toMatchObject({ ttMin: 330, ttFrom: 'saved' });
    expect(stopTT(trip, 'a')).toBeNull();
  });
});
