import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, BarChart3, Building2, DoorOpen, FileSpreadsheet, FileText, HandCoins, Landmark, Loader2, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { nextMonth, payR2 } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip, type ChipTone } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Columns, Empty, Legend, Panel, PartsBar, Person, SearchBox, Tile, Tiles, type Part } from '@/components/payroll/kit';
import { monthLabel, plural, shortMonth } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { exportExcelTable, exportPDFTable } from '@/utils/exportUtils';
import { payrollService, type ReportRow } from '@/services/payrollService';

type Tab = 'overview' | 'register' | 'gosi' | 'bank';
const C = { net: { label: 'Net pay', color: 'var(--pay-1)' }, off: { label: 'Taken off', color: 'var(--pay-2)' }, gosi: { label: 'GOSI from the company', color: 'var(--pay-3)' } };
const add = (rows: ReportRow[], f: (r: ReportRow) => number) => payR2(rows.reduce((t, r) => t + f(r), 0));
const allowances = (r: ReportRow) => r.housing_allowance + r.transport_allowance + r.food_allowance + r.other_allowance;
const split = (rows: ReportRow[]): Part[] => [{ ...C.net, value: add(rows, (r) => r.net) }, { ...C.off, value: Math.max(0, add(rows, (r) => r.gross - r.net)) }, { ...C.gosi, value: add(rows, (r) => r.gosi_employer) }];
const cost = (rows: ReportRow[]) => add(rows, (r) => r.gross + r.gosi_employer);
interface Column { head: string; get: (r: ReportRow) => string | number; money?: boolean }
const text = (head: string, get: (r: ReportRow) => string | null | undefined): Column => ({ head, get: (r) => get(r) ?? '' });
const money = (head: string, get: (r: ReportRow) => number): Column => ({ head, get: (r) => payR2(get(r)), money: true });

const REGISTER: Column[] = [
  text('Month', (r) => monthLabel(r.month)), text('No.', (r) => r.ref_id), text('Name', (r) => r.name), text('Department', (r) => r.department),
  money('Basic', (r) => r.base_salary), money('Allowances', allowances), money('Overtime', (r) => r.overtime_amount), money('Bonus', (r) => r.bonus), money('Absence', (r) => -r.absence_amount), money('Gross pay', (r) => r.gross),
  money('GOSI', (r) => r.gosi_employee), money('Advance back', (r) => r.advance_recovery), money('Deductions', (r) => r.fixed_deduction + r.other_deduction + r.charge_deduction), money('Net pay', (r) => r.net), text('Paid', (r) => (r.paid ? 'Yes' : 'No')),
];
const GOSI: Column[] = [
  text('Month', (r) => monthLabel(r.month)), text('No.', (r) => r.ref_id), text('Name', (r) => r.name), text('ID number', (r) => r.id_number),
  money('Basic', (r) => r.base_salary), money('Housing', (r) => r.housing_allowance), money('From the salary amount', (r) => r.gosi_employee), money('From the company amount', (r) => r.gosi_employer), money('Total amount', (r) => r.gosi_employee + r.gosi_employer),
];
const BANK: Column[] = [
  text('Name', (r) => r.name), text('ID number', (r) => r.id_number), text('Bank', (r) => r.bank_name), text('IBAN', (r) => r.iban),
  money('Basic', (r) => r.base_salary), money('Housing', (r) => r.housing_allowance), money('Other earnings amount', (r) => r.gross - r.base_salary - r.housing_allowance), money('Deductions', (r) => r.gross - r.net), money('Net pay', (r) => r.net),
  text('Reference', (r) => `Salary ${r.month} ${r.ref_id ?? ''}`.trim()),
];
const shownHead = (h: string) => h.replace(/ amount$/, '');

function Table({ columns, rows, onPerson }: { columns: Column[]; rows: ReportRow[]; onPerson?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] text-xs">
        <thead className="text-[11px] text-muted-foreground"><tr className="border-b">{columns.map((c) => <th key={c.head} className={cn('whitespace-nowrap px-3 py-2 font-medium', c.money ? 'text-right' : 'text-left')}>{shownHead(c.head)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.item_id} className="border-b border-border/60 hover:bg-muted/40">
              {columns.map((c) => {
                const v = c.get(r);
                return <td key={c.head} className={cn('whitespace-nowrap px-3 py-1.5', c.money ? 'fin-num text-right' : 'text-left', c.head === 'Net pay' && 'font-semibold', c.head === 'IBAN' && !v && TONE_CLASSES.negative.fg)}>
                  {c.head === 'Name' && onPerson ? <Person name={r.name} photo={r.photo} /> : c.head === 'Paid' ? <Chip tone={r.paid ? 'positive' : 'warning'} size="sm">{r.paid ? 'Paid' : 'Not yet'}</Chip> : c.money ? (v ? formatMoney(v as number) : '—') : v || (c.head === 'IBAN' ? 'Missing' : '—')}
                </td>;
              })}
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t-2 font-semibold">{columns.map((c, i) => <td key={c.head} className={cn('fin-num whitespace-nowrap px-3 py-2.5', c.money ? 'text-right' : 'text-left')}>{c.money ? formatMoney(add(rows, (r) => c.get(r) as number)) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>
      </table>
    </div>
  );
}

/** What salaries cost, who got what, GOSI, the list for the bank, and what is still owed. */
export default function PayrollReportsPage() {
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [from, setFrom] = useState(nextMonth(thisMonth, -11));
  const [to, setTo] = useState(thisMonth);
  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState('');
  const [onlyUnpaid, setOnlyUnpaid] = useState(true);
  const [busy, setBusy] = useState(false);
  const valid = /^\d{4}-\d{2}$/.test(from) && /^\d{4}-\d{2}$/.test(to) && from <= to;
  const q = useQuery({ queryKey: ['payroll', 'report', from, to], queryFn: () => payrollService.report(from, to), enabled: valid, placeholderData: keepPreviousData });
  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const owed = q.data?.owed;
  const months = useMemo(() => [...new Set(all.map((r) => r.month))].sort(), [all]);
  const span: string[] = [];
  if (valid) for (let m = from; m <= to && span.length < 24; m = nextMonth(m)) span.push(m);
  const term = search.trim().toLowerCase();
  const found = all.filter((r) => !term || [r.name, r.ref_id, r.department, r.id_number].some((v) => v?.toLowerCase().includes(term)));
  const bankMonth = months.includes(picked) ? picked : months[months.length - 1] ?? '';
  const ofMonth = found.filter((r) => r.month === bankMonth && r.pay_method === 'Bank' && r.net > 0);
  const waiting = ofMonth.filter((r) => !r.paid);
  const list = onlyUnpaid ? waiting : ofMonth;
  const cash = all.filter((r) => r.month === bankMonth && r.pay_method === 'Cash' && r.net > 0);
  const teams = [...new Set(all.map((r) => r.department || 'No department'))].map((name) => { const rows = all.filter((r) => (r.department || 'No department') === name); return { name, rows, sum: cost(rows), people: new Set(rows.map((r) => r.employee_id)).size }; }).sort((a, b) => b.sum - a.sum);
  const total = cost(all);
  const last = all.filter((r) => r.month === months[months.length - 1]);
  const gosiRows = found.filter((r) => r.gosi_employee + r.gosi_employer > 0);
  const range = from === to ? monthLabel(from) : `${monthLabel(from)} to ${monthLabel(to)}`;
  const view = { overview: null, register: { title: 'Payroll register', columns: REGISTER, rows: found, sub: range }, gosi: { title: 'GOSI report', columns: GOSI, rows: gosiRows, sub: range }, bank: { title: 'Salary payment list', columns: BANK, rows: list, sub: bankMonth && monthLabel(bankMonth) } }[tab];
  const save = async (kind: 'excel' | 'pdf') => {
    if (!view) return;
    setBusy(true);
    try {
      const cells = view.rows.map((r) => view.columns.map((c) => c.get(r)));
      const file = `${view.title.toLowerCase().replace(/ /g, '-')}-${tab === 'bank' ? bankMonth : `${from}-${to}`}`;
      const heads = view.columns.map((c) => c.head);
      if (kind === 'excel') await exportExcelTable(view.title, heads, cells, `${file}.xlsx`, { subtitle: view.sub });
      else await exportPDFTable(view.title, heads.map(shownHead), cells, `${file}.pdf`, { subtitle: view.sub, orientation: 'landscape' });
    } catch { toast.error('The file could not be made. Please try again.'); } finally { setBusy(false); }
  };
  const quick: [string, string, string][] = [['12 months', nextMonth(thisMonth, -11), thisMonth], ['This year', `${thisMonth.slice(0, 4)}-01`, thisMonth], ['Last 3 months', nextMonth(thisMonth, -2), thisMonth]];
  const quickOn = quick.find(([, a, b]) => from === a && to === b)?.[0];
  const debts: { label: string; value: number; to: string; icon: LucideIcon; tone: ChipTone; note: string }[] = owed ? [
    { label: 'Salaries', value: owed.salaries, to: '/payroll/runs', icon: Wallet, tone: 'info', note: 'Approved, not paid' },
    { label: 'GOSI', value: owed.gosi, to: '/payroll/runs', icon: ShieldCheck, tone: 'teal', note: 'Approved months, not paid' },
    { label: 'Final settlements', value: owed.settlements, to: '/payroll/service', icon: DoorOpen, tone: 'violet', note: 'People who left' },
  ] : [];

  return (
    <DashboardLayout active="payroll" title="Payroll reports">
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl aria-label="Report" value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'register', label: 'Register' }, { value: 'gosi', label: 'GOSI' }, { value: 'bank', label: 'Bank list' }]} />
          <span className="flex-1" />
          {quick.map(([label, a, b]) => <Button key={label} variant={label === quickOn ? 'secondary' : 'ghost'} size="sm" className="h-8 text-xs" aria-pressed={label === quickOn} onClick={() => { setFrom(a); setTo(b); }}>{label}</Button>)}
          <span className="flex items-center gap-1.5"><Input type="month" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From month" className="h-8 w-36 bg-card text-xs" /><span className="text-xs text-muted-foreground">to</span><Input type="month" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To month" className="h-8 w-36 bg-card text-xs" /></span>
        </div>

        {!q.data ? <Skeleton className="h-80 rounded-xl" /> : tab === 'overview' ? (
          <>
            <Tiles>
              <Tile icon={BarChart3} tone="info" label="Salary cost" unit={cur()} value={whole(total)} foot={range}><PartsBar parts={split(all)} /></Tile>
              <Tile icon={Wallet} tone="violet" label="A month, on average" unit={cur()} value={whole(months.length ? total / months.length : 0)} foot={plural(months.length, 'approved month')} />
              <Tile icon={Building2} tone="teal" label="One person costs" unit={cur()} value={whole(last.length ? cost(last) / last.length : 0)} foot={last.length ? `${monthLabel(last[0].month)}, ${plural(last.length, 'person', 'people')}` : 'No approved month'} />
              <Tile icon={HandCoins} tone="orange" label="Staff owe you" unit={cur()} value={whole(owed!.loans)} to="/payroll/loans" foot="Open loans and advances" />
            </Tiles>
            {all.length === 0 ? <div className="rounded-xl border bg-card shadow-xs"><Empty icon={BarChart3} tone="info" title="Nothing to report yet" text="Reports are made from approved payrolls. Approve a month, or choose other months." /></div> : (
              <div className="grid gap-3 lg:grid-cols-5">
                <Panel className="lg:col-span-3" title="Cost by month" action={<Legend parts={Object.values(C)} />}>
                  <span className="flex-1" />
                  <Columns height={190} data={span.map((m) => ({ key: m, label: span.length > 12 ? shortMonth(m).slice(0, 1) : shortMonth(m).slice(0, 3), parts: split(all.filter((r) => r.month === m)), active: m === months[months.length - 1] }))} />
                </Panel>
                <Panel className="lg:col-span-2" title="You still owe" note="Today, for all months">
                  <ul className="flex flex-1 flex-col justify-center gap-2.5 text-xs">
                    {debts.map((x) => (
                      <li key={x.label}><Link to={x.to} className="flex items-center gap-3 rounded-lg border p-3 outline-none transition hover:border-ring/40 focus-visible:ring-2 focus-visible:ring-ring">
                        <span className={cn('flex size-8 items-center justify-center rounded-lg border', TONE_CLASSES[x.tone].bg, TONE_CLASSES[x.tone].fg, TONE_CLASSES[x.tone].border)}><x.icon className="size-4" /></span>
                        <span className="flex-1"><span className="block font-medium text-foreground">{x.label}</span><span className="text-[11px] text-muted-foreground">{x.note}</span></span>
                        <span className="fin-num text-base font-semibold">{x.value ? whole(x.value) : <Chip tone="positive" size="sm">Nothing</Chip>}</span>
                      </Link></li>
                    ))}
                  </ul>
                </Panel>
                <Panel className="lg:col-span-5" title="Cost by department">
                  <ul className="space-y-3 text-xs">
                    {teams.map((t) => (
                      <li key={t.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 md:grid-cols-[12rem_minmax(0,1fr)_7rem_3rem]">
                        <span><span className="font-medium text-foreground">{t.name}</span> <span className="text-muted-foreground">{plural(t.people, 'person', 'people')}</span></span>
                        <span className="max-md:order-last max-md:col-span-2"><PartsBar height="h-3" max={teams[0].sum} parts={split(t.rows)} /></span>
                        <span className="fin-num text-right text-sm font-semibold">{whole(t.sum)}</span><span className="text-right text-muted-foreground max-md:hidden">{Math.round((t.sum / (total || 1)) * 100)}%</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            )}
          </>
        ) : (
          <>
            {tab === 'gosi' && (
              <Tiles className="grid-cols-1 sm:grid-cols-3 xl:grid-cols-3">
                <Tile icon={ShieldCheck} tone="teal" label="GOSI in these months" unit={cur()} value={whole(add(gosiRows, (r) => r.gosi_employee + r.gosi_employer))}><PartsBar parts={[{ label: 'From salaries', color: 'var(--pay-1)', value: add(gosiRows, (r) => r.gosi_employee) }, { label: 'From the company', color: 'var(--pay-3)', value: add(gosiRows, (r) => r.gosi_employer) }]} /></Tile>
                <Tile icon={Wallet} tone="info" label="From salaries" unit={cur()} value={whole(add(gosiRows, (r) => r.gosi_employee))} foot="Taken off the pay of Saudi staff" />
                <Tile icon={AlertTriangle} tone={owed!.gosi ? 'warning' : 'positive'} label="Still to pay" unit={cur()} value={whole(owed!.gosi)} to="/payroll/runs" foot="For all months" />
              </Tiles>
            )}
            {tab === 'bank' && months.length > 0 && (
              <div className="grid gap-3 lg:grid-cols-5">
                <section className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border bg-card p-4 shadow-xs lg:col-span-3">
                  <span className={cn('flex size-10 items-center justify-center rounded-xl border', TONE_CLASSES.info.bg, TONE_CLASSES.info.fg, TONE_CLASSES.info.border)}><Landmark className="size-5" /></span>
                  <span><span className="block text-[11px] text-muted-foreground">To send from the bank</span><span className="mr-1 text-xs text-muted-foreground">{cur()}</span><span className="fin-num text-2xl font-semibold">{formatMoney(add(list, (r) => r.net))}</span><span className="block text-[11px] text-muted-foreground">{plural(list.length, 'person', 'people')}{cash.length > 0 && `. ${plural(cash.length, 'person is', 'people are')} paid in cash`}</span></span>
                  <span className="ml-auto flex flex-col gap-2 text-xs">
                    <Select value={bankMonth} onValueChange={(v) => v && setPicked(v)}><SelectTrigger className="h-8 w-40 text-xs" aria-label="Month to pay"><SelectValue>{monthLabel(bankMonth)}</SelectValue></SelectTrigger><SelectContent>{[...months].reverse().map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}</SelectContent></Select>
                    <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={onlyUnpaid} onCheckedChange={(c) => setOnlyUnpaid(!!c)} />Only not paid yet ({waiting.length})</label>
                  </span>
                </section>
                <section className="flex items-center gap-3 rounded-xl border bg-card p-4 text-xs shadow-xs lg:col-span-2">
                  <AlertTriangle className={cn('size-5 shrink-0', TONE_CLASSES.warning.fg)} />
                  <p className="text-muted-foreground">{list.some((r) => !r.iban) && <span className={cn('mb-1 block font-semibold', TONE_CLASSES.negative.fg)}>No IBAN: {list.filter((r) => !r.iban).map((r) => r.name).join(', ')}</span>}Every bank wants its own salary file. Ask yours for its format, then copy this list into it.</p>
                </section>
              </div>
            )}
            <Panel title={view!.title} note={view!.sub} bodyClassName="px-0 pb-0" action={
              <span className="flex flex-wrap items-center gap-2">
                <SearchBox value={search} onChange={setSearch} placeholder="Search name…" className="w-44" />
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={!view!.rows.length || busy} onClick={() => save('excel')}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />}Excel</Button>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={!view!.rows.length || busy} onClick={() => save('pdf')}><FileText className="size-3.5" />PDF</Button>
              </span> as ReactNode}>
              {view!.rows.length ? <Table columns={view!.columns} rows={view!.rows} onPerson={tab === 'bank'} /> : <Empty icon={FileText} title={tab === 'bank' && months.length ? 'Everyone is paid' : 'Nothing in these months'} text={tab === 'bank' && months.length ? 'Untick “Only not paid yet” to see the whole month.' : tab === 'gosi' ? 'GOSI shows once a month with GOSI staff is approved.' : 'Reports are made from approved payrolls.'} />}
            </Panel>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
