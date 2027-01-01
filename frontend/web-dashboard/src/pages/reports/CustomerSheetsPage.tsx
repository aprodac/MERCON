/**
 * Customer sheets — a customer's trip sheet (one day or a month) and statement of account in
 * their own Excel layout, without going through the customer page. The daily sheet is the
 * monthly sheet's layout run for one day (#9843). Same panel as Customer → Excel exports.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Building2 } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Combobox } from '@/components/ui/combobox';
import CustomerExportsTab, { type ExportPeriod } from '@/components/customers/CustomerExportsTab';
import { customerService } from '@/services/customerService';
import { isMercon } from '@/lib/company';

const PERIODS: ExportPeriod[] = ['day', 'last_month', 'this_month', 'custom'];

export default function CustomerSheetsPage() {
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customer') ?? '';
  const period = (PERIODS.find((p) => p === params.get('period')) ?? 'last_month') as ExportPeriod;

  const { data: customers, isLoading } = useQuery({
    queryKey: ['customers-select'],
    queryFn: () => customerService.getAll({ per_page: 200, mode: 'lookup' }),
  });
  const options = useMemo(
    () => (customers?.data ?? []).map((c: any) => ({ value: c.id as string, label: c.name as string })),
    [customers],
  );
  const name = options.find((o) => o.value === customerId)?.label ?? '';

  const pick = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('customer', id);
    setParams(next, { replace: true });
  };

  return (
    <DashboardLayout active="Reports" title="Customer sheets" pageTitle="Customer sheets" pageSub="Daily or monthly trip sheet and statement, in the customer's own Excel layout">
      <div className="px-6 pb-10 space-y-4">
        <div className="bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm p-3 flex flex-wrap items-center gap-3">
          <span className="text-[10px] uppercase tracking-wider text-faint font-bold pl-1">Customer</span>
          <Combobox
            options={options}
            value={customerId}
            onChange={pick}
            placeholder={isLoading ? 'Loading customers…' : 'Pick a customer'}
            searchPlaceholder="Search customers…"
            emptyText="No customer matches."
            triggerClassName="h-9 w-[260px] text-xs font-bold text-ink rounded-xl px-3 border-black/[0.08]"
          />
        </div>

        {customerId && name ? (
          <div className="bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm overflow-hidden">
            <CustomerExportsTab key={`${customerId}-${period}`} customerId={customerId} customerName={name} initialPeriod={period} />
          </div>
        ) : (
          <div className="bg-white dark:bg-card rounded-2xl border border-dashed border-black/[0.1] p-10 text-center">
            <Building2 className="mx-auto size-8 text-faint" />
            <p className="mt-3 text-sm font-bold text-ink">Pick a customer to see their sheets</p>
            <p className="mt-1 text-xs text-subtle">Their uploaded Excel layouts show here with a Download for one day or a month. Customers without a layout get {isMercon() ? "Mercon's" : 'the'} standard sheet.</p>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
