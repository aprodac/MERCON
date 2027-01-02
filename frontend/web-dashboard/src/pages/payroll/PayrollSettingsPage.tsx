import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, Check, DoorOpen, FileCheck2, Hourglass, Landmark, TrendingDown, type LucideIcon } from 'lucide-react';
import { GOSI_TYPE_LABEL, type Account, type GosiRates } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import Btn from '@/components/ui/Btn';
import { Chip, type ChipTone } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsKit';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { fail } from '@/lib/payroll';
import { DaysOffPicker } from '@/components/payroll/DaysOffPicker';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { financeService } from '@/services/financeService';
import { payrollService, type PayrollAccountKey, type PayrollSettings } from '@/services/payrollService';

const NONE = '__none';
type Slot = { key: PayrollAccountKey; label: string; type: 'Expense' | 'Liability' | null; text: string; empty: string };
const GROUPS: { title: string; note: string; icon: LucideIcon; tone: ChipTone; slots: Slot[] }[] = [
  { title: 'Costs', note: 'Shown in Profit & Loss', icon: TrendingDown, tone: 'orange', slots: [
    { key: 'salaryExpenseAccountId', label: 'Salaries', type: 'Expense', text: 'What salaries cost.', empty: 'Not set' },
    { key: 'driverExpenseAccountId', label: 'Drivers’ salaries', type: 'Expense', text: 'Only if you want drivers on their own line.', empty: 'Same as Salaries' },
    { key: 'gosiExpenseAccountId', label: 'GOSI cost', type: 'Expense', text: 'The share of GOSI the company pays.', empty: 'Not set' },
    { key: 'deductionAccountId', label: 'Fines and other deductions', type: null, text: 'Where money taken off salaries goes. Left empty, it lowers the salary cost.', empty: 'Lowers the salary cost' },
  ] },
  { title: 'Owed until paid', note: 'Shown in the balance sheet', icon: Hourglass, tone: 'info', slots: [
    { key: 'salaryPayableAccountId', label: 'Salaries payable', type: 'Liability', text: 'Salaries approved but not paid yet.', empty: 'Not set' },
    { key: 'gosiPayableAccountId', label: 'GOSI payable', type: 'Liability', text: 'GOSI you still have to pay.', empty: 'Not set' },
  ] },
  { title: 'Leaving and unused leave', note: 'For the End of service page', icon: DoorOpen, tone: 'violet', slots: [
    { key: 'serviceExpenseAccountId', label: 'End of service cost', type: 'Expense', text: 'What leaving pay costs as it is earned.', empty: 'Not set' },
    { key: 'serviceProvisionAccountId', label: 'End of service set aside', type: 'Liability', text: 'Leaving pay earned so far.', empty: 'Not set' },
    { key: 'leaveProvisionAccountId', label: 'Unused leave set aside', type: 'Liability', text: 'Annual leave earned and not taken.', empty: 'Not set' },
  ] },
];
const SLOTS = GROUPS.flatMap((g) => g.slots);
const PATH: { icon: LucideIcon; tone: ChipTone; when: string; what: string; keys: [PayrollAccountKey, PayrollAccountKey] | null }[] = [
  { icon: FileCheck2, tone: 'info', when: 'You approve a month', what: 'The cost is booked and the salaries are owed', keys: ['salaryExpenseAccountId', 'salaryPayableAccountId'] },
  { icon: Landmark, tone: 'positive', when: 'You pay', what: 'The salaries are no longer owed and the bank goes down', keys: null },
  { icon: DoorOpen, tone: 'violet', when: 'You set aside for leaving', what: 'Leaving pay is a cost as it is earned, not on the last day', keys: ['serviceExpenseAccountId', 'serviceProvisionAccountId'] },
];
const RATE_KEYS = ['Expat', 'SaudiNew', 'SaudiOld'] as const;

type Rates = Record<keyof GosiRates, { employee: string; employer: string }>;
interface Form { rates: Rates; cap: string; basis: '30' | 'calendar'; hours: string; overtime: string; payDay: string; off: number[] }
const toForm = (s: PayrollSettings): Form => ({
  rates: Object.fromEntries(RATE_KEYS.map((k) => [k, { employee: String(s.gosi_rates[k].employee), employer: String(s.gosi_rates[k].employer) }])) as Rates,
  cap: String(s.gosi_wage_cap), basis: s.day_basis, hours: String(s.hours_per_day), overtime: String(s.overtime_percent), payDay: String(s.pay_day), off: s.weekly_off,
});

/** The ledger accounts payroll posts to, the GOSI rates, and how a day and an overtime hour are worked out. */
export default function PayrollSettingsPage() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['payroll', 'settings'], queryFn: payrollService.settings });
  const accounts = useQuery({ queryKey: ['accounts', 'all-active'], queryFn: () => financeService.getAccounts({ include_inactive: false }) });
  const banks = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts() });
  const s = q.data;
  const [picks, setPicks] = useState<Record<PayrollAccountKey, string | null> | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const savedPicks = s && (Object.fromEntries(SLOTS.map(({ key }) => [key, s[key]])) as Record<PayrollAccountKey, string | null>);
  const picksKey = JSON.stringify(savedPicks);
  const formKey = JSON.stringify(s && toForm(s));
  useEffect(() => { if (picksKey) setPicks(JSON.parse(picksKey)); }, [picksKey]);
  useEffect(() => { if (formKey) setForm(JSON.parse(formKey)); }, [formKey]);

  const bankIds = new Set(((banks.data?.data ?? []) as any[]).map((b) => b.accountId));
  const all = ((accounts.data?.data ?? []) as Account[]).filter((a) => a.is_postable && !bankIds.has(a.id));
  const done = (r: PayrollSettings, text: string) => { queryClient.setQueryData(['payroll', 'settings'], r); queryClient.invalidateQueries({ queryKey: ['payroll'] }); toast.success(text); };
  const save = useMutation({ mutationFn: payrollService.saveSettings, onSuccess: (r) => done(r, 'Payroll settings saved'), onError: fail });
  const setUp = useMutation({
    mutationFn: payrollService.setUpAccounts,
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      done(r.settings, r.done.map((d) => `${d.account} ${d.created ? 'added' : 'chosen'}`).join(', ') || 'Everything was set already');
    },
    onError: fail,
  });
  const missing = picks ? SLOTS.filter((x) => x.empty === 'Not set' && !picks[x.key]).length : 0;
  const name = (k: PayrollAccountKey) => all.find((a) => a.id === picks?.[k])?.name ?? SLOTS.find((x) => x.key === k)!.label;
  const num = (v: string) => Number(v) || 0;
  const field = (id: keyof Form & ('cap' | 'hours' | 'overtime' | 'payDay'), unit: string, max: number) => (
    <span className="flex items-center gap-2">
      <Input id={`pr-${id}`} type="number" min={0} max={max} step="any" value={form![id]} onChange={(e) => setForm((f) => f && { ...f, [id]: e.target.value })} className="fin-num h-9 w-28 text-right text-sm" />
      <span className="w-14 text-xs text-muted-foreground">{unit}</span>
    </span>
  );

  return (
    <DashboardLayout active="payroll" title="Payroll settings">
      <div className="mx-auto text-foreground w-full max-w-5xl space-y-4 p-4">
        {!s || !form || !picks ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48 w-full rounded-2xl" />) : (
          <>
            <section className="rounded-2xl border bg-card p-5 shadow-xs">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-semibold text-foreground">What payroll does in your books</h2>
                <Chip tone={missing ? 'warning' : 'positive'} icon={missing ? AlertTriangle : Check}>{missing ? `${missing} accounts missing` : 'All accounts chosen'}</Chip>
                <span className="flex-1" />
                {missing > 0 && <Btn label="Set up the accounts for me" size="sm" isLoading={setUp.isPending} onClick={() => setUp.mutate()} />}
              </div>
              <ol className="mt-4 grid gap-3 md:grid-cols-3">
                {PATH.map((p, i) => (
                  <li key={p.when} className="relative flex flex-col gap-2 rounded-xl border bg-muted/30 p-3.5 text-xs">
                    <span className="flex items-center gap-2"><span className={cn('flex size-8 items-center justify-center rounded-lg border', TONE_CLASSES[p.tone].bg, TONE_CLASSES[p.tone].fg, TONE_CLASSES[p.tone].border)}><p.icon className="size-4" /></span><span className="font-semibold text-foreground">{p.when}</span></span>
                    <span className="text-[11px] text-muted-foreground">{p.what}</span>
                    <span className="mt-auto space-y-1 rounded-lg bg-card p-2 text-[11px]">
                      <span className="flex items-center gap-1.5"><span className="w-9 shrink-0 text-muted-foreground">Debit</span><span className="truncate">{p.keys ? name(p.keys[0]) : name('salaryPayableAccountId')}</span></span>
                      <span className="flex items-center gap-1.5"><span className="w-9 shrink-0 text-muted-foreground">Credit</span><span className="truncate">{p.keys ? name(p.keys[1]) : 'The bank or cash you pay from'}</span></span>
                    </span>
                    {i < 1 && <ArrowRight className="absolute -right-2.5 top-1/2 z-10 size-4 rounded-full bg-card text-muted-foreground max-md:hidden" />}
                  </li>
                ))}
              </ol>
              {missing > 0 && <p className="mt-3 text-xs text-muted-foreground">The button picks accounts already in your chart of accounts and adds the ones missing.</p>}
            </section>
            <SettingsSection title="Ledger accounts" description="A change counts from the next month you approve." action={<Btn label="Save accounts" size="sm" disabled={JSON.stringify(picks) === picksKey} isLoading={save.isPending} onClick={() => save.mutate(picks)} />}>
              <div className="gap-x-8 pb-1 lg:columns-2">
                {GROUPS.map((g) => (
                  <div key={g.title} className="break-inside-avoid space-y-3 pb-5">
                    <p className="flex items-center gap-2 border-b pb-2 text-xs"><g.icon className={cn('size-4', TONE_CLASSES[g.tone].fg)} /><span className="font-semibold text-foreground">{g.title}</span><span className="text-[11px] text-muted-foreground">{g.note}</span></p>
                    {g.slots.map(({ key, label, type, text, empty }) => {
                      const chosen = all.find((a) => a.id === picks[key]);
                      return (
                        <div key={key} className="space-y-1">
                          <label htmlFor={key} className="flex items-center gap-1.5 text-xs font-medium">{label}{!chosen && empty === 'Not set' && <span className={cn('text-[11px] font-normal', TONE_CLASSES.warning.fg)}>not set</span>}</label>
                          <Select value={picks[key] ?? NONE} disabled={!accounts.isSuccess} onValueChange={(v) => v && setPicks((p) => p && { ...p, [key]: v === NONE ? null : v })}>
                            <SelectTrigger id={key} className="h-9 w-full text-xs"><SelectValue>{chosen ? `${chosen.account_code} ${chosen.name}` : empty}</SelectValue></SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>{empty}</SelectItem>
                              {all.filter((a) => !type || a.account_type === type).map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} {a.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground">{text}</p>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </SettingsSection>

            <SettingsSection
              title="Rates and rules" description="Used for every month that is not approved yet. Ask your accountant to confirm the GOSI rates."
              action={
                <Btn label="Save rules" size="sm" disabled={JSON.stringify(form) === formKey} isLoading={save.isPending}
                  onClick={() => save.mutate({
                    gosi_rates: Object.fromEntries(RATE_KEYS.map((k) => [k, { employee: num(form.rates[k].employee), employer: num(form.rates[k].employer) }])) as unknown as GosiRates,
                    gosi_wage_cap: num(form.cap), day_basis: form.basis, hours_per_day: num(form.hours), overtime_percent: num(form.overtime), pay_day: num(form.payDay), weekly_off: form.off,
                  })}
                />
              }
            >
              <div className="overflow-x-auto pb-4">
                <table className="w-full min-w-[480px] text-xs">
                  <thead className="text-[11px] text-muted-foreground"><tr className="text-left"><th className="py-1.5 font-medium">GOSI, % of basic + housing</th><th className="w-36 py-1.5 text-right font-medium">Taken from salary</th><th className="w-36 py-1.5 text-right font-medium">Paid by the company</th></tr></thead>
                  <tbody>
                    {RATE_KEYS.map((k) => (
                      <tr key={k} className="border-t border-border/60">
                        <td className="py-1.5 pr-3 text-sm">{GOSI_TYPE_LABEL[k]}</td>
                        {(['employee', 'employer'] as const).map((side) => (
                          <td key={side} className="py-1.5 text-right">
                            <Input type="number" min={0} max={100} step="any" value={form.rates[k][side]} aria-label={`${GOSI_TYPE_LABEL[k]}, ${side === 'employee' ? 'taken from salary' : 'paid by the company'}`} onChange={(e) => setForm((f) => f && { ...f, rates: { ...f.rates, [k]: { ...f.rates[k], [side]: e.target.value } } })} className="fin-num ml-auto h-8 w-24 text-right text-sm" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <SettingsRow label="Highest wage GOSI counts" htmlFor="pr-cap" description="No GOSI on the part above it. 0 means no limit.">{field('cap', cur(), 10_000_000)}</SettingsRow>
              <SettingsRow label="One day’s pay" description="Used for part months and days absent.">
                <SegmentedControl aria-label="One day’s pay" value={form.basis} onChange={(v) => setForm((f) => f && { ...f, basis: v })} options={[{ value: '30', label: 'Month ÷ 30' }, { value: 'calendar', label: 'Month ÷ its days' }]} />
              </SettingsRow>
              <SettingsRow label="Working hours a day" htmlFor="pr-hours" description="Used to work out one overtime hour.">{field('hours', 'hours', 24)}</SettingsRow>
              <SettingsRow label="Overtime extra" htmlFor="pr-overtime" description="An overtime hour is one hour’s full pay plus this part of the basic hour.">{field('overtime', '%', 300)}</SettingsRow>
              <SettingsRow label="Pay day" htmlFor="pr-payDay" description="Day of the month salaries are due. 0 means the last day.">{field('payDay', 'of month', 31)}</SettingsRow>
              <SettingsRow label="Weekly day off" description="Shown grey on the attendance sheet. One person can have another day, under Leave left."><DaysOffPicker label="Weekly day off" value={form.off} onChange={(off) => setForm((f) => f && { ...f, off })} /></SettingsRow>
            </SettingsSection>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
