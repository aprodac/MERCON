import { describe, expect, it } from 'vitest';
import {
  blankRoute, buildPriceRows, dropSaved, editId, emptyDraft, findSameRates, mergePasted, newId, parseAmount, pastedAmounts, pastedRoutes,
  planSave, replaceInstead, type Draft,
} from './priceTable';

const q = (id: string, places: string[], vc: string, rate: number, more: object = {}) => ({
  id, vehicle_class: vc, rate, currency: 'SAR', createdAt: '2026-12-01T00:00:00Z', is_active: true, line_type: 'SINGLE_TRIP', pricing_basis: 'PER_TRIP', operation_type: 'EXTRA',
  stops: places.map((n, i) => ({ sequence: i + 1, leg_index: 0, locationId: `loc-${n.toLowerCase()}`, source_label: n, stop_type: i ? 'Dropoff' : 'Pickup' })), ...more,
}) as any;
const places = ['Riyadh', 'Dammam', 'Jeddah', 'Tabuk'].map((name) => ({ id: `loc-${name.toLowerCase()}`, name, code: name.slice(0, 3).toUpperCase() }));
const known = ['3-4 TON', '5 TON', '8 TON', '10 TON', '20 TON', '40 FEET'];
const plan = (all: any[], draft: Draft) => planSave({ rows: buildPriceRows(all).rows, draft, all, customerId: 'c1', currency: 'SAR' });

describe('amounts', () => {
  it('reads what people type and paste', () => {
    expect(['1,200', 'SAR 1200', ' 1200.50 ', '١٢٠٠', '', '—'].map(parseAmount)).toEqual([1200, 1200, 1200.5, 1200, null, null]);
    expect(parseAmount('12x')).toBeNaN();
    expect(parseAmount('-5')).toBeNaN();
  });
});

describe('typing into the table', () => {
  const all = [q('a', ['Riyadh', 'Dammam'], '5 TON', 900, { driver_payout: 200, valid_to: '2099-01-01T00:00:00Z' })];
  const key = buildPriceRows(all).rows[0].key;

  it('a changed price updates that quotation and nothing else', () => {
    const { items, errors } = plan(all, { ...emptyDraft(), cells: { [editId('rate', 'a')]: '950' } });
    expect(errors).toEqual({});
    expect(items).toMatchObject([{ kind: 'update', quotationId: 'a', payload: { rate: 950 } }]);
    expect(Object.keys(items[0].payload)).toEqual(['rate']);
  });

  it('typing the same price back saves nothing; emptying a price is not a delete', () => {
    expect(plan(all, { ...emptyDraft(), cells: { [editId('rate', 'a')]: '900' } }).items).toEqual([]);
    const empty = plan(all, { ...emptyDraft(), cells: { [editId('rate', 'a')]: '' } });
    expect(empty.items).toEqual([]);
    expect(Object.keys(empty.errors)).toEqual([editId('rate', 'a')]);
  });

  it('driver pay can be cleared', () => {
    expect(plan(all, { ...emptyDraft(), cells: { [editId('pay', 'a')]: '' } }).items[0].payload).toEqual({ driver_payout: '' });
  });

  it('an empty box adds the truck on the same route and terms', () => {
    const { items } = plan(all, { ...emptyDraft(), cells: { [newId('rate', key, '10 TON')]: '1,200' } });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'create', payload: { customerId: 'c1', vehicle_class: '10 TON', rate: 1200, line_type: 'SINGLE_TRIP', pricing_basis: 'PER_TRIP', valid_to: '2099-01-01T00:00:00Z' } });
    expect(items[0].payload.stops?.map((s) => s.locationId)).toEqual(['loc-riyadh', 'loc-dammam']);
    expect(items[0].clash).toBeUndefined();
  });
});

describe('the same truck on the same route twice', () => {
  // SHIPA, owner photo 22 Dec: Riyadh → Riyadh 5 TON at 350 and 375.
  const all = [q('old', ['Riyadh', 'Riyadh'], '5 TON', 350)];
  const route = { ...blankRoute(), places: [{ id: 'loc-riyadh', name: 'Riyadh' }, { id: 'loc-riyadh', name: 'Riyadh' }], prices: { '5 TON': { rate: '375' } } };

  it('is caught, and replacing changes the old price instead of adding one', () => {
    const { items } = plan(all, { cells: {}, routes: [route] });
    expect(items[0].clash?.map((c) => c.id)).toEqual(['old']);
    expect(replaceInstead(items[0])).toMatchObject({ kind: 'update', quotationId: 'old', payload: { rate: 375 } });
  });

  it('expired, switched-off, monthly and other-truck prices are not in the way', () => {
    const want = { going: route.places, lineType: 'SINGLE_TRIP', monthly: false, vehicleClass: '5 TON' };
    expect(findSameRates(all, want)).toHaveLength(1);
    for (const more of [{ valid_to: '2020-01-01' }, { is_active: false }, { pricing_basis: 'PER_MONTH' }, { vehicle_class: '10 TON' }, { line_type: 'ROUND_TRIP' }]) {
      expect(findSameRates([{ ...all[0], ...more }], want)).toEqual([]);
    }
  });

  it('the same new route typed twice is an error', () => {
    const { items, errors } = plan([], { cells: {}, routes: [route, { ...route, id: 'again' }] });
    expect(items).toHaveLength(1);
    expect(Object.keys(errors)).toEqual(['rate@again@5 TON']);
  });
});

describe('new rows', () => {
  it('an untouched row is ignored; a half-filled one says what is missing', () => {
    expect(plan([], { cells: {}, routes: [blankRoute()] })).toEqual({ items: [], errors: {} });
    const half = { ...blankRoute(), prices: { '5 TON': { rate: '100' } } };
    expect(plan([], { cells: {}, routes: [half] }).errors).toEqual({ [`places@${half.id}`]: 'Pick every place on the route' });
  });

  it('after a partial save only the unsaved prices stay', () => {
    const r = { ...blankRoute(), places: [places[0], places[1]], prices: { '5 TON': { rate: '900' }, '10 TON': { rate: '1200' } } };
    const draft = { cells: {}, routes: [r] };
    const { items } = plan([], draft);
    const left = dropSaved(draft, [items[0]]);
    expect(left.routes[0].prices).toEqual({ '10 TON': { rate: '1200' } });
    expect(dropSaved(draft, items).routes).toEqual([]);
  });
});

describe('paste from Excel', () => {
  const sheet = 'Sl No\tRoute\t5T\t10 ton\t40ft\n1\tRiyadh → Dammam\t900\t1,200\t\n2\tRiyadh - Al Kharj\t300\t\t500\n\t\t\t\t';

  it('reads one route column or From / To columns', () => {
    expect(pastedRoutes(sheet, known)).toEqual({
      classes: ['5 TON', '10 TON', '40 FEET'], skipped: 0,
      routes: [{ places: ['Riyadh', 'Dammam'], prices: { '5 TON': '900', '10 TON': '1,200' } }, { places: ['Riyadh', 'Al Kharj'], prices: { '5 TON': '300', '40 FEET': '500' } }],
    });
    expect(pastedRoutes('From\tTo\t5 TON\nRiyadh\tJeddah\t1800', known)).toMatchObject({ routes: [{ places: ['Riyadh', 'Jeddah'] }] });
    expect(pastedRoutes('Riyadh\tJeddah\t1800', known)).toHaveProperty('error');
  });

  it('fills routes the customer has, adds the rest, and flags unknown places', () => {
    const all = [q('a', ['Riyadh', 'Dammam'], '5 TON', 850)];
    const { rows } = buildPriceRows(all);
    const read = pastedRoutes(sheet, known) as any;
    const m = mergePasted(emptyDraft(), read.routes, rows, places);
    expect(m).toMatchObject({ added: 1, changed: 2 });
    expect(m.draft.cells).toEqual({ [editId('rate', 'a')]: '900', [newId('rate', rows[0].key, '10 TON')]: '1,200' });
    expect(m.draft.routes[0].places).toEqual([{ id: 'loc-riyadh', name: 'Riyadh' }, { id: '', name: '', text: 'Al Kharj' }]);
    expect(Object.values(plan(all, m.draft).errors)).toEqual(['Pick the saved place for the ones in red']);
  });

  it('a block of only prices is told apart from a rate sheet', () => {
    expect(pastedAmounts('900\t1200\n800\t')).toEqual([['900', '1200'], ['800', '']]);
    expect(pastedAmounts(sheet)).toBeNull();
  });
});
