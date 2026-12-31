import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Building2, ChevronDown, Landmark, Truck, User, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { toast } from 'sonner';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { MoneyText } from '@/components/finance/kit';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import {
  AdvanceFormStatus,
  AdvancePostPreview,
  advanceBlockers,
  defaultAdvanceAccountId,
} from '@/components/finance/advances/AdvanceReadiness';
import { DirectionChip } from '@/lib/finance/chips';
import { cn } from '@/lib/utils';
import { financeService } from '@/services/financeService';
import { customerService } from '@/services/customerService';
import { thirdPartyService } from '@/services/thirdPartyService';
import { driverService } from '@/services/driverService';
import { settingsService } from '@/services/settingsService';
import type { Account, AccountingPeriod, AdvanceDirection, AdvancePartyType, BankAccount } from '@mercon/shared-types';
import { appCurrency, cur } from '@/lib/currency';

interface AdvanceKind {
  /** The `?type=` value. */
  param: string;
  label: string;
  hint: string;
  /** Who the money is from or to. */
  party: string;
  direction: AdvanceDirection;
  icon: LucideIcon;
  tint: string;
}

// The engine only allows these three combinations, so the direction follows from the kind.
const KINDS: Record<AdvancePartyType, AdvanceKind> = {
  Customer: {
    param: 'customer', label: 'Customer advance', hint: 'Money a customer paid you before the invoice.',
    party: 'customer', direction: 'Received', icon: Building2,
    tint: 'bg-chip-info-bg text-chip-info-fg border-chip-info-border',
  },
  Provider: {
    param: 'provider', label: 'Supplier advance', hint: 'Money you pay a supplier before their bill.',
    party: 'supplier', direction: 'Paid', icon: Truck,
    tint: 'bg-chip-violet-bg text-chip-violet-fg border-chip-violet-border',
  },
  Employee: {
    param: 'employee', label: 'Employee advance', hint: 'Salary or trip money a driver gets early.',
    party: 'driver', direction: 'Paid', icon: User,
    tint: 'bg-chip-teal-bg text-chip-teal-fg border-chip-teal-border',
  },
};
const KIND_ORDER: AdvancePartyType[] = ['Customer', 'Provider', 'Employee'];

const kindFromParam = (param: string | null): AdvancePartyType =>
  KIND_ORDER.find((k) => KINDS[k].param === param?.toLowerCase()) ?? 'Customer';

function KindIcon({ kind, className }: { kind: AdvanceKind; className?: string }) {
  const Icon = kind.icon;
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl border', kind.tint, className)}>
      <Icon className="size-4" />
    </span>
  );
}

export default function AdvanceEditorPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // The URL holds the kind: it was already chosen on the way here.
  const partyType = kindFromParam(searchParams.get('type'));
  const kind = KINDS[partyType];
  const { direction } = kind;

  // Kept with its kind, so a customer can never be left selected on a supplier advance.
  const [party, setParty] = useState({ type: partyType, id: searchParams.get('party_id') || '' });
  const partyId = party.type === partyType ? party.id : '';

  const [amountText, setAmountText] = useState('');
  const amount = Number(amountText) || 0;
  const [advanceDate, setAdvanceDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [chosenAccountId, setChosenAccountId] = useState('');
  const [memo, setMemo] = useState('');
  const [apiError, setApiError] = useState<string | null>(null);

  const changeKind = (next: string) => {
    setApiError(null);
    setSearchParams({ type: KINDS[next as AdvancePartyType].param }, { replace: true });
  };

  const bankAccountsQuery = useQuery({
    queryKey: ['bankAccounts'],
    queryFn: () => financeService.getBankAccounts(),
  });
  const bankAccounts: BankAccount[] = bankAccountsQuery.data?.data || [];
  const accountId = chosenAccountId || bankAccounts[0]?.accountId || '';

  const { data: accountsRes } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => financeService.getAccounts(),
  });
  const accounts: Account[] = accountsRes?.data || [];

  const periodsQuery = useQuery({
    queryKey: ['accounting-periods'],
    queryFn: () => financeService.getAccountingPeriods(),
  });
  const periods: AccountingPeriod[] = periodsQuery.data?.data || [];

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsService.get(),
  });
  const advanceAccountId = defaultAdvanceAccountId(settingsQuery.data, partyType);

  const { data: customersRes } = useQuery({
    queryKey: ['customers', 'lookup'],
    queryFn: () => customerService.getAll({ mode: 'lookup' }),
    enabled: partyType === 'Customer',
  });
  const { data: providersRes } = useQuery({
    queryKey: ['thirdPartyProviders'],
    queryFn: () => thirdPartyService.getAll(),
    enabled: partyType === 'Provider',
  });
  const { data: driversRes } = useQuery({
    queryKey: ['drivers', 'lookup'],
    queryFn: () => driverService.getAll({ mode: 'lookup' }),
    enabled: partyType === 'Employee',
  });

  const partyOptions = useMemo(() => {
    let people: { id: string; name: string }[];
    if (partyType === 'Customer') people = customersRes?.data || [];
    else if (partyType === 'Provider') people = (providersRes as any)?.data?.data || (providersRes as any)?.data || [];
    else {
      people = ((driversRes as any)?.data || []).map((d: any) => ({
        id: d.id,
        name: `${d.first_name || ''} ${d.last_name || ''}`.trim() || 'Driver',
      }));
    }
    return [
      { value: '', label: 'General / not linked' },
      ...people.map((p) => ({
        value: p.id,
        label: p.name,
        icon: (
          <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold', KINDS[partyType].tint)}>
            {p.name.slice(0, 2).toUpperCase()}
          </span>
        ),
      })),
    ];
  }, [partyType, customersRes, providersRes, driversRes]);

  const accountOptions = bankAccounts.map((b) => {
    const ledger = accounts.find((a) => a.id === b.accountId);
    const name = b.bank_name || ledger?.name || (b.is_cash ? 'Cash' : 'Bank account');
    const detail = [b.account_number && `•••• ${b.account_number.slice(-4)}`, ledger?.account_code].filter(Boolean).join(' · ');
    const Icon = b.is_cash ? Wallet : Landmark;
    return {
      value: b.accountId,
      label: detail ? `${name} (${detail})` : name,
      icon: <Icon className="size-4 shrink-0 text-muted-foreground" />,
    };
  });

  // What the chosen party already owes / is owed
  const { data: customerInvoicesRes } = useQuery({
    queryKey: ['invoices', 'unpaid', partyId],
    queryFn: () => financeService.getInvoices({ customer_id: partyId, status: 'unpaid' as any }),
    enabled: partyType === 'Customer' && Boolean(partyId),
  });
  const { data: providerBillsRes } = useQuery({
    queryKey: ['bills', 'unpaid', partyId],
    queryFn: () => financeService.getBills({ provider_id: partyId, status: 'unpaid' as any }),
    enabled: partyType === 'Provider' && Boolean(partyId),
  });
  const openDocs: any[] | undefined = !partyId || partyType === 'Employee'
    ? undefined
    : (partyType === 'Customer' ? customerInvoicesRes : providerBillsRes)?.data;

  const createMutation = useMutation({
    mutationFn: financeService.createAdvance,
    onError: (err: any) => {
      const msg = err?.response?.data?.error || err?.message || 'Failed to create advance';
      setApiError(msg);
      toast.error(msg);
    },
  });

  const loaded = bankAccountsQuery.isSuccess && periodsQuery.isSuccess && settingsQuery.isSuccess;
  const loadFailed = bankAccountsQuery.isError || periodsQuery.isError || settingsQuery.isError;
  const blockers = loaded
    ? advanceBlockers({ partyLabel: kind.party, advanceDate, advanceAccountId, bankAccounts, periods })
    : [];
  const missing = [amount <= 0 && 'the amount', !advanceDate && 'the date'].filter(Boolean) as string[];
  const canSave = loaded && blockers.length === 0 && missing.length === 0 && Boolean(accountId) && !createMutation.isPending;

  const handleSave = (thenApply: boolean) => {
    if (!canSave) return;
    setApiError(null);
    createMutation.mutate(
      {
        party_type: partyType,
        party_id: partyId || null,
        direction,
        amount,
        advance_date: advanceDate,
        accountId,
        memo,
        currency: appCurrency(),
      },
      {
        onSuccess: (res) => {
          toast.success('Advance created successfully');
          queryClient.invalidateQueries({ queryKey: ['advances'] });
          const id = res.data?.id;
          navigate(id ? `/finance/advances/${id}${thenApply ? '?apply=true' : ''}` : '/finance/advances');
        },
      },
    );
  };

  return (
    <DashboardLayout active="finance" backTo="/finance/advances" backLabel="Advances" title="New Advance">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col items-start gap-4 px-4 pb-6 sm:px-6 lg:flex-row">
        <form
          className="w-full min-w-0 flex-1 rounded-2xl border border-border bg-card shadow-xs"
          onSubmit={(e) => { e.preventDefault(); handleSave(false); }}
        >
          {/* Kind: already chosen, changeable from here */}
          <div className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
            <KindIcon kind={kind} />
            <div className="min-w-0 flex-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`${kind.label}. Change the kind of advance`}
                    className="-ml-2 h-7 gap-1.5 rounded-lg px-2 text-sm font-bold text-foreground"
                  >
                    {kind.label}
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand">
                      Change <ChevronDown className="size-3" />
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[300px] max-w-[calc(100vw-2rem)]">
                  <DropdownMenuRadioGroup value={partyType} onValueChange={changeKind}>
                    {KIND_ORDER.map((k) => (
                      <DropdownMenuRadioItem key={k} value={k} className="gap-2.5 py-2">
                        <KindIcon kind={KINDS[k]} className="size-8" />
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-foreground">{KINDS[k].label}</span>
                          <span className="block text-[11px] leading-snug text-muted-foreground">{KINDS[k].hint}</span>
                        </span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <p className="text-xs text-muted-foreground">{kind.hint}</p>
            </div>
            <DirectionChip direction={direction === 'Received' ? 'In' : 'Out'} className="shrink-0" />
          </div>

          <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 p-4 sm:grid-cols-2 sm:p-5">
            <div className="space-y-1.5">
              <Label htmlFor="advance-party" className="block text-xs font-semibold capitalize">{kind.party}</Label>
              <Combobox
                id="advance-party"
                options={partyOptions}
                value={partyId}
                onChange={(id) => setParty({ type: partyType, id })}
                placeholder={`Choose the ${kind.party}`}
                searchPlaceholder={`Search ${kind.party}s...`}
                emptyText={`No ${kind.party} found.`}
              />
              {openDocs && (
                <p className="text-[11px] text-muted-foreground">
                  {openDocs.length === 0 ? (
                    <>No open {partyType === 'Customer' ? 'invoices' : 'bills'}</>
                  ) : (
                    <>
                      {openDocs.length} open {partyType === 'Customer' ? 'invoice' : 'bill'}{openDocs.length === 1 ? '' : 's'} · due{' '}
                      <MoneyText
                        value={openDocs.reduce((sum, d) => sum + Number(d.balance_due || 0), 0)}
                        className="font-semibold text-foreground"
                      />
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="advance-amount" className="text-xs font-semibold">Amount</Label>
              <div className="relative">
                <span className="fin-num pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                  {cur()}
                </span>
                <Input
                  id="advance-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  className="fin-num h-10 rounded-xl pl-14 text-base font-bold focus-visible:ring-[#FA634E]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="advance-account" className="text-xs font-semibold">
                {direction === 'Received' ? 'Deposit to' : 'Paid from'}
              </Label>
              <Combobox
                id="advance-account"
                options={accountOptions}
                value={accountId}
                onChange={setChosenAccountId}
                placeholder="Choose a bank or cash account"
                searchPlaceholder="Search accounts..."
                emptyText="No bank or cash account found."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="advance-date" className="text-xs font-semibold">Date</Label>
              <DatePicker
                id="advance-date"
                value={advanceDate}
                onChange={(_, value) => setAdvanceDate(value)}
                clearable={false}
                buttonClassName="h-10"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="advance-memo" className="text-xs font-semibold">
                Note <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="advance-memo"
                placeholder="Reference, payment terms..."
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                className="h-10 rounded-xl text-xs focus-visible:ring-[#FA634E]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="min-w-0">
              {loaded || apiError ? (
                <AdvanceFormStatus blockers={blockers} missing={missing} apiError={apiError} />
              ) : loadFailed ? (
                <AdvanceFormStatus blockers={[]} missing={[]} apiError="Could not load the accounts. Refresh the page." />
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => navigate('/finance/advances')}>
                Cancel
              </Button>
              {/* An advance can only be used on its own party's invoices or bills. */}
              {partyType !== 'Employee' && partyId && (
                <Button type="button" variant="outline" onClick={() => handleSave(true)} disabled={!canSave} className="font-semibold">
                  Save & apply credits
                </Button>
              )}
              <Button type="submit" disabled={!canSave} className="bg-[#FA634E] font-semibold text-white hover:bg-[#E54D38]">
                {createMutation.isPending ? 'Saving...' : 'Save advance'}
              </Button>
            </div>
          </div>
        </form>

        <div className="w-full shrink-0 lg:w-[320px]">
          <AdvancePostPreview
            direction={direction}
            amount={amount}
            bankAccount={accounts.find((a) => a.id === accountId)}
            advanceAccount={accounts.find((a) => a.id === advanceAccountId)}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
