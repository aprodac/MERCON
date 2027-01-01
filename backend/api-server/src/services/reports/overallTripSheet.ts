/**
 * The overall trip sheet: every company's trips of a day (or longer) on one sheet, in the layout the
 * office fills by hand (owner, 24 Dec: "need overall trip sheet, like this, all companies included").
 * For Mercon's own use: it shows the trip charges and what is left, so it never goes to a customer.
 *
 * A monthly trip sits on its set's day, so a truck of the 24th's set that loads at 02:00 on the 25th
 * is on the 24th's sheet with the rest (voice note 24 Dec; same rule as Monthly sets, `setDayOf`).
 */
import ExcelJS from 'exceljs';
import type { Prisma } from '@prisma/client';
import { dayInZone, dutyHours, isRoundTrip, setDayOf, shiftDay, tripDutyCategory } from '@mercon/shared-types';
import { prisma } from '../../db';
import { calculateBackendTripFinancials, rentedTruckCost } from '../../utils/tripFinancials';
import { deploymentTz } from '../tripDays';
import { companyText, isMercon, savedCompanyName } from '../../utils/companyIdentity';

const SELECT = {
  id: true, ref_id: true, set_day: true, planned_start: true, actual_start: true, createdAt: true, operation_type: true,
  customerId: true, vehicleId: true, customer: { select: { name: true } },
  rate_category: true, vehicle_type: true, carrier_name: true, is_third_party: true,
  billing_amount: true, driver_payout: true, co_driver_payout: true, co_driver_id: true,
  driver: { select: { first_name: true, last_name: true, phone_primary: true } },
  coDriver: { select: { first_name: true, last_name: true } },
  vehicle: { select: { plate_number: true, capacity_kg: true } },
  subcontract: { select: { driverName: true, driverPhone: true, vehiclePlate: true, vehicleType: true, cost: true, provider: { select: { name: true } } } },
  quotation: { select: { operation_type: true, line_type: true, rate: true, driver_payout: true, pricing_basis: true, trips_per_truck_month: true } },
  charges: { select: { charge_type: true, amount: true } },
  stops: {
    where: { deletedAt: null }, orderBy: { stop_sequence: 'asc' },
    select: { stop_type: true, leg_index: true, location_name: true, location_address: true, location: { select: { code: true, name: true, city: true } } },
  },
} satisfies Prisma.TripSelect;
export type OverallTrip = Prisma.TripGetPayload<{ select: typeof SELECT }>;

export interface OverallRow {
  tripRef: string | null;
  serial: number;
  /** YYYY-MM-DD: the day the trip belongs to, not always the day it left. */
  day: string;
  /** The trip's number within its month. */
  job: number;
  driver: string; plate: string; vehicle_type: string; mobile: string;
  carrier: string; third_party: boolean;
  sender: string; receiver: string;
  waiting: number; stops: number; other: number;
  billing: number; total: number; trip_charges: number; balance: number;
  company: string;
}

// ── Names ───────────────────────────────────────────────────────────────────

/** The office's city short forms, as on its own sheet. Anything else: the place's saved code, else its name. */
const CITY_CODES: Array<[string, RegExp]> = [
  ['RUMAH', /\brumah\b/i],
  ['RUH', /\b(riyadh|ruh)\b|الرياض/i],
  ['JED', /\b(jeddah|jed)\b|جد[هة]/i],
  ['MAK', /\b(makkah|mecca|mak)\b|مك[هة]/i],
  ['MED', /\b(madinah|medina|med)\b|المدين[هة]/i],
  ['TAIF', /\b(ta'?if|tif)\b|الطائف/i],
  ['YNB', /\b(yanbu|ynb)\b|ينبع/i],
  ['DMM', /\b(dammam|dmm)\b|الدمام/i],
  ['HOF', /\b(hofuf|hof|al.?ahsa)\b|الهفوف/i],
  ['KHA', /\b(khamis( mush\w+)?|kha)\b|خميس/i],
  ['ABH', /\b(abha|abh)\b|أبها|ابها/i],
  ['MUH', /\b(muha?yil|mahayel|muh|mhy)\b|محايل/i],
  ['QUN', /\b(qunfudh?ah|qun)\b|القنفذ[هة]/i],
  ['NAJ', /\b(najran|naj)\b|نجران/i],
  ['BAH', /\b(ba?ha|bah)\b|الباح[هة]/i],
  ['HAIL', /\bha'?il\b|حائل/i],
  ['QUR', /\b([qg]urayyat|qur)\b|القريات/i],
  ['DWD', /\b(d[au]wadi?mi|dwd)\b|الدوادمي/i],
  ['HBT', /\b(hafar( al.?batin)?|hbt)\b|حفر/i],
  ['BUR', /\b(buraida?h|buraydah|bur)\b|بريد[هة]/i],
  ['UNZ', /\b(unayzah|onaizah|unz)\b|عنيز[هة]/i],
  ['TUU', /\b(tabuk|tuu)\b|تبوك/i],
  ['JUB', /\b(jubail|jub)\b|الجبيل/i],
  ['JIZ', /\b(ji?a?zan|jiz)\b|جازان|جيزان/i],
];

type Stop = OverallTrip['stops'][number];

export function placeCode(s: Pick<Stop, 'location_name' | 'location_address' | 'location'>): string {
  for (const text of [s.location?.city, s.location_name, s.location?.name, s.location_address]) {
    const hit = text && CITY_CODES.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  const code = s.location?.code?.trim();
  if (code && /^[a-z]{2,5}$/i.test(code)) return code.toUpperCase();
  const name = s.location_name || s.location?.name || s.location_address?.split(',')[0] || '';
  // A duty's stop made from the driver's send: "Riyadh load 2" is just Riyadh.
  return name.replace(/\s+(load|offload)\s+\d+$/i, '').trim().toUpperCase();
}

/** "Imile Delivery Saudi Logistics" → "IMILE". Two customers sharing a first word keep their full names. */
export function companyShortNames(names: string[]): Map<string, string> {
  const short = (n: string) => {
    const words = n.trim().toUpperCase().split(/\s+/);
    return words[0].length <= 2 && words[1] ? `${words[0]} ${words[1]}` : words[0];
  };
  const all = [...new Set(names)];
  return new Map(all.map((n) => [n, all.some((o) => o !== n && short(o) === short(n)) ? n.trim().toUpperCase() : short(n)]));
}

const isMonthly = (t: OverallTrip) => /^\s*monthly/i.test(t.operation_type ?? t.quotation?.operation_type ?? '');

/** Where it goes, as the office writes it: "MAK TAIF (MONTHLY)", "RUH LOCAL (MONTHLY) 10 HRS", "RUH (ROUND TRIP) (MONTHLY)". */
export function routeText(t: OverallTrip): { from: string; to: string } {
  const outbound = t.stops.filter((s) => (s.leg_index ?? 0) === 0);
  const from = outbound.length ? placeCode(outbound.find((s) => s.stop_type === 'Pickup') ?? outbound[0]) : '';
  const monthly = isMonthly(t) ? ' (MONTHLY)' : '';
  const hours = dutyHours(tripDutyCategory(t.rate_category, t.quotation?.line_type));
  if (hours) return { from, to: `${from} LOCAL${monthly} ${hours} HRS` };
  const round = isRoundTrip({ rate_category: t.rate_category || t.quotation?.line_type || undefined, stops: t.stops } as Parameters<typeof isRoundTrip>[0]);
  const ahead: string[] = [];
  for (const s of outbound) {
    const code = placeCode(s);
    if (code && code !== from && !ahead.includes(code)) ahead.push(code);
  }
  const to = ahead.join(' ') || (outbound.length > 1 ? from : '');
  return { from, to: `${to}${round ? ' (ROUND TRIP)' : ''}${monthly}`.trim() };
}

function truckSize(t: OverallTrip): string {
  const own = !t.is_third_party && t.vehicle && t.vehicle.capacity_kg >= 1000 ? `${Math.round(t.vehicle.capacity_kg / 1000)} TON` : null;
  const text = (own ?? (t.is_third_party ? t.subcontract?.vehicleType : null) ?? t.vehicle_type ?? '').trim().toUpperCase();
  const m = /^(\d+)\s*TONS?$/.exec(text);
  return m ? `${m[1].padStart(2, '0')} TON` : text;
}

/** Which column an extra charge goes in. Same words as the completed-trips export; anything else gets its own column. */
export function chargeColumn(type: string): 'waiting' | 'stops' | 'other' {
  const s = type.toLowerCase();
  if (/\bstops?\b/.test(s)) return 'stops';
  if (/wait|labou?r|detention/.test(s)) return 'waiting';
  return 'other';
}

// ── Rows ────────────────────────────────────────────────────────────────────

/** The day a trip belongs to: its set for a monthly trip, else its planned day. */
export function sheetDay(t: OverallTrip, tz: string): string {
  const date = dayInZone(t.planned_start ?? t.actual_start ?? t.createdAt, tz);
  if (!isMonthly(t)) return date;
  return setDayOf({ planned_start: t.planned_start?.toISOString() ?? null, set_day: t.set_day?.toISOString().slice(0, 10) ?? null, date }, tz);
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fullName = (d: { first_name: string; last_name: string } | null) => (d ? `${d.first_name} ${d.last_name}`.replace(/\s+/g, ' ').trim().toUpperCase() : '');

/**
 * The sheet's rows from every live trip since the first of the start month: the month's trips are all
 * needed to number them. In a day: company by company, monthly trips before extra ones, by loading time.
 */
export function buildOverallRows(trips: OverallTrip[], opts: { startDate: string; endDate: string; tz: string; legalName?: string | null }): OverallRow[] {
  const { startDate, endDate, tz } = opts;
  const short = companyShortNames(trips.map((t) => t.customer?.name ?? ''));
  const company = (t: OverallTrip) => short.get(t.customer?.name ?? '') ?? '';
  const at = (t: OverallTrip) => (t.planned_start ?? t.actual_start ?? t.createdAt).getTime();
  const sorted = trips
    .map((t) => ({ t, day: sheetDay(t, tz) }))
    .filter((x) => x.day >= `${startDate.slice(0, 7)}-01` && x.day <= endDate)
    .sort((a, b) => a.day.localeCompare(b.day) || company(a.t).localeCompare(company(b.t)) || Number(isMonthly(b.t)) - Number(isMonthly(a.t))
      || at(a.t) - at(b.t) || (a.t.ref_id ?? a.t.id).localeCompare(b.t.ref_id ?? b.t.id, 'en', { numeric: true }));
  // The schema's placeholder legal name counts as unset.
  const own = savedCompanyName(opts.legalName) ?? companyText('MERCON LOGISTICS', null);

  const jobs = new Map<string, number>();
  const rows: OverallRow[] = [];
  for (const { t, day } of sorted) {
    const month = day.slice(0, 7);
    const job = (jobs.get(month) ?? 0) + 1;
    jobs.set(month, job);
    if (day < startDate) continue;

    const fin = calculateBackendTripFinancials(t as Parameters<typeof calculateBackendTripFinancials>[0]);
    const extra = { waiting: 0, stops: 0, other: 0 };
    for (const c of t.charges) extra[chargeColumn(c.charge_type)] += Number(c.amount);
    const billing = r2(fin.perTripBilling);
    const total = r2(billing + extra.waiting + extra.stops + extra.other);
    const cost = r2(fin.totalDriverPayout + rentedTruckCost(t));
    const sub = t.is_third_party ? t.subcontract : null;
    const { from, to } = routeText(t);
    const name = company(t);
    rows.push({
      tripRef: t.ref_id, serial: rows.length + 1, day, job,
      driver: sub ? (sub.driverName ?? '').toUpperCase() : [fullName(t.driver), fullName(t.coDriver)].filter(Boolean).join(' / '),
      plate: (sub ? sub.vehiclePlate : t.vehicle?.plate_number ?? t.subcontract?.vehiclePlate)?.toUpperCase() ?? '',
      vehicle_type: truckSize(t),
      mobile: (sub ? sub.driverPhone : t.driver?.phone_primary) ?? '',
      carrier: t.is_third_party ? `3DP/ ${(sub?.provider?.name ?? t.carrier_name ?? '').toUpperCase()}`.trim() : (t.carrier_name || own).toUpperCase(),
      third_party: t.is_third_party,
      sender: `${name} ${from}`.trim(), receiver: `${name} ${to}`.trim(),
      waiting: r2(extra.waiting), stops: r2(extra.stops), other: r2(extra.other),
      billing, total, trip_charges: cost, balance: r2(total - cost), company: name,
    });
  }
  return rows;
}

export async function loadOverallRows(q: { startDate: string; endDate: string }): Promise<OverallRow[]> {
  const tz = await deploymentTz();
  const first = `${q.startDate.slice(0, 7)}-01`;
  const at = (day: string) => new Date(`${day}T00:00:00Z`);
  // Wide enough for any time zone and for the trucks that load after midnight; sheetDay picks the exact day.
  const window = { gte: at(shiftDay(first, -1)), lt: at(shiftDay(q.endDate, 3)) };
  const [trips, settings] = await Promise.all([
    prisma.trip.findMany({
      where: {
        deletedAt: null, status: { notIn: ['Cancelled', 'Draft'] },
        OR: [
          { planned_start: window }, { set_day: { gte: at(first), lte: at(q.endDate) } },
          { planned_start: null, actual_start: window }, { planned_start: null, actual_start: null, createdAt: window },
        ],
      },
      select: SELECT,
    }),
    prisma.settings.findUnique({ where: { id: 'singleton' }, select: { companyLegalName: true } }),
  ]);
  return buildOverallRows(trips, { ...q, tz, legalName: settings?.companyLegalName });
}

// ── The sheet ───────────────────────────────────────────────────────────────

interface Column { key: keyof OverallRow; label: string; width: number; type: 'string' | 'number' | 'money' | 'date'; center?: boolean; red?: boolean }

/** The office's columns, in its order. "Other charges" only when a trip has one, so the total always adds up. */
export function overallColumns(rows: OverallRow[]): Column[] {
  return [
    { key: 'serial', label: 'S/L', width: 6, type: 'number', center: true },
    { key: 'day', label: 'DATE', width: 13, type: 'date', center: true },
    { key: 'job', label: 'JOB #', width: 8, type: 'number', center: true },
    { key: 'driver', label: 'DRIVER NAME', width: 22, type: 'string' },
    { key: 'plate', label: 'VEHICLE NO:', width: 13, type: 'string', center: true },
    { key: 'vehicle_type', label: 'VEHICLE TYPE', width: 11, type: 'string', center: true },
    { key: 'mobile', label: 'MOBILE NUMBER', width: 14, type: 'string' },
    { key: 'carrier', label: isMercon() ? 'MERCON OR 3RD PARTY' : 'OWN OR 3RD PARTY', width: 16, type: 'string' },
    { key: 'sender', label: 'SENDER/CUSTOMER', width: 14, type: 'string' },
    { key: 'receiver', label: 'RECEIVER', width: 20, type: 'string' },
    { key: 'waiting', label: 'WAITING/ LABOR CHARGES', width: 13, type: 'money' },
    { key: 'stops', label: 'ADDITIONAL STOPS', width: 13, type: 'money' },
    ...(rows.some((r) => r.other) ? [{ key: 'other', label: 'OTHER CHARGES', width: 12, type: 'money' } as Column] : []),
    { key: 'billing', label: 'BILLING AMOUNT', width: 12, type: 'money' },
    { key: 'total', label: 'TOTAL AMOUNT', width: 12, type: 'money' },
    { key: 'trip_charges', label: 'TRIP CHARGES', width: 12, type: 'money', red: true },
    { key: 'balance', label: 'BALANCE AMOUNT', width: 12, type: 'money' },
    { key: 'company', label: 'COMPANY NAME', width: 13, type: 'string', center: true },
  ];
}

export const overallTotals = (rows: OverallRow[]) => {
  const sum = (k: 'waiting' | 'stops' | 'other' | 'billing' | 'total' | 'trip_charges' | 'balance') => r2(rows.reduce((n, r) => n + r[k], 0));
  return { waiting: sum('waiting'), stops: sum('stops'), other: sum('other'), billing: sum('billing'), total: sum('total'), trip_charges: sum('trip_charges'), balance: sum('balance') };
};

/** Mercon orange, as the other Mercon sheets, in place of the office's purple (owner, 24 Dec); everything else is as on their sheet. */
const BRAND = 'FFE8450F';
const WHITE = 'FFFFFFFF';
const RED = 'FFC00000';

export async function overallWorkbook(rows: OverallRow[]): Promise<Buffer> {
  const cols = overallColumns(rows);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Trip sheet', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' },
  });
  ws.columns = cols.map((c) => ({ width: c.width }));
  const thin = { style: 'thin' as const, color: { argb: 'FF000000' } };
  const box = { top: thin, bottom: thin, left: thin, right: thin };
  const fill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: BRAND } };
  const letter = (key: keyof OverallRow) => ws.getColumn(cols.findIndex((c) => c.key === key) + 1).letter;
  const L = { waiting: letter('waiting'), billing: letter('billing'), total: letter('total'), cost: letter('trip_charges') };

  const head = ws.getRow(1);
  head.height = 42;
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label;
    cell.font = { name: 'Cambria', size: 11, bold: true, color: { argb: WHITE } };
    cell.fill = fill;
    cell.border = box;
    cell.alignment = { vertical: 'middle', horizontal: c.center || c.key === 'receiver' ? 'center' : 'left', wrapText: true };
  });

  rows.forEach((r, n) => {
    const line = ws.getRow(n + 2);
    line.height = 42;
    cols.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      const v = r[c.key];
      // Totals stay formulas, so correcting an amount in Excel corrects them too.
      if (c.key === 'total') cell.value = { formula: `SUM(${L.waiting}${n + 2}:${L.billing}${n + 2})`, result: r.total };
      else if (c.key === 'balance') cell.value = { formula: `${L.total}${n + 2}-${L.cost}${n + 2}`, result: r.balance };
      else cell.value = c.type === 'date' ? new Date(`${r.day}T00:00:00Z`) : (v as string | number);
      if (c.type === 'date') cell.numFmt = 'dd/mm/yyyy';
      if (c.type === 'money') cell.numFmt = Number.isInteger(v) ? '0' : '0.00';
      cell.font = { name: 'Cambria', size: 11, bold: true, ...(c.red || (c.key === 'carrier' && r.third_party) ? { color: { argb: RED } } : {}) };
      cell.border = box;
      cell.alignment = { vertical: 'middle', horizontal: c.center ? 'center' : 'left', wrapText: true };
    });
  });

  // A blank line, then the totals, as on the office's sheet.
  const last = rows.length + 1;
  const blank = ws.getRow(last + 1);
  const foot = ws.getRow(last + 2);
  foot.height = 42;
  const totals = overallTotals(rows);
  cols.forEach((c, i) => {
    blank.getCell(i + 1).border = box;
    const cell = foot.getCell(i + 1);
    cell.border = box;
    if (c.type !== 'money') return;
    const sum = totals[c.key as keyof typeof totals];
    cell.value = rows.length ? { formula: `SUM(${ws.getColumn(i + 1).letter}2:${ws.getColumn(i + 1).letter}${last})`, result: sum } : 0;
    cell.numFmt = Number.isInteger(sum) ? '0' : '0.00';
    cell.font = { name: 'Cambria', size: 14, bold: true, color: { argb: WHITE } };
    cell.fill = fill;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
