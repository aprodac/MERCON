import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, FileSpreadsheet, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Chip, type ChipTone } from '@/components/ui/chip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { CustomerPicker, type PickerCustomer } from './CustomerPicker';
import { financeService, type SheetTrip } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import {
  linesOf, matchRows, noAnswers, planSheet, readInvoiceSheet, savedFormatOf, SHEET_FIELDS, sheetResult,
  type PlanRow, type SheetAnswers, type SheetColumns, type SheetField, type SheetResult, type SheetTab,
} from '@/lib/finance/invoiceSheet';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { reportTemplateService } from '@/services/reportTemplateService';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { isMercon } from '@/lib/company';

type Filter = 'all' | 'trip' | 'ask' | 'typed' | 'blocked';
const NONE = '__none';
const td = 'px-2.5 py-2 text-xs align-top';
const th = 'px-2.5 py-2 text-xs font-semibold text-foreground whitespace-nowrap';
const errorText = (err: any, fallback: string) => err?.response?.data?.error?.message || err?.message || fallback;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Price to use, for one row where the sheet and the trip differ. */
function PriceChoice({ row, value, onChange }: { row: PlanRow; value: 'sheet' | 'trip' | undefined; onChange: (v: 'sheet' | 'trip') => void }) {
  const option = (v: 'sheet' | 'trip', label: string, amount: number) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => onChange(v)}
      className={cn(
        'rounded-md border px-2 py-1 text-left text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        value === v ? 'border-brand bg-brand/10 font-semibold text-foreground' : 'bg-background text-muted-foreground hover:border-ring hover:text-foreground',
      )}
    >
      {label} <span className="fin-num">{formatMoney(amount)}</span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label={`Price for row ${row.line.row}`} className="flex flex-wrap gap-1">
      {option('sheet', 'Sheet', row.sheetPrice ?? 0)}
      {option('trip', 'Trip', row.trip?.billing ?? 0)}
    </div>
  );
}

const tripText = (t: SheetTrip) => [t.ref_id, t.date && formatDate(t.date), t.route, `${cur()} ${formatMoney(t.billing)}`].filter(Boolean).join(' · ');

/**
 * Fill the invoice from the Excel sheet the customer confirmed: choose the file, see every row next
 * to the trip it is, settle the few that need an answer, add them all. Nothing is saved until "Add".
 */
export function SheetImportDialog({
  open,
  onOpenChange,
  customerId,
  invoiceId,
  customers,
  unbilled,
  customerLocked,
  onInvoice,
  onApply,
  startFile,
  onOpenDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The invoice's customer; empty = work it out from the sheet. */
  customerId: string;
  invoiceId?: string;
  customers: PickerCustomer[];
  unbilled: Map<string, { count: number; amount: number }>;
  /** A saved draft keeps its customer. */
  customerLocked: boolean;
  /** Trips already on the invoice. */
  onInvoice: { id: string; ref: string }[];
  onApply: (result: SheetResult) => Promise<void> | void;
  /** Read this file as soon as the dialog opens. */
  startFile?: File;
  /** The sheet's trips are on a draft already: open that one, with the sheet. */
  onOpenDraft: (draftId: string, file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [tabs, setTabs] = useState<SheetTab[]>([]);
  const [tabIdx, setTabIdx] = useState(0);
  const [columns, setColumns] = useState<SheetColumns>({});
  const [showColumns, setShowColumns] = useState(false);
  const [answers, setAnswers] = useState<SheetAnswers>(noAnswers);
  const [chosenCustomer, setChosenCustomer] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [removeMissing, setRemoveMissing] = useState(false);

  // The customers' own Excel layouts: a sheet made with one is read the way it was filled
  const formatsOn = useModuleEnabled('company-reports');
  const formats = useQuery({
    queryKey: ['report-templates', customerId || 'all'],
    queryFn: () => reportTemplateService.list(customerId || undefined),
    enabled: open && formatsOn,
  });
  const [changedColumns, setChangedColumns] = useState(false);

  const clear = () => {
    setChangedColumns(false);
    setTabs([]); setTabIdx(0); setColumns({}); setShowColumns(false); setAnswers(noAnswers()); setChosenCustomer('');
    setFilter('all'); setReadError(''); setFileName(''); setRemoveMissing(false);
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    clear();
    setFileName(file.name);
    setFile(file);
    setReading(true);
    try {
      const found = await readInvoiceSheet(file);
      setTabs(found);
    } catch (err) {
      setReadError(errorText(err, 'This file could not be read.'));
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  useEffect(() => {
    if (!open) return;
    clear();
    void readFile(startFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const tab = tabs[tabIdx];
  const saved = useMemo(() => (tab ? savedFormatOf(tab, formats.data ?? [], customerId || chosenCustomer) : null), [tab, formats.data, customerId, chosenCustomer]);
  useEffect(() => {
    if (tab && !changedColumns) setColumns(saved?.columns ?? tab.columns);
  }, [tab, saved, changedColumns]);
  const { lines, skipped } = useMemo(() => (tab ? linesOf(tab, columns) : { lines: [], skipped: 0 }), [tab, columns]);
  const askedCustomer = customerId || chosenCustomer || saved?.customerId || '';
  const match = useQuery({
    queryKey: ['invoices', 'sheet-match', askedCustomer, invoiceId ?? null, lines],
    queryFn: () => financeService.matchInvoiceSheet({ customerId: askedCustomer || null, invoiceId: invoiceId ?? null, rows: matchRows(lines) }),
    enabled: open && lines.length > 0 && !(formatsOn && formats.isLoading),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const customer = askedCustomer || match.data?.customerId || '';
  const plan = useMemo(() => (match.data ? planSheet(lines, match.data.rows, answers) : []), [lines, match.data, answers]);

  const count = (k: PlanRow['kind']) => plan.filter((p) => p.kind === k).length;
  const open_ = plan.filter((p) => p.kind === 'ask' && p.included);
  const priceRows = plan.filter((p) => p.priceAsk && p.included);
  const priceOpen = priceRows.filter((p) => p.kind === 'ask').length;
  const adding = plan.filter((p) => p.included && (p.kind === 'trip' || p.kind === 'typed'));
  const total = adding.reduce((s, p) => s + (p.adds ?? 0), 0);
  const result = useMemo(() => sheetResult(plan), [plan]);
  const onSheet = new Set(plan.flatMap((p) => (p.trip ? [p.trip.id] : [])));
  // A returned sheet dropped on a new invoice: most of its trips are on the draft it was made from
  const drafted = plan.filter((p) => p.match.status === 'on_draft' && p.trip?.draft_id);
  const theirDraft = drafted.length > plan.length / 2 && new Set(drafted.map((p) => p.trip!.draft_id)).size === 1 ? drafted[0].trip! : null;
  const missing = plan.length ? onInvoice.filter((t) => !onSheet.has(t.id)) : [];

  const answerPrices = (v: 'sheet' | 'trip') =>
    setAnswers((a) => ({ ...a, prices: { ...a.prices, ...Object.fromEntries(priceRows.map((p) => [p.line.row, v])) } }));
  const toggle = (rows: number[], on: boolean) =>
    setAnswers((a) => {
      const off = new Set(a.off);
      rows.forEach((r) => (on ? off.delete(r) : off.add(r)));
      return { ...a, off };
    });

  const apply = useMutation({
    mutationFn: async () => {
      if (result.prices.length) await financeService.applySheetPrices({ invoiceId: invoiceId ?? null, prices: result.prices });
      await onApply({ customerId: customer, trips: result.trips, typed: result.typed, remove: removeMissing ? missing.map((t) => t.id) : [] });
    },
    onSuccess: () => {
      toast.success(`${updating ? 'Invoice updated' : `${plural(adding.length, 'line')} added`} from Excel${result.prices.length ? `, ${plural(result.prices.length, 'trip price')} updated` : ''}`);
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(errorText(err, 'The lines could not be added'));
      match.refetch();
    },
  });

  const usable = plan.filter((p) => p.kind !== 'blocked');
  const shown = filter === 'all' ? plan : plan.filter((p) => (filter === 'ask' ? p.kind === 'ask' || p.priceAsk : p.kind === filter));
  const shownUsable = shown.filter((p) => p.kind !== 'blocked');
  const allOn = shownUsable.length > 0 && shownUsable.every((p) => p.included);
  const chips: { key: Filter; label: string; n: number; tone: ChipTone }[] = [
    { key: 'all', label: 'All rows', n: plan.length, tone: 'neutral' },
    { key: 'trip', label: 'Matched', n: count('trip'), tone: 'positive' },
    { key: 'ask', label: 'To check', n: plan.filter((p) => p.kind === 'ask' || p.priceAsk).length, tone: 'warning' },
    { key: 'typed', label: 'No trip found', n: count('typed'), tone: 'info' },
    { key: 'blocked', label: 'Can’t be billed', n: count('blocked'), tone: 'negative' },
  ];
  const needsColumns = tab && lines.length === 0;
  const busy = apply.isPending;
  // Without the customer no trip can be looked up, so don't show rows as "not found"
  const askCustomer = !!match.data && !customer;
  const updating = onInvoice.length > 0;
  const allPrices = (v: 'sheet' | 'trip') => priceRows.every((p) => answers.prices[p.line.row] === v);
  const priceButton = (v: 'sheet' | 'trip', text: string) => (
    <Button type="button" size="sm" variant="outline" aria-pressed={allPrices(v)} onClick={() => answerPrices(v)} className={cn('h-7 gap-1 bg-background text-xs text-foreground', allPrices(v) && 'border-brand font-semibold')}>
      {allPrices(v) && <CheckCircle2 className="size-3 text-brand" />} {text}
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className={cn('flex max-w-[95vw] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:p-0', tab ? 'h-[90vh] sm:max-w-6xl' : 'sm:max-w-xl')}>
        <div className="border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <FileSpreadsheet className="size-4 text-brand" /> Import lines from Excel
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {tab ? updating ? 'Lines already on this invoice are updated, not added twice.' : 'Check the rows, then add them to the invoice.' : 'Use the sheet the customer confirmed. Their layout is fine, no template needed.'}
          </DialogDescription>
        </div>
        <input ref={fileInput} type="file" accept=".xlsx" className="sr-only" aria-label="Excel file" onChange={(e) => readFile(e.target.files?.[0])} />

        {!tab ? (
          <div className="space-y-3 p-5">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); readFile(e.dataTransfer.files?.[0]); }}
              disabled={reading}
              className={cn('flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-12 text-center outline-none transition-colors hover:border-brand hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring', dragging && 'border-brand bg-muted/60')}
            >
              {reading ? <Loader2 className="size-7 animate-spin text-muted-foreground" /> : <UploadCloud className="size-7 text-muted-foreground" />}
              <span className="text-sm font-medium text-foreground">{reading ? `Reading ${fileName}…` : 'Drop the Excel file here, or click to choose'}</span>
              <span className="text-xs text-muted-foreground">Rows are matched to trips by trip number, AWB, or date and truck.</span>
            </button>
            {readError && (
              <p role="alert" className={cn('flex items-start gap-2 rounded-lg border p-3 text-xs', TONE_CLASSES.negative.bg, TONE_CLASSES.negative.border, TONE_CLASSES.negative.fg)}>
                <AlertTriangle className="mt-px size-3.5 shrink-0" /> <span><span className="font-medium">{fileName}:</span> {readError}</span>
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-5 py-2.5 text-xs">
              <span className="max-w-64 truncate font-medium text-foreground" title={fileName}>{fileName}</span>
              {tabs.length > 1 && (
                <Select value={String(tabIdx)} onValueChange={(v) => { setTabIdx(Number(v)); setChangedColumns(false); setAnswers(noAnswers()); setFilter('all'); }}>
                  <SelectTrigger className="h-7 w-auto min-w-28 text-xs" aria-label="Excel tab"><SelectValue /></SelectTrigger>
                  <SelectContent>{tabs.map((t, i) => <SelectItem key={t.name} value={String(i)} className="text-xs">{t.name}</SelectItem>)}</SelectContent>
                </Select>
              )}
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => fileInput.current?.click()} disabled={busy}>Change file</Button>
              {saved && (
                <Chip tone="positive" size="sm" className="shrink-0 whitespace-nowrap" title={`Read with the saved format “${saved.format.name}”`}>
                  {saved.format.name} format
                </Chip>
              )}
              <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-xs" aria-expanded={showColumns || needsColumns} onClick={() => setShowColumns((v) => !v)}>
                Columns <ChevronDown className={cn('size-3 transition-transform', showColumns && 'rotate-180')} />
              </Button>
              {!customerLocked && !customerId && customer && (
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-muted-foreground">{chosenCustomer ? 'Customer' : saved?.customerId ? 'Customer, known from the format' : 'Customer, found from the trips'}</span>
                  <div className="w-64"><CustomerPicker customers={customers} value={customer} onChange={(id) => { setChosenCustomer(id); setAnswers(noAnswers()); }} unbilled={unbilled} /></div>
                </div>
              )}
            </div>

            {(showColumns || needsColumns) && (
              <div className="border-b px-5 py-3">
                <p className="mb-2 text-xs text-muted-foreground">{needsColumns ? 'No rows could be read. Say which column is which:' : 'Which column on the sheet is which. Change one if it was read wrong.'}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {SHEET_FIELDS.map((f) => (
                    <label key={f.key} className="space-y-1 text-[11px] font-medium text-muted-foreground">
                      {f.label}
                      <Select
                        value={columns[f.key] === undefined ? NONE : String(columns[f.key])}
                        onValueChange={(v) => {
                          setChangedColumns(true);
                          setColumns((c) => {
                            const next: SheetColumns = { ...c };
                            // One column is one thing: taking it from another field empties that one
                            (Object.keys(next) as SheetField[]).forEach((k) => { if (next[k] === Number(v)) delete next[k]; });
                            if (v === NONE) delete next[f.key]; else next[f.key] = Number(v);
                            return next;
                          });
                          setAnswers(noAnswers());
                        }}
                      >
                        <SelectTrigger className="h-8 w-full text-xs font-normal text-foreground" aria-label={`${f.label} column`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE} className="text-xs text-muted-foreground">Not on the sheet</SelectItem>
                          {tab.headers.map((h, i) => (h ? <SelectItem key={i} value={String(i)} className="text-xs">{h}</SelectItem> : null))}
                        </SelectContent>
                      </Select>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {askCustomer ? null : <div className="flex flex-wrap items-center gap-1.5 border-b px-5 py-2.5">
              {chips.filter((c) => c.key === 'all' || c.n > 0).map((c) => (
                <button key={c.key} type="button" aria-pressed={filter === c.key} onClick={() => setFilter(c.key)}
                  className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', filter === c.key ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:bg-muted/60')}>
                  <span className={cn('size-2 rounded-full', TONE_CLASSES[c.tone].dot)} /> {c.label} <span className="tabular-nums">{c.n}</span>
                </button>
              ))}
              {skipped > 0 && <span className="ml-auto text-[11px] text-muted-foreground">{plural(skipped, 'total or empty row')} left out</span>}
            </div>}

            {priceRows.length > 0 && (
              <div className={cn('flex flex-wrap items-center gap-2 border-b px-5 py-2 text-xs', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.fg)}>
                <AlertTriangle className="size-3.5 shrink-0" />
                <span><span className="font-semibold">{plural(priceRows.length, 'price')} on the sheet {priceRows.length === 1 ? 'differs' : 'differ'} from the trip.</span> The sheet’s price also changes the trip, so your reports agree.</span>
                <span className="flex-1" />
                {priceButton('sheet', `Use sheet ${priceRows.length === 1 ? 'price' : 'prices'}`)}
                {priceButton('trip', `Keep trip ${priceRows.length === 1 ? 'price' : 'prices'}`)}
              </div>
            )}
            {theirDraft && file && (
              <div className={cn('flex flex-wrap items-center gap-2 border-b px-5 py-2 text-xs', TONE_CLASSES.info.bg, TONE_CLASSES.info.fg)}>
                <FileSpreadsheet className="size-3.5 shrink-0" />
                <span><span className="font-semibold">This sheet belongs to draft {theirDraft.draft_on}.</span> Open that draft to update it with the sheet.</span>
                <span className="flex-1" />
                <Button type="button" size="sm" className="h-7 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => onOpenDraft(theirDraft.draft_id as string, file)}>Open {theirDraft.draft_on}</Button>
              </div>
            )}
            {missing.length > 0 && (
              <label className={cn('flex cursor-pointer items-center gap-2 border-b px-5 py-2 text-xs', TONE_CLASSES.info.bg, TONE_CLASSES.info.fg)}>
                <Checkbox checked={removeMissing} onCheckedChange={(v) => setRemoveMissing(v === true)} />
                <span>{plural(missing.length, 'trip')} on this invoice {missing.length === 1 ? 'is' : 'are'} not on the sheet ({missing.slice(0, 3).map((t) => t.ref).join(', ')}{missing.length > 3 ? '…' : ''}). Take {missing.length === 1 ? 'it' : 'them'} off.</span>
              </label>
            )}

            <div className="table-container min-h-0 flex-1 overflow-auto">
              {match.isError ? (
                <div className="flex flex-col items-center gap-3 p-12 text-center text-xs">
                  <p className="text-foreground">{errorText(match.error, 'The rows could not be matched to trips.')}</p>
                  <Button variant="outline" size="sm" onClick={() => match.refetch()}>Try again</Button>
                </div>
              ) : match.isFetching && !match.data ? (
                <div className="space-y-2 p-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
              ) : askCustomer ? (
                <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center gap-4 p-8 text-center">
                  <div>
                    <p className="text-sm font-medium text-foreground">Which customer is this sheet for?</p>
                    <p className="mt-1 text-xs text-muted-foreground">{plural(lines.length, 'row')} read. The sheet has no trip numbers or AWBs that {isMercon() ? 'Mercon knows' : 'are known here'}, so choose the customer to find the trips.</p>
                  </div>
                  <CustomerPicker customers={customers} value="" onChange={(id) => { setChosenCustomer(id); setAnswers(noAnswers()); }} unbilled={unbilled} />
                </div>
              ) : lines.length > 0 ? (
                <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left">
                  <thead className="sticky top-0 z-10 bg-background shadow-xs">
                    <tr>
                      <th className={cn(th, 'w-9 pl-5')}><Checkbox checked={allOn} disabled={!shownUsable.length} onCheckedChange={(v) => toggle(shownUsable.map((p) => p.line.row), v === true)} aria-label="Include all shown rows" /></th>
                      <th className={cn(th, 'w-12')}>Row</th>
                      <th className={th}>On the sheet</th>
                      <th className={th}>{isMercon() ? 'Trip in Mercon' : 'Trip'}</th>
                      <th className={cn(th, 'w-28 text-right')}>Sheet price</th>
                      <th className={cn(th, 'w-64')}>Result</th>
                      <th className={cn(th, 'w-28 pr-5 text-right')}>Before VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => {
                      const l = p.line;
                      const tone: ChipTone = p.kind === 'blocked' ? 'negative' : p.kind === 'ask' ? 'warning' : p.kind === 'typed' ? 'info' : 'positive';
                      return (
                        <tr key={l.row} className={cn('[&>td]:border-b [&>td]:border-border/60', !p.included && 'text-muted-foreground')}>
                          <td className={cn(td, 'pl-5')}><Checkbox checked={p.included} disabled={p.kind === 'blocked'} onCheckedChange={(v) => toggle([l.row], v === true)} aria-label={`Include row ${l.row}`} /></td>
                          <td className={cn(td, 'tabular-nums text-muted-foreground')}>{l.row}</td>
                          <td className={cn(td, 'max-w-64')}>
                            <p className={cn('truncate', p.included && 'text-foreground')} title={l.description}>{l.description || l.ref || l.awb || '—'}</p>
                            <p className="truncate text-[11px] text-muted-foreground">{[l.ref, l.date && formatDate(l.date), l.plate, l.awb && `AWB ${l.awb}`].filter(Boolean).join(' · ')}</p>
                          </td>
                          <td className={cn(td, 'max-w-64')}>
                            {p.match.status === 'choose' ? (
                              <Select value={answers.trips[l.row] ?? ''} onValueChange={(v) => setAnswers((a) => ({ ...a, trips: { ...a.trips, [l.row]: v } }))}>
                                <SelectTrigger className="h-8 w-full text-xs" aria-label={`Trip for row ${l.row}`}><SelectValue placeholder={`Choose from ${plural(p.match.options.length, 'trip')}`} /></SelectTrigger>
                                <SelectContent>{p.match.options.map((o) => <SelectItem key={o.id} value={o.id} className="text-xs">{tripText(o)}</SelectItem>)}</SelectContent>
                              </Select>
                            ) : p.trip ? (
                              <>
                                <p className={cn('font-medium tabular-nums', p.included && 'text-foreground')}>{p.trip.ref_id}</p>
                                <p className="truncate text-[11px] text-muted-foreground">{[p.trip.route, p.trip.date && formatDate(p.trip.date)].filter(Boolean).join(' · ')}</p>
                              </>
                            ) : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className={cn(td, 'fin-num text-right')}>{l.amount === null ? '—' : formatMoney(l.amount)}{l.qty !== 1 && <span className="block text-[11px] text-muted-foreground">× {l.qty}</span>}</td>
                          <td className={td}>
                            {p.priceAsk && p.included
                              ? <PriceChoice row={p} value={answers.prices[l.row]} onChange={(v) => setAnswers((a) => ({ ...a, prices: { ...a.prices, [l.row]: v } }))} />
                              : <Chip tone={p.included || p.kind === 'blocked' ? tone : 'neutral'} size="sm" className="max-w-full"><span className="truncate" title={p.reason}>{p.included || p.kind === 'blocked' ? p.reason : 'Left out'}</span></Chip>}
                            {p.chargesNote && p.included && <p className={cn('mt-1 text-[11px]', TONE_CLASSES.warning.fg)}>{p.chargesNote}</p>}
                          </td>
                          <td className={cn(td, 'fin-num pr-5 text-right font-medium', p.included && 'text-foreground')}>{p.adds === null ? '—' : formatMoney(p.adds)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
              <div className="text-xs">
                <p className={cn('text-muted-foreground', askCustomer && 'hidden')}>
                  <span className="font-medium text-foreground">{adding.length}</span> of {plan.length} rows · <span className="fin-num text-sm font-semibold text-foreground">{cur()} {formatMoney(total)}</span> before VAT
                </p>
                <p className={cn('mt-0.5 flex items-center gap-1 text-[11px]', !customer || open_.length ? TONE_CLASSES.warning.fg : TONE_CLASSES.positive.fg)}>
                  {!plan.length ? null
                    : !customer ? 'Choose the customer first.'
                      : priceOpen ? `${plural(priceOpen, 'price')} still to decide.`
                        : open_.length ? `${plural(open_.length, 'row')} still need a trip. Choose one, or untick the row.`
                          : usable.length ? <><CheckCircle2 className="size-3" /> Ready</> : null}
                </p>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" className="h-9 text-xs" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
                <Button type="button" size="sm" className="h-9 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={busy || match.isFetching || !customer || !adding.length || open_.length > 0} onClick={() => apply.mutate()}>
                  {busy && <Loader2 className="size-3.5 animate-spin" />} {updating ? 'Update invoice' : `Add ${plural(adding.length, 'line')}`}
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
