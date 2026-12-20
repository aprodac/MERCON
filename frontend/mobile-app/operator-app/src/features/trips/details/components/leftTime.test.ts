/**
 * Left from the wheel never changes the day by itself (voice note 19 Dec).
 * Run: npx tsx src/features/trips/details/components/leftTime.test.ts
 */
import { leftNextDay, leftOnClock } from './leftTime';

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) { failed++; console.error(`✗ ${name}`, detail ?? ''); } else console.log(`✓ ${name}`);
}
const TZ = 'Asia/Riyadh';
const arrive = '2026-12-20T13:30:00.000Z'; // 16:30 Riyadh, 20 Dec

const l1 = leftOnClock(arrive, '16:31', TZ, null);
check('Left after Arrived: same day', l1 === '2026-12-20T13:31:00.000Z', l1);
const l2 = leftOnClock(arrive, '16:29', TZ, l1);
check('Left turned below Arrived stays on 20 Dec (no jump to 21 Dec)', l2 === '2026-12-20T13:29:00.000Z', l2);
const l3 = leftOnClock(arrive, '16:32', TZ, l2);
check('…and turning back up stays on 20 Dec', l3 === '2026-12-20T13:32:00.000Z', l3);
check('the office can move it to the next day', leftNextDay(arrive, l2) === '2026-12-21T13:29:00.000Z');
check('no next-day offer when Left is after Arrived', leftNextDay(arrive, l3) === null);
const moved = '2026-12-21T13:29:00.000Z';
const l4 = leftOnClock(arrive, '01:10', TZ, moved);
check('a day set with ‹ › / the button is kept while the wheel turns', l4 === '2026-12-20T22:10:00.000Z', l4);

if (failed) { console.error(`${failed} failed`); process.exit(1); }
