import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, Building2, CalendarClock, CalendarRange, CircleCheckBig, FileWarning, Route, Truck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import UploadDocumentModal from '@/components/ui/UploadDocumentModal';
import { cn } from '@/lib/utils';
import { whatsAppLink } from '@/lib/share';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { operatorInboxService, type ExpiryItem } from '@/services/operatorInboxService';
import type { DocType } from '@/services/documentService';
import { expiryBucket, expiryPhrase, reminderText, type ExpiryBucket } from '../inbox/inboxText';
import { Empty, Segmented, SearchBox } from './parts';

type Entity = ExpiryItem['entity_type'];
type EntityFilter = 'all' | 'Vehicle' | 'Driver' | 'other';

/** The three urgency buckets as big clickable stat cards. */
const BUCKETS: { id: ExpiryBucket; label: string; icon: typeof AlertOctagon; card: string; on: string; num: string; pill: string }[] = [
  { id: 'expired', label: 'Expired', icon: AlertOctagon, card: 'bg-rose-50 dark:bg-rose-950/30', on: 'ring-rose-500', num: 'text-rose-600 dark:text-rose-400', pill: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  { id: 'week', label: 'Next 7 days', icon: CalendarClock, card: 'bg-amber-50 dark:bg-amber-950/30', on: 'ring-amber-500', num: 'text-amber-600 dark:text-amber-400', pill: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  { id: 'month', label: 'Next 30 days', icon: CalendarRange, card: 'bg-slate-100/70 dark:bg-slate-800/60', on: 'ring-slate-500', num: 'text-slate-700 dark:text-slate-200', pill: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
];

const ENTITY_ICON: Record<Entity, typeof Truck> = { Vehicle: Truck, Driver: UserRound, Customer: Building2, Company: Building2, Other: FileWarning };
const ENTITY_LINK: Partial<Record<Entity, (id: string) => string>> = {
  Vehicle: (id) => `/vehicles/${id}`,
  Driver: (id) => `/drivers/${id}`,
  Customer: (id) => `/customers/${id}`,
};

/**
 * Expiring documents (Home → the amber card): everything expired or expiring within 30 days, worst
 * first. Three stat cards filter by urgency; trucks / drivers / others and a search narrow it more.
 * Each row: whose document, which one, the date and how far off, on a trip right now, and Remind
 * (WhatsApp to the holder) / Renew (upload the new one) — the same actions as the inbox.
 */
export default function ExpiringDocuments() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['operator-inbox', 'document-expiries'], queryFn: operatorInboxService.getDocumentExpiries, refetchInterval: 5 * 60_000 });
  const [bucket, setBucket] = useState<ExpiryBucket | null>(null);
  const [entity, setEntity] = useState<EntityFilter>('all');
  const [search, setSearch] = useState('');
  const [renewing, setRenewing] = useState<ExpiryItem | null>(null);

  const items = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.days - b.days), [q.data]);
  const byEntity = (e: ExpiryItem) => entity === 'all' || (entity === 'other' ? e.entity_type !== 'Vehicle' && e.entity_type !== 'Driver' : e.entity_type === entity);
  const needle = search.trim().toLowerCase();
  const list = items.filter((e) => byEntity(e) && (!bucket || expiryBucket(e) === bucket)
    && (!needle || [e.entity_name, e.label, e.contact?.name, e.on_trip_ref].some((v) => v?.toLowerCase().includes(needle))));

  const count = (f: (e: ExpiryItem) => boolean) => items.filter(f).length;

  if (q.isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[84px] rounded-2xl" />)}</div>
        <Skeleton className="h-[320px] rounded-2xl" />
      </div>
    );
  }
  if (items.length === 0) return <Empty icon={CircleCheckBig} title="Nothing expires soon" text="No document expires in the next 30 days." />;

  return (
    <section className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {BUCKETS.map((b) => {
          const n = count((e) => byEntity(e) && expiryBucket(e) === b.id);
          const on = bucket === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setBucket((x) => (x === b.id ? null : b.id))}
              aria-pressed={on}
              className={cn('flex items-center gap-3 rounded-2xl p-4 text-left ring-1 ring-black/[0.04] transition-all hover:-translate-y-0.5 hover:shadow-sm dark:ring-white/5', b.card, on && cn('ring-2', b.on))}
            >
              <span className={cn('flex size-10 items-center justify-center rounded-xl bg-white/80 dark:bg-slate-900/60', b.num)}><b.icon className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">{b.label}</span>
                <span className={cn('block text-[28px] leading-tight font-extrabold tabular-nums', b.num)}>{n}</span>
              </span>
              {on && <span className="text-[11px] font-bold text-slate-500">Showing ✕</span>}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={entity}
          onChange={setEntity}
          options={[
            { value: 'all', label: 'All', count: items.length },
            { value: 'Vehicle', label: 'Trucks', count: count((e) => e.entity_type === 'Vehicle') },
            { value: 'Driver', label: 'Drivers', count: count((e) => e.entity_type === 'Driver') },
            { value: 'other', label: 'Company & others', count: count((e) => e.entity_type !== 'Vehicle' && e.entity_type !== 'Driver') },
          ]}
        />
        <SearchBox value={search} onChange={setSearch} placeholder="Plate, name, document…" className="ml-auto" />
      </div>

      {list.length === 0 ? (
        <Empty icon={CircleCheckBig} title="Nothing here" text="Try another filter or search." />
      ) : (
        <div className="overflow-hidden rounded-[22px] border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
          {BUCKETS.map((b) => {
            const rows = list.filter((e) => expiryBucket(e) === b.id);
            if (!rows.length) return null;
            return (
              <div key={b.id}>
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <b.icon className={cn('size-3.5', b.num)} />
                  <span className={cn('text-xs font-extrabold', b.num)}>{b.label}</span>
                  <span className="text-xs font-semibold text-slate-400">{rows.length}</span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((e) => {
                    const Icon = ENTITY_ICON[e.entity_type] ?? FileWarning;
                    const link = ENTITY_LINK[e.entity_type]?.(e.entity_id);
                    return (
                      <li key={e.key} className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 sm:flex-nowrap dark:hover:bg-slate-800/40">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300"><Icon className="size-[18px]" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                            {link ? (
                              <button type="button" onClick={() => navigate(link)} className={cn('truncate hover:underline', e.entity_type === 'Vehicle' && 'font-mono')}>{e.entity_name}</button>
                            ) : <span className={cn('truncate', e.entity_type === 'Vehicle' && 'font-mono')}>{e.entity_name}</span>}
                            <span className="font-normal text-slate-300">·</span>
                            <span className="truncate font-semibold text-slate-600 dark:text-slate-300">{e.label}</span>
                          </p>
                          <p className="mt-0.5 flex items-center gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
                            <span>{formatInDeploymentTz(e.expiry_date, tz, 'dd MMM yyyy')}</span>
                            {e.contact && <span className="truncate">· {e.contact.name}</span>}
                            {e.on_trip_ref && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                                <Route className="size-3" /> on {e.on_trip_ref} now
                              </span>
                            )}
                          </p>
                        </div>
                        <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-bold', b.pill)}>{expiryPhrase(e.days)}</span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {e.contact && (
                            <Button asChild variant="outline" size="sm" className="h-8 rounded-lg px-2.5" title={`Remind ${e.contact.name} on WhatsApp`}>
                              <a href={whatsAppLink(e.contact.phone, reminderText(e))} target="_blank" rel="noreferrer"><WhatsAppIcon className="size-3.5" /> Remind</a>
                            </Button>
                          )}
                          <Button size="sm" onClick={() => setRenewing(e)} className="h-8 rounded-lg bg-charcoal px-3 text-white hover:opacity-90">Renew</Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {renewing && (
        <UploadDocumentModal
          isOpen
          onClose={() => setRenewing(null)}
          entityType={renewing.entity_type}
          entityId={renewing.entity_id}
          docType={(renewing.doc_type as DocType | null) ?? undefined}
          documentTypeId={renewing.document_type_id ?? undefined}
          documentTypeName={renewing.label}
          onUploadSuccess={() => {
            setRenewing(null);
            queryClient.invalidateQueries({ queryKey: ['operator-inbox', 'document-expiries'] });
          }}
        />
      )}
    </section>
  );
}
