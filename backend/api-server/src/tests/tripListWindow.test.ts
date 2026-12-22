import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tripWindow } from '../services/tripListWindow';

const TZ = 'Asia/Riyadh';
const now = new Date('2026-12-21T22:30:00Z'); // 22 Dec 01:30 in Riyadh (Tuesday)
const days = (q: object) => {
  const w = tripWindow(q, TZ, now);
  return [w.start?.toISOString(), w.end?.toISOString()];
};

describe('Trips list dates are the company days, not the server days', () => {
  it('ready-made filters', () => {
    assert.deepEqual(days({ date_filter: 'Today' }), ['2026-12-21T21:00:00.000Z', '2026-12-22T20:59:59.999Z']);
    assert.deepEqual(days({ date_filter: 'Yesterday' }), ['2026-12-20T21:00:00.000Z', '2026-12-21T20:59:59.999Z']);
    assert.deepEqual(days({ date_filter: '3Days' }), ['2026-12-20T21:00:00.000Z', '2026-12-23T20:59:59.999Z']);
    assert.deepEqual(days({ date_filter: 'ThisWeek' }), ['2026-12-19T21:00:00.000Z', '2026-12-26T20:59:59.999Z']);
    assert.deepEqual(days({ date_filter: 'ThisMonth' }), ['2026-11-30T21:00:00.000Z', '2026-12-31T20:59:59.999Z']);
  });
  it('plain days cover the whole day; exact times are kept; junk is ignored', () => {
    assert.deepEqual(days({ start_date: '2026-12-21', end_date: '2026-12-21' }), ['2026-12-20T21:00:00.000Z', '2026-12-21T20:59:59.999Z']);
    assert.deepEqual(days({ start_date: '2026-12-21T10:00:00Z' }), ['2026-12-21T10:00:00.000Z', undefined]);
    assert.deepEqual(days({ start_date: 'nope' }), [undefined, undefined]);
    assert.deepEqual(days({}), [undefined, undefined]);
  });
});
