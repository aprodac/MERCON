import { describe, expect, it } from 'vitest';
import type { LearningVideo } from '@mercon/shared-types';
import { GENERAL_AREA, clock, helpPageFor, parseSteps, stepsToText, videosByArea, videosFor } from '../learning';

const video = (id: string, pages: string[], app: LearningVideo['app'] = 'web'): LearningVideo => ({
  id, title: id, description: '', app, pages, steps: [], video_url: '', thumbnail_url: null, duration_seconds: 0, created_by: '', createdAt: '', watched: false,
});
const ids = (list: LearningVideo[]) => list.map((v) => v.id);

describe('training videos', () => {
  it('knows the page on its sub-pages too', () => {
    expect(helpPageFor('/trips/new')?.id).toBe('trips');
    expect(helpPageFor('/trips/monthly')?.id).toBe('monthly-trips');
    expect(helpPageFor('/settings/zatca')?.id).toBe('zatca');
    expect(helpPageFor('/learning')).toBeUndefined();
  });

  it('gives a page its own dashboard videos, then those of the same part of the software, never phone app ones', () => {
    const all = [video('app', ['trips'], 'operator'), video('web', ['trips']), video('quote', ['quotations']), video('app-quote', ['quotations'], 'operator'), video('invoice', ['invoices']), video('credit', ['credit-notes']), video('ledger', ['general-ledger'])];
    const trips = videosFor(helpPageFor('/trips'), all);
    expect([ids(trips.own), ids(trips.related)]).toEqual([['web'], ['quote']]);
    expect(ids(videosFor(helpPageFor('/finance/invoices'), all).related)).toEqual(['credit']);
  });

  it('lists general videos first and never loses one, also when its page is gone', () => {
    const groups = videosByArea([video('trip', ['trips']), video('intro', []), video('old', ['removed-page'])]);
    expect(groups.map((g) => [g.area, ids(g.videos)])).toEqual([[GENERAL_AREA, ['intro', 'old']], ['Operations', ['trip']]]);
  });

  it('reads the steps as typed', () => {
    expect(parseSteps('1:05 Pick the truck\n\n0:10 - Choose the customer')).toEqual([{ at: 10, title: 'Choose the customer' }, { at: 65, title: 'Pick the truck' }]);
    expect(parseSteps('Pick the truck')).toBeNull();
    expect(parseSteps('')).toEqual([]);
    expect(stepsToText(parseSteps('0:10 A\n12:00 B')!)).toBe('0:10 A\n12:00 B');
    expect(clock(83)).toBe('1:23');
  });
});
