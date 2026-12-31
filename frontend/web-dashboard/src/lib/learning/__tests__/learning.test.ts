import { describe, expect, it } from 'vitest';
import type { LearningVideo } from '@mercon/shared-types';
import { GENERAL_AREA, clipFor, clock, helpPageFor, inLanguage, pageOfStep, parseSteps, stepsToText, unknownParts, videosByArea, videosFor } from '../learning';

const video = (id: string, pages: string[], app: LearningVideo['app'] = 'web'): LearningVideo => ({
  id, title: id, description: '', app, pages, steps: [], video_url: '', thumbnail_url: null, duration_seconds: 0, language: 'en', translation_of: null, created_by: '', createdAt: '', watched: false,
});
const ids = (list: LearningVideo[]) => list.map((v) => v.id);

describe('training videos', () => {
  it('knows the page on its sub-pages too', () => {
    expect(helpPageFor('/trips/new')?.id).toBe('trips');
    expect(helpPageFor('/trips/monthly')?.id).toBe('monthly-trips');
    expect(helpPageFor('/settings/zatca')?.id).toBe('zatca');
    expect(helpPageFor('/learning')).toBeUndefined();
  });

  it('gives a page its own dashboard videos only, those of the same part of the software when it has none, never phone app ones', () => {
    const all = [video('app', ['trips'], 'operator'), video('web', ['trips']), video('quote', ['quotations']), video('app-quote', ['quotations'], 'operator'), video('invoice', ['invoices']), video('credit', ['credit-notes']), video('ledger', ['general-ledger'])];
    const trips = videosFor(helpPageFor('/trips'), all);
    expect([ids(trips.own), ids(trips.related)]).toEqual([['web'], []]);
    expect(ids(videosFor(helpPageFor('/customers'), all).related)).toEqual(['web', 'quote']);
  });

  it('lists general videos first and never loses one, also when its page is gone', () => {
    const groups = videosByArea([video('trip', ['trips']), video('intro', []), video('old', ['removed-page'])]);
    expect(groups.map((g) => [g.area, ids(g.videos)])).toEqual([[GENERAL_AREA, ['intro', 'old']], ['Operations', ['trip']]]);
  });

  it('shows each video once, in the chosen language when it exists', () => {
    const ml: LearningVideo = { ...video('inv-ml', []), language: 'ml', translation_of: 'inv', watched: true };
    const all = [video('inv', ['invoices']), ml, video('trip', ['trips'])];
    const shown = inLanguage(all, 'ml');
    expect(ids(shown)).toEqual(['inv-ml', 'trip']);
    expect(shown[0]).toMatchObject({ pages: ['invoices'], watched: true });
    expect(ids(shown[0].versions)).toEqual(['inv', 'inv-ml']);
    expect(ids(inLanguage(all, 'hi'))).toEqual(['inv', 'trip']);
    // The original is gone: the other language stays reachable.
    expect(ids(inLanguage([ml], 'en'))).toEqual(['inv-ml']);
  });

  it('reads the steps as typed', () => {
    expect(parseSteps('1:05 Pick the truck\n\n0:10 - Choose the customer')).toEqual([{ at: 10, title: 'Choose the customer' }, { at: 65, title: 'Pick the truck' }]);
    expect(parseSteps('Pick the truck')).toBeNull();
    expect(parseSteps('')).toEqual([]);
    expect(stepsToText(parseSteps('0:10 A\n12:00 B')!)).toBe('0:10 A\n12:00 B');
    expect(clock(83)).toBe('1:23');
  });

  it('links a step to a button on the page, both ways', () => {
    const text = '0:20 Trips waiting [Ready to bill]\n0:33 One customer [New invoice]\n0:47 Terms';
    const steps = parseSteps(text)!;
    expect(steps[1]).toEqual({ at: 33, title: 'One customer', part: 'New invoice' });
    expect(stepsToText(steps)).toBe(text);
    const v = { ...video('bill', ['receivables', 'invoices']), steps, duration_seconds: 60 };
    expect(pageOfStep(v, steps[1])?.id).toBe('invoices');
    expect(pageOfStep(v, steps[2])).toBeUndefined();
    const { from, to } = clipFor('invoices', 'New invoice', [{ ...v, app: 'operator' }, v])!;
    expect([from, to]).toEqual([33, 47]);
    expect(clipFor('receivables', 'Overdue', [v])).toBeUndefined();
    expect(unknownParts(steps, ['invoices'])).toEqual([]);
    // The video that shows more of the page's buttons comes first; other pages' videos stay away.
    const other = video('other', ['invoices']);
    expect(videosFor(helpPageFor('/finance/invoices'), [other, v, video('bal', ['balance-sheet']), video('rec', ['receivables'])])).toEqual({ own: [v, other], related: [] });
    expect(unknownParts(steps, ['trips'])).toEqual(['Ready to bill', 'New invoice']);
  });
});
