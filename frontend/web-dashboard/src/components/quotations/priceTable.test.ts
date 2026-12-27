import { describe, expect, it } from 'vitest';
import {
  blankRoute, buildPriceRows, dropSaved, editId, emptyDraft, findSameRates, mergePasted, newId, parseAmount, pastedAmounts, pastedRoutes,
  planSave, replaceInstead, changeAllPrices, routesOf, tripsId, tripsOf, typeId, type Draft,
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

  it('a TT that cannot be read stops the save; the way back only counts on a round trip', () => {
    const r = { ...blankRoute(), places: [{ id: 'a', name: 'Riyadh' }, { id: 'b', name: 'Tabuk' }], prices: { '5 TON': { rate: '900' } } };
    const errs = (patch: object) => Object.values(plan([], { cells: {}, routes: [{ ...r, ...patch }] }).errors);
    expect(errs({ tt: '14:30' })).toEqual([]);
    expect(errs({ tt: 'x' })).toHaveLength(1);
    expect(errs({ backTt: 'x' })).toEqual([]);
    expect(errs({ backTt: 'x', lineType: 'ROUND_TRIP' })).toHaveLength(1);
    // A TT alone is a route someone started.
    expect(plan([], { cells: {}, routes: [{ ...blankRoute(), tt: '5' }] }).errors).not.toEqual({});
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

describe('trip type of a route', () => {
  const back = ['Dammam', 'Riyadh'].map((n, i) => ({ sequence: i + 3, leg_index: 1, locationId: `loc-${n.toLowerCase()}`, source_label: n, stop_type: i ? 'Dropoff' : 'Pickup' }));
  const going = q('x', ['Riyadh', 'Dammam'], '5 TON', 900).stops;

  it('changes every price on the route, and a truck typed at the same time', () => {
    const all = [q('a', ['Riyadh', 'Dammam'], '5 TON', 900), q('b', ['Riyadh', 'Dammam'], '10 TON', 1200)];
    const key = buildPriceRows(all).rows[0].key;
    const { items, errors } = plan(all, { routes: [], cells: { [typeId(key)]: 'ROUND_TRIP', [editId('rate', 'a')]: '1700', [newId('rate', key, '20 TON')]: '3000' } });
    expect(errors).toEqual({});
    expect(items.map((i) => [i.kind, i.payload.line_type, i.payload.rate])).toEqual([['update', 'ROUND_TRIP', 1700], ['update', 'ROUND_TRIP', undefined], ['create', 'ROUND_TRIP', 3000]]);
    // One failed: the type stays typed for the retry.
    expect(dropSaved({ routes: [], cells: { [typeId(key)]: 'ROUND_TRIP' } }, [items[0]], [items[1]]).cells).toHaveProperty([typeId(key)]);
  });

  it('round trip to single trip drops the way back', () => {
    const all = [q('a', [], '5 TON', 900, { line_type: 'ROUND_TRIP', stops: [...going, ...back] })];
    const { items } = plan(all, { routes: [], cells: { [typeId(buildPriceRows(all).rows[0].key)]: 'SINGLE_TRIP' } });
    expect(items[0].payload.stops?.map((s) => [s.locationId, s.leg_index])).toEqual([['loc-riyadh', 0], ['loc-dammam', 0]]);
  });

  it('is refused when that truck already has a price for the other type', () => {
    const all = [q('a', ['Riyadh', 'Dammam'], '5 TON', 900), q('b', ['Riyadh', 'Dammam'], '5 TON', 1700, { line_type: 'ROUND_TRIP' })];
    const row = buildPriceRows(all).rows.find((r) => r.lineType === 'Single Trip')!;
    const { items, errors } = plan(all, { routes: [], cells: { [typeId(row.key)]: 'ROUND_TRIP' } });
    expect(items).toEqual([]);
    expect(errors[typeId(row.key)]).toContain('already has Round Trip prices');
  });
});

describe('whole-customer changes', () => {
  it('raises every bookable price and rounds it', () => {
    const all = [q('a', ['Riyadh', 'Dammam'], '5 TON', 905), q('b', ['Riyadh', 'Dammam'], '10 TON', 1200), q('old', ['Riyadh', 'Jeddah'], '5 TON', 500, { valid_to: '2020-01-01' })];
    const r = changeAllPrices(emptyDraft(), buildPriceRows(all).rows, 5, 10);
    expect(r.draft.cells).toEqual({ [editId('rate', 'a')]: '950', [editId('rate', 'b')]: '1260' });
    expect(changeAllPrices(emptyDraft(), buildPriceRows(all).rows, 0.1, 100).draft.cells).toEqual({ [editId('rate', 'a')]: '900' });
  });

  it('copies another customer: missing routes and trucks only, new places with their pin', () => {
    const pin = { id: 'z', name: 'Abha', lat: 18.2, lng: 42.5 };
    const other = [q('o1', ['Riyadh', 'Dammam'], '5 TON', 100), q('o2', ['Riyadh', 'Dammam'], '10 TON', 200),
      q('o3', [], '5 TON', 300, { line_type: 'ROUND_TRIP', stops: [{ sequence: 1, locationId: 'q', source_label: 'Riyadh', stop_type: 'Pickup' }, { sequence: 2, locationId: 'z', location: pin, stop_type: 'Dropoff' }] })];
    const mine = [q('a', ['Riyadh', 'Dammam'], '5 TON', 900)];
    const { rows } = buildPriceRows(mine);
    const m = mergePasted(emptyDraft(), routesOf(other).routes, rows, places, true);
    expect(m.draft.cells).toEqual({ [newId('rate', rows[0].key, '10 TON')]: '200' });
    expect(m.draft.routes).toHaveLength(1);
    expect(m.draft.routes[0]).toMatchObject({ lineType: 'ROUND_TRIP', places: [{ id: 'loc-riyadh' }, { id: '', name: 'Abha', copy: { lat: 18.2, lng: 42.5 } }] });
    expect(plan(mine, m.draft).errors).toEqual({});
  });
});

describe('trips a month of a monthly route', () => {
  const m = (id: string, vc: string, over: object = {}) => ({ ...q(id, ['Riyadh', 'Dammam'], vc, 19900), pricing_basis: 'PER_MONTH', operation_type: 'MONTHLY', ...over }) as any;

  it('a new monthly route saves it for every truck; blank stays the default', () => {
    const r = { ...blankRoute(), monthly: true, places: [places[0], places[1]], prices: { '5 TON': { rate: '19900' }, '10 TON': { rate: '23900' } } };
    const trips = (over: object) => plan([], { cells: {}, routes: [{ ...r, ...over }] }).items.map((i) => i.payload.trips_per_truck_month);
    expect(trips({ trips: '15' })).toEqual([15, 15]);
    expect(trips({})).toEqual([undefined, undefined]);
    expect(trips({ trips: '15', monthly: false })).toEqual([undefined, undefined]);
    expect(plan([], { cells: {}, routes: [{ ...r, trips: '1.5' }] })).toMatchObject({ items: [], errors: { [tripsId(r.id)]: expect.any(String) } });
  });

  it('a route it already has: every price on it changes, and a truck added later runs the same', () => {
    const all = [m('a', '5 TON'), m('b', '10 TON', { trips_per_truck_month: 15 })];
    const { rows } = buildPriceRows(all);
    expect(tripsOf(all)).toBe('mixed');
    const { items } = plan(all, { cells: { [tripsId(rows[0].key)]: '15' }, routes: [] });
    expect(items.map((i) => [i.quotationId, i.payload])).toEqual([['a', { trips_per_truck_month: 15 }]]);
    const set = [m('a', '5 TON', { trips_per_truck_month: 15 })];
    const key = buildPriceRows(set).rows[0].key;
    expect(plan(set, { cells: { [newId('rate', key, '10 TON')]: '23900' }, routes: [] }).items[0].payload).toMatchObject({ rate: 23900, trips_per_truck_month: 15 });
  });
});
