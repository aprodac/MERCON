import { describe, expect, it } from 'vitest';
import { dateFilterDays, daysText } from '../tripDateLabel';

const today = new Date(2026, 11, 22); // Tuesday
const text = (f: Parameters<typeof dateFilterDays>[0]) => daysText(dateFilterDays(f, undefined, today));

describe('dates on the Trips filter', () => {
  it('names the real days of each choice', () => {
    expect(text('Today')).toBe('22 Dec');
    expect(text('Yesterday')).toBe('21 Dec');
    expect(text('3Days')).toBe('21–23 Dec');
    expect(text('ThisWeek')).toBe('20–26 Dec');
    expect(text('ThisMonth')).toBe('1–31 Dec');
    expect(text('All')).toBe('');
  });
  it('shows a hand-picked range, one day or across months', () => {
    expect(daysText(dateFilterDays('Custom', { from: today }, today))).toBe('22 Dec');
    expect(daysText(dateFilterDays('Custom', { from: new Date(2026, 11, 28), to: new Date(2027, 0, 3) }, today))).toBe('28 Dec – 3 Jan');
  });
});
