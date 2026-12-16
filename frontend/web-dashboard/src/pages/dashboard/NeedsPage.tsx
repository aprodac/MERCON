import { useNavigate, useParams, Navigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { KpiTile, useHomeKpis, type KpiId } from '@/components/dashboard/HomeKpiCards';
import PhotosToSend from '@/components/dashboard/needs/PhotosToSend';
import DelayedTrips from '@/components/dashboard/needs/DelayedTrips';
import ExpiringDocuments from '@/components/dashboard/needs/ExpiringDocuments';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type PageKind = Exclude<KpiId, 'check'>;
const KINDS: PageKind[] = ['photos', 'delayed', 'documents'];

const SUB: Record<PageKind, string> = {
  photos: 'Driver photos and videos none of which has gone to the customer yet — last 3 days',
  delayed: 'Trucks the live map marks late on their trip right now',
  documents: 'Documents that have expired or expire within 30 days',
};

/**
 * What a Home KPI card opens (/home/photos · /home/delayed · /home/documents), the web twin of the
 * operator app's "needs action" screen. The four cards stay on top as a switcher, the open one
 * ringed in its colour; Check timestamp keeps its own page (/trips/check-timestamp).
 */
export default function NeedsPage() {
  const navigate = useNavigate();
  const { kind } = useParams<{ kind: string }>();
  const { cards } = useHomeKpis();

  if (!KINDS.includes(kind as PageKind)) return <Navigate to="/" replace />;
  const k = kind as PageKind;
  const card = cards.find((c) => c.id === k);

  return (
    <TooltipProvider>
      <DashboardLayout active="Dashboard" title={card?.label ?? 'Home'} hideBackButton>
        <div className="flex animate-fade-in flex-col gap-5 px-4 pb-8 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <ArrowLeft className="size-3.5" /> Home
            </button>
            <p className="min-w-0 truncate text-sm text-slate-500 dark:text-slate-400">{SUB[k]}</p>
          </div>

          {/* The four cards as a switcher. */}
          <div className={cn('grid grid-cols-2 gap-3', cards.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
            {cards.map((c) => <KpiTile key={c.id} card={c} compact selected={c.id === k} onClick={() => navigate(c.to)} />)}
          </div>

          {k === 'photos' && <PhotosToSend />}
          {k === 'delayed' && <DelayedTrips />}
          {k === 'documents' && <ExpiringDocuments />}
        </div>
      </DashboardLayout>
    </TooltipProvider>
  );
}
