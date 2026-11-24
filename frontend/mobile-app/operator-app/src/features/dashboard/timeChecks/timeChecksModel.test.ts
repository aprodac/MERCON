/**
 * Check timestamp list helpers. Run: npx tsx src/features/dashboard/timeChecks/timeChecksModel.test.ts
 */
import { FRESH_MS, groupsOf, isFresh, nextTripAfter, waitOf } from './timeChecksModel';
import type { TimeToCheck } from '../../../lib/operator';

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) { failed++; console.error(`✗ ${name}`, detail ?? ''); } else console.log(`✓ ${name}`);
}

const now = Date.parse('2026-11-21T00:00:00Z');
const H = 3_600_000;
const row = (trip: string, hoursAgo: number, kind: 'screenshot' | 'photo' = 'screenshot', thumb: string | null = null): TimeToCheck => ({
  id: `${trip}-${hoursAgo}`, entity_id: trip, kind, thumb, created_at: new Date(now - hoursAgo * H).toISOString(),
  trip: { ref_id: trip.toUpperCase(), customer: 'JDL', driver: null, plate: null, from: null, to: null, round: false, planned_start: null },
} as unknown as TimeToCheck);

const rows = [row('a', 2), row('a', 5, 'screenshot', '/u/1.jpg'), row('old', 24 * 30), row('b', 30, 'photo'), row('b', 10, 'photo')];
const groups = groupsOf(rows);

check('one group per trip', groups.length === 3, groups.map((g) => g.tripId));
check('longest waiting first (the month-old trip)', groups[0].tripId === 'old');
check('counts every send of a trip', groups.find((g) => g.tripId === 'a')?.count === 2);
check('oldest / newest of a trip', (() => { const b = groups.find((g) => g.tripId === 'b')!; return now - b.oldest === 30 * H && now - b.newest === 10 * H; })());
check('photos-only trip is not "screenshots"', groups.find((g) => g.tripId === 'b')?.screenshots === false);
check('thumbs kept', groups.find((g) => g.tripId === 'a')?.thumbs[0] === '/u/1.jpg');

check('sent 2 h ago is fresh', isFresh(groups.find((g) => g.tripId === 'a')!, now));
check('sent a month ago is older', !isFresh(groups.find((g) => g.tripId === 'old')!, now));
check('exactly 3 days is still fresh', isFresh({ newest: now - FRESH_MS }, now));
check('a trip with no date stays in view', isFresh({ newest: -Infinity }, now));

check('next trip skips the old one while fresh ones are left', nextTripAfter(groups, 'a', now)?.tripId === 'b');
check('next trip is never the one just done', nextTripAfter(groups, 'b', now)?.tripId === 'a');
check('only old ones left: offers an old one', nextTripAfter(groupsOf([row('old', 24 * 30), row('a', 1)]), 'a', now)?.tripId === 'old');
check('nothing left: none', nextTripAfter(groupsOf([row('a', 1)]), 'a', now) === null);

check('waits under 3 h are blue', waitOf(now - 2 * H, now).tone === 'blue' && waitOf(now - 2 * H, now).text === '2h');
check('waits over 12 h are red', waitOf(now - 13 * H, now).tone === 'red');
check('long waits in days', waitOf(now - 72 * H, now).text === '3d');

if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
