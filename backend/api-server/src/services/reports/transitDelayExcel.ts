/**
 * The daily delay report as an Excel file: a Trips sheet (one row per leg, like the JDL daily
 * delay report) and one sheet per roll-up — By driver, By vehicle, By route, By customer. Every
 * sheet has its header frozen and filters on, so it can be sorted and filtered in Excel straight
 * away (#9842: "those are things that can be filtered in Excel").
 */
import ExcelJS from 'exceljs';
import type { TransitGroup, TransitGroupBy, TransitReport, TransitRow } from './transitDelayReport';
import { companyText } from '../../utils/companyIdentity';

const BRAND = 'FFE5533F';
const LATE_FILL = 'FFFBE3DF';

const REASON_LABELS: Record<string, string> = {
  Traffic: 'Traffic',
  VehicleBreakdown: 'Vehicle breakdown',
  CustomerNotReady: 'Customer not ready',
  SlowLoadingUnloading: 'Slow loading / unloading',
  Weather: 'Weather',
  Documentation: 'Documentation',
  RouteBlocked: 'Route blocked',
  Other: 'Other',
};

const STATUS_LABELS: Record<TransitRow['status'], string> = {
  late: 'Late',
  on_time: 'On time',
  no_times: 'No times yet',
  no_plan: 'No TT set',
};

const hrs = (min: number | null) => (min == null ? null : Math.round((min / 60) * 100) / 100);

function localParts(isoStr: string | null, tz: string): { date: string; time: string } {
  if (!isoStr) return { date: '', time: '' };
  const d = new Date(isoStr);
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
  };
}

function styleHeader(ws: ExcelJS.Worksheet, columns: number) {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  header.alignment = { vertical: 'middle' };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns } };
}

function tripsSheet(wb: ExcelJS.Workbook, rows: TransitRow[], tz: string) {
  const ws = wb.addWorksheet('Trips');
  ws.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Trip no.', key: 'trip', width: 12 },
    { header: 'Shipment no.', key: 'shipment', width: 16 },
    { header: 'Trip type', key: 'leg', width: 11 },
    { header: 'Route', key: 'route', width: 34 },
    { header: 'Customer', key: 'customer', width: 20 },
    { header: 'Driver', key: 'driver', width: 20 },
    { header: 'Truck', key: 'truck', width: 13 },
    { header: 'Truck type', key: 'type', width: 12 },
    { header: 'Vendor', key: 'vendor', width: 26 },
    { header: 'Actual departure', key: 'departed', width: 17 },
    { header: 'Arrived', key: 'arrived', width: 17 },
    { header: 'Plan TT (h)', key: 'plan', width: 11 },
    { header: 'Actual TT (h)', key: 'actual', width: 12 },
    { header: 'Delay (h)', key: 'delay_h', width: 10 },
    { header: 'Delay (min)', key: 'delay_m', width: 11 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Reason', key: 'reason', width: 22 },
    { header: 'Note', key: 'note', width: 30 },
  ];
  for (const r of rows) {
    const dep = localParts(r.departed_at, tz);
    const arr = localParts(r.arrived_at, tz);
    const delayed = r.status === 'late';
    const row = ws.addRow({
      date: localParts(r.date, tz).date,
      trip: r.trip_ref ?? '',
      shipment: r.shipment_no ?? '',
      leg: r.leg === 'round' ? 'Round trip' : r.leg === 'return' ? 'Return' : 'One way',
      route: r.route,
      customer: r.customer,
      driver: r.driver,
      truck: r.vehicle,
      type: r.vehicle_type,
      vendor: r.vendor,
      departed: dep.date ? `${dep.date} ${dep.time}` : '',
      arrived: arr.date ? `${arr.date} ${arr.time}` : '',
      plan: hrs(r.plan_min),
      actual: hrs(r.actual_min),
      delay_h: delayed ? hrs(r.delay_min) : r.delay_min != null ? 0 : null,
      delay_m: delayed ? r.delay_min : r.delay_min != null ? 0 : null,
      status: STATUS_LABELS[r.status],
      reason: r.reason ? REASON_LABELS[r.reason] ?? r.reason : '',
      note: r.reason_note ?? '',
    });
    if (delayed) row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LATE_FILL } }; });
  }
  for (const k of ['plan', 'actual', 'delay_h']) ws.getColumn(k).numFmt = '0.00';
  styleHeader(ws, ws.columns.length);
}

const GROUP_TITLES: Record<TransitGroupBy, [string, string]> = {
  driver: ['By driver', 'Driver'],
  vehicle: ['By vehicle', 'Truck'],
  route: ['By route', 'Route'],
  customer: ['By customer', 'Customer'],
};

function groupSheet(wb: ExcelJS.Workbook, by: TransitGroupBy, groups: TransitGroup[]) {
  const [title, label] = GROUP_TITLES[by];
  const ws = wb.addWorksheet(title);
  ws.columns = [
    { header: label, key: 'label', width: by === 'route' ? 36 : 24 },
    { header: 'Trips', key: 'legs', width: 8 },
    { header: 'With times', key: 'measured', width: 11 },
    { header: 'Late', key: 'late', width: 8 },
    { header: '% on time', key: 'pct_ok', width: 11 },
    { header: '% late', key: 'pct', width: 9 },
    { header: 'Avg delay when late (min)', key: 'avg', width: 14 },
    { header: 'Worst delay (min)', key: 'worst', width: 12 },
    { header: 'Avg plan TT (h)', key: 'plan', width: 12 },
    { header: 'Avg actual TT (h)', key: 'actual', width: 13 },
  ];
  for (const g of groups) {
    ws.addRow({
      label: g.label,
      legs: g.legs,
      measured: g.measured,
      late: g.late,
      pct_ok: g.pct_on_time == null ? null : g.pct_on_time / 100,
      pct: g.pct_late == null ? null : g.pct_late / 100,
      avg: g.avg_late_min,
      worst: g.worst_min,
      plan: hrs(g.avg_plan_min),
      actual: hrs(g.avg_actual_min),
    });
  }
  ws.getColumn('pct').numFmt = '0%';
  ws.getColumn('pct_ok').numFmt = '0%';
  ws.getColumn('plan').numFmt = '0.00';
  ws.getColumn('actual').numFmt = '0.00';
  styleHeader(ws, ws.columns.length);
}

export async function transitDelayWorkbook(report: TransitReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = companyText('MERCON', null, 'Operations Platform');
  wb.created = new Date();
  const tz = report.range.timezone;
  tripsSheet(wb, report.rows, tz);
  for (const by of ['driver', 'vehicle', 'route', 'customer'] as const) groupSheet(wb, by, report.groups[by]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** "delay-report_2026-11-01_2026-11-17.xlsx" in the deployment zone. */
export function transitDelayFilename(report: TransitReport): string {
  const tz = report.range.timezone;
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso));
  const a = day(report.range.start);
  const b = day(report.range.end);
  return `delay-report_${a === b ? a : `${a}_${b}`}.xlsx`;
}
