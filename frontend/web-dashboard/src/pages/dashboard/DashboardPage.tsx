import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, ChevronDown, FileText, Inbox, Receipt, Truck, Users } from 'lucide-react';

import FirstSteps from '@/components/learning/FirstSteps';
import DashboardLayout from '@/components/layout/DashboardLayout';
import OperatorInbox, { type InboxTab } from '@/components/dashboard/inbox/OperatorInbox';
import HomeKpiCards from '@/components/dashboard/HomeKpiCards';
import MonthlyExtraCard from '@/components/dashboard/MonthlyExtraCard';
import FleetCommandMap from '@/components/maps/live/FleetCommandMap';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { authStore } from '@/store/authStore';
import { tripService } from '@/services/tripService';
import { useDeploymentTimezone } from '@/lib/datetime';
import { companyShort } from '@/lib/company';

/** "Good evening" by the hour in the deployment timezone. */
function greetingIn(tz: string): string {
  let hour = new Date().getHours();
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  } catch {
    // keep the browser's hour
  }
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function dateIn(tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

/**
 * Home, laid out like the operator app's Home (owner, 16 Dec: "show the KPI cards from the operator
 * app on the web home, and change the active fleet to the Monthly & Extra component"):
 *   1. Greeting + quick actions.
 *   2. Live fleet map  |  the four KPI cards (Check timestamp · Photos to send · Delayed ·
 *      Expiring documents) and an Inbox line for alerts and phones.
 *   3. Monthly & Extra — today's monthly sets per customer and today's extra trips.
 * The operator inbox (driver updates to send, documents, alerts, phones) opens as a side panel
 * from the cards. The old "Active Transit Fleet" ledger / board lives on /trips.
 */
export default function DashboardPage() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const [mapFocus, setMapFocus] = useState<{ tripId: string; nonce: number } | null>(null);
  const [inbox, setInbox] = useState<{ open: boolean; tab: InboxTab; nonce: number }>({ open: false, tab: 'updates', nonce: 0 });

  const user = authStore.getUser();
  const userName = user?.name ? user.name.split(' ')[0] : companyShort();

  // The inbox's "no driver or truck" alerts read the trip list.
  const { data: tripsRes } = useQuery({
    queryKey: ['dashboard-trips'],
    queryFn: () => tripService.getAll({ per_page: 200 }),
    refetchInterval: 30_000,
  });
  const trips = tripsRes?.data ?? [];

  const openInbox = (tab: InboxTab) => setInbox((s) => ({ open: true, tab, nonce: s.nonce + 1 }));
  const focusTrip = (tripId: string) => {
    setInbox((s) => ({ ...s, open: false }));
    setMapFocus((f) => ({ tripId, nonce: (f?.nonce ?? 0) + 1 }));
    document.getElementById('dashboard-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <TooltipProvider>
      <DashboardLayout active="Dashboard" title="Dashboard" hideBackButton>
        <div className="flex h-full animate-fade-in flex-col gap-4 px-4 pb-6 sm:px-6 lg:px-8">

          {/* ── Greeting + actions ───────────────────────────────────────── */}
          <div className="flex flex-col justify-between gap-3 pt-1 md:flex-row md:items-center">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                <Activity className="size-5" strokeWidth={2.3} />
              </span>
              <div>
                <h1 className="text-[19px] font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                  {greetingIn(tz)}, {userName}
                </h1>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{dateIn(tz)}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openInbox('updates')}
                className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Inbox className="size-3.5 text-violet-600" /> Inbox
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/documents')}
                className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <FileText className="size-3.5 text-slate-500" /> Add Document
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 gap-1 rounded-xl border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  >
                    More <ChevronDown className="size-3 text-slate-400" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="z-50 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <DropdownMenuLabel className="px-2 py-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase">Quick Workflows</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => navigate('/vehicles/new')} className="cursor-pointer rounded-md px-2 py-1.5 text-xs font-semibold">
                    <Truck className="mr-2 size-3.5 text-blue-600" /> Register Vehicle
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate('/drivers/new')} className="cursor-pointer rounded-md px-2 py-1.5 text-xs font-semibold">
                    <Users className="mr-2 size-3.5 text-emerald-600" /> Onboard Driver
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="my-1 bg-slate-200/50 dark:bg-slate-800" />
                  <DropdownMenuItem onClick={() => navigate('/quotations/new')} className="cursor-pointer rounded-md px-2 py-1.5 text-xs font-semibold">
                    <FileText className="mr-2 size-3.5 text-brand" /> Create Rate Card
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate('/invoices/new')} className="cursor-pointer rounded-md px-2 py-1.5 text-xs font-semibold">
                    <Receipt className="mr-2 size-3.5 text-purple-600" /> Generate Invoice
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                onClick={() => navigate('/trips/new')}
                className="h-9 gap-1.5 rounded-xl bg-brand px-4 text-xs font-extrabold text-white shadow-sm transition-all hover:bg-brand-hover active:scale-[0.97]"
              >
                New Trip
              </Button>
            </div>
          </div>

          <FirstSteps canHide />

          {/* ── Live map | KPI cards ─────────────────────────────────────── */}
          <div className="flex flex-col items-stretch gap-4 lg:flex-row">
            <div id="dashboard-map" className="h-[400px] min-w-0 shrink-0 lg:flex-1 lg:shrink overflow-hidden rounded-[22px] border border-black/[0.06] shadow-sm dark:border-white/10">
              <FleetCommandMap focusTripId={mapFocus?.tripId} focusNonce={mapFocus?.nonce} />
            </div>
            <div className="w-full shrink-0 lg:h-[400px] lg:w-[40%] xl:w-[36%]">
              <HomeKpiCards trips={trips} onOpenInbox={openInbox} />
            </div>
          </div>

          {/* ── Monthly & Extra ──────────────────────────────────────────── */}
          <MonthlyExtraCard />
        </div>

        {/* ── Inbox panel: driver updates, documents, alerts, phones ──────── */}
        <Sheet open={inbox.open} onOpenChange={(open) => setInbox((s) => ({ ...s, open }))}>
          <SheetContent side="right" className="flex w-full flex-col gap-3 p-4 sm:max-w-[520px]">
            <SheetHeader className="pr-10">
              <SheetTitle className="flex items-center gap-2 text-base font-extrabold">
                <Inbox className="size-4 text-violet-600" /> Inbox
              </SheetTitle>
              <SheetDescription className="text-xs">Driver updates to send, expiring documents, alerts and phones.</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1">
              <OperatorInbox trips={trips} openTab={inbox.tab} tabNonce={inbox.nonce} onFocusTrip={focusTrip} />
            </div>
          </SheetContent>
        </Sheet>
      </DashboardLayout>
    </TooltipProvider>
  );
}
