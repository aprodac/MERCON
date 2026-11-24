/** Run: npx tsx src/features/dashboard/home/startingSoon.test.ts */
import type { LiveUnit } from '../../../lib/operator';
import { inText, startingSoon } from './startingSoon';

let failed = 0;
const eq = (name: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) { failed++; console.error(`✗ ${name}`, a, '≠', b); } else console.log(`✓ ${name}`);
};

const now = Date.parse('2026-11-22T08:00:00Z');
const unit = (id: string, phase: 'upcoming' | 'active' | 'delayed', start: string | null): LiveUnit => ({
  key: id, vehicle: null, driver: null, vehicle_gps: null, driver_gps: null, position: null,
  trip: { id, ref_id: id, status: 'Scheduled', phase, customer_name: null, planned_start: start, planned_end: null, stops: [], next_stop_index: null },
} as unknown as LiveUnit);

const got = startingSoon([
  unit('late', 'delayed', '2026-11-22T07:30:00Z'),       // late to start → Needs you, not here
  unit('past', 'upcoming', '2026-11-22T07:59:00Z'),      // already past its time
  unit('b', 'upcoming', '2026-11-22T09:40:00Z'),         // in 1 h 40
  unit('a', 'upcoming', '2026-11-22T08:25:00Z'),         // in 25 min
  unit('far', 'upcoming', '2026-11-22T10:01:00Z'),       // beyond 2 h
  unit('run', 'active', '2026-11-22T08:30:00Z'),         // already running
  unit('none', 'upcoming', null),
], now);
eq('only upcoming, in the next 2 h, soonest first', got.map((x) => x.tripId), ['a', 'b']);
eq('minutes until loading', got.map((x) => x.inMin), [25, 100]);
eq('now', inText(0), 'now');
eq('minutes', inText(25), 'in 25 min');
eq('hours and minutes', inText(100), 'in 1 h 40');
eq('whole hours', inText(120), 'in 2 h');
if (failed) { console.error(`${failed} failed`); throw new Error('startingSoon tests failed'); }
