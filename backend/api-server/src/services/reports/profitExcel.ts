/**
 * The profit reports as Excel files — one sheet each, header frozen, filters on, losses tinted.
 */
import ExcelJS from 'exceljs';
import type { customerProfit, driverProfit, routeProfit, tripProfit, truckProfit } from './profitReports';
import { companyText } from '../../utils/companyIdentity';

const BRAND = 'FFE5533F';
const LOSS = 'FFFBE3DF';

function sheet(wb: ExcelJS.Workbook, name: string, columns: Partial<ExcelJS.Column>[], rows: Record<string, unknown>[], lossKey: string, money: string[], pct: string[]) {
  const ws = wb.addWorksheet(name);
  ws.columns = columns;
  for (const r of rows) {
    const row = ws.addRow(r);
    if (typeof r[lossKey] === 'number' && (r[lossKey] as number) < 0) row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LOSS } }; });
  }
  for (const k of money) ws.getColumn(k).numFmt = '#,##0.00';
  for (const k of pct) ws.getColumn(k).numFmt = '0.0%';
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}
const p = (v: number | null) => (v == null ? null : v / 100);

export async function profitWorkbook(kind: 'customers' | 'trucks' | 'routes' | 'drivers' | 'trips', data: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = companyText('MERCON', null, 'Operations Platform');
  if (kind === 'customers') {
    const d = data as Awaited<ReturnType<typeof customerProfit>>;
    sheet(wb, 'Profit by customer', [
      { header: 'Customer', key: 'name', width: 26 }, { header: 'Trips', key: 'trips', width: 8 }, { header: 'Revenue', key: 'revenue', width: 14 },
      { header: 'Driver pay', key: 'driver_pay', width: 13 }, { header: 'Hired trucks', key: 'subcontract', width: 13 }, { header: 'Fuel & trip costs', key: 'expenses', width: 15 },
      { header: 'Total cost', key: 'cost', width: 13 }, { header: 'Profit', key: 'margin', width: 13 }, { header: 'Margin', key: 'mp', width: 9 },
      { header: 'Share of profit', key: 'sp', width: 13 }, { header: 'Loss trips', key: 'loss_trips', width: 10 }, { header: 'No price', key: 'unpriced_trips', width: 10 },
    ], d.customers.map((c) => ({ ...c, mp: p(c.margin_pct), sp: p(c.share_pct) })), 'margin', ['revenue', 'driver_pay', 'subcontract', 'expenses', 'cost', 'margin'], ['mp', 'sp']);
  } else if (kind === 'trucks') {
    const d = data as Awaited<ReturnType<typeof truckProfit>>;
    sheet(wb, 'Profit by truck', [
      { header: 'Truck', key: 'plate', width: 13 }, { header: 'Driver', key: 'driver', width: 20 }, { header: 'Trips', key: 'trips', width: 7 }, { header: 'Km', key: 'km', width: 9 },
      { header: 'Revenue', key: 'revenue', width: 13 }, { header: 'Driver pay', key: 'driver_pay', width: 12 }, { header: 'Fuel', key: 'fuel', width: 12 },
      { header: 'Maintenance', key: 'maintenance', width: 12 }, { header: 'Tolls', key: 'tolls', width: 10 }, { header: 'Other', key: 'other', width: 10 },
      { header: 'Salary share', key: 'salary', width: 12 }, { header: 'Depreciation', key: 'depreciation', width: 12 }, { header: 'Fixed costs', key: 'fixed_costs', width: 12 },
      { header: 'Total costs', key: 'total_costs', width: 13 }, { header: 'Net profit', key: 'net_profit', width: 13 }, { header: 'Margin', key: 'mp', width: 9 },
      { header: 'Profit / km', key: 'profit_per_km', width: 11 }, { header: 'Cost / km', key: 'cost_per_km', width: 10 },
    ], d.trucks.map((t) => ({ ...t, mp: p(t.margin_pct) })), 'net_profit',
    ['revenue', 'driver_pay', 'fuel', 'maintenance', 'tolls', 'other', 'salary', 'depreciation', 'fixed_costs', 'total_costs', 'net_profit', 'profit_per_km', 'cost_per_km'], ['mp']);
  } else if (kind === 'drivers') {
    const d = data as Awaited<ReturnType<typeof driverProfit>>;
    sheet(wb, 'Profit by driver', [
      { header: 'Driver', key: 'name', width: 24 }, { header: 'Trips', key: 'trips', width: 8 }, { header: 'Revenue', key: 'revenue', width: 14 },
      { header: 'Trip pay', key: 'driverPay', width: 13 }, { header: 'Fuel & trip costs', key: 'expenses', width: 15 }, { header: 'Profit', key: 'margin', width: 13 },
      { header: 'Margin', key: 'mp', width: 9 }, { header: 'Loss trips', key: 'lossTrips', width: 10 }, { header: 'No price', key: 'unpricedTrips', width: 10 },
    ], d.drivers.map((r) => ({ ...r, mp: p(r.marginPct) })), 'margin', ['revenue', 'driverPay', 'expenses', 'margin'], ['mp']);
  } else if (kind === 'trips') {
    const d = data as Awaited<ReturnType<typeof tripProfit>>;
    sheet(wb, 'Profit by trip', [
      { header: 'Trip', key: 'refId', width: 14 }, { header: 'Finished', key: 'day', width: 12 }, { header: 'Customer', key: 'customer', width: 24 }, { header: 'Route', key: 'lane', width: 36 },
      { header: 'Truck', key: 'vehicle', width: 13 }, { header: 'Driver', key: 'driver', width: 22 }, { header: 'Revenue', key: 'revenue', width: 13 }, { header: 'Driver pay', key: 'driverPay', width: 12 },
      { header: 'Hired truck', key: 'subcontract', width: 12 }, { header: 'Fuel & trip costs', key: 'expenses', width: 15 }, { header: 'Profit', key: 'margin', width: 12 }, { header: 'Margin', key: 'mp', width: 9 },
    ], d.trips.map((t) => ({ ...t, vehicle: t.thirdParty ? 'Hired' : t.vehicle, mp: p(t.margin_pct) })), 'margin', ['revenue', 'driverPay', 'subcontract', 'expenses', 'margin'], ['mp']);
  } else {
    const d = data as Awaited<ReturnType<typeof routeProfit>>;
    const VERDICT = { star: 'Earns, on time', late: 'Earns, runs late', thin: 'On time, thin margin', fix: 'Thin margin and late', unknown: 'Not enough data' };
    sheet(wb, 'Route profit and on-time', [
      { header: 'Route', key: 'route', width: 36 }, { header: 'Trips', key: 'trips', width: 7 }, { header: 'Revenue', key: 'revenue', width: 13 },
      { header: 'Cost', key: 'cost', width: 12 }, { header: 'Profit', key: 'margin', width: 12 }, { header: 'Margin', key: 'mp', width: 9 },
      { header: 'Profit / trip', key: 'avg_margin', width: 12 }, { header: 'On time', key: 'ot', width: 9 }, { header: 'Late trips', key: 'late', width: 10 },
      { header: 'Avg late (min)', key: 'avg_late_min', width: 13 }, { header: 'Verdict', key: 'v', width: 22 }, { header: 'Customers', key: 'cust', width: 30 },
    ], d.routes.map((r) => ({ ...r, mp: p(r.margin_pct), ot: p(r.on_time_pct), v: VERDICT[r.verdict], cust: r.customers.map((c) => c.name).join(', ') })), 'margin',
    ['revenue', 'cost', 'margin', 'avg_margin'], ['mp', 'ot']);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
