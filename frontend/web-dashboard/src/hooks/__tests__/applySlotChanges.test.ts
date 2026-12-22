import { describe, expect, it } from 'vitest';
import { applySlotChanges, type TripSlot } from '../useTripSlotsState';

const slot = (over: Partial<TripSlot>) => ({ id: '1', origin: 'Khamis Mushait', destination: 'Najran', dropoffTime: '08:00', billingAmount: '', ...over }) as TripSlot;

describe('applySlotChanges', () => {
  it('adds the price a lookup found and keeps the arrival filled in meanwhile', () => {
    const before = [slot({})];
    const [r] = applySlotChanges([slot({ dropoffTime: '13:00' })], before, [slot({ billingAmount: '1500' })]);
    expect([r.dropoffTime, r.billingAmount]).toEqual(['13:00', '1500']);
  });
  it('clears a field the lookup cleared', () => {
    const before = [slot({ rateCardId: 'q1' })];
    expect(applySlotChanges(before, before, [slot({ rateCardId: undefined })])[0].rateCardId).toBeUndefined();
  });
  it('leaves the slots alone when the lookup changed nothing, or the slot is gone', () => {
    const now = [slot({ dropoffTime: '13:00' })];
    expect(applySlotChanges(now, [slot({})], [slot({})])).toBe(now);
    expect(applySlotChanges([], [slot({})], [slot({ billingAmount: '9' })])).toEqual([]);
  });
});
