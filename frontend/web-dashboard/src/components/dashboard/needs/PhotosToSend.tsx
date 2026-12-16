import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCheck, CircleCheckBig, MapPin, PackageCheck, PackageOpen, Play, RefreshCw, Search, Truck, UserRound, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import { MediaViewer } from '@/components/maps/live/TripMedia';
import { cn } from '@/lib/utils';
import { resolveFileUrl } from '@/lib/documents';
import { needsSending, operatorInboxService, type DriverUpdate } from '@/services/operatorInboxService';
import type { LiveMediaItem, LiveMediaStage } from '@/services/fleetLiveService';
import { ShareUpdateDialog } from '../inbox/ShareUpdateDialog';
import { mediaCount, shortAgo, updateTitle } from '../inbox/inboxText';
import { Empty, Segmented, SearchBox } from './parts';

/** Each kind of update has its own icon and colour, as in the inbox. */
const STAGE: Record<LiveMediaStage, { icon: typeof Truck; tile: string; label: string }> = {
  loaded: { icon: PackageOpen, tile: 'bg-blue-600/10 text-blue-700 dark:text-blue-300', label: 'Loaded' },
  arrived: { icon: MapPin, tile: 'bg-violet-600/10 text-violet-700 dark:text-violet-300', label: 'Arrived' },
  stop: { icon: MapPin, tile: 'bg-slate-500/10 text-slate-600 dark:text-slate-300', label: 'Stop' },
  delivered: { icon: PackageCheck, tile: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-300', label: 'Delivered' },
  delay: { icon: Video, tile: 'bg-rose-600/10 text-rose-700 dark:text-rose-300', label: 'Delay' },
  log: { icon: MapPin, tile: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', label: 'Trip update' },
  other: { icon: PackageOpen, tile: 'bg-slate-500/10 text-slate-600 dark:text-slate-300', label: 'Photos' },
};

type Show = 'pending' | 'sent' | 'all';
/** Photos shown on a card before "+N". */
const THUMBS = 4;

/**
 * Photos to send (Home → the green card): every driver photo set from the last 3 days, as cards
 * with the photos big enough to judge. To send first; Sent and All one click away. A card's Send
 * opens the same share dialog as the inbox; its title opens the trip.
 */
export default function PhotosToSend() {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['operator-inbox', 'driver-updates'], queryFn: operatorInboxService.getDriverUpdates, refetchInterval: 30_000 });
  const [show, setShow] = useState<Show>('pending');
  const [search, setSearch] = useState('');
  const [customer, setCustomer] = useState<string | null>(null);
  const [sharing, setSharing] = useState<DriverUpdate | null>(null);
  const [viewer, setViewer] = useState<{ items: LiveMediaItem[]; index: number; title: string } | null>(null);

  const updates = useMemo(() => q.data?.updates ?? [], [q.data]);
  const pending = updates.filter(needsSending);
  const sent = updates.filter((u) => !needsSending(u));
  const base = show === 'pending' ? pending : show === 'sent' ? sent : updates;

  // Customers among the shown sets, most first — one-click filters.
  const customers = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of base) if (u.customer?.name) m.set(u.customer.name, (m.get(u.customer.name) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [base]);

  const needle = search.trim().toLowerCase();
  const list = base.filter((u) =>
    (!customer || u.customer?.name === customer)
    && (!needle || [u.trip.ref_id, u.vehicle_plate, u.customer?.name, u.driver?.name, u.stop?.name, u.place].some((v) => v?.toLowerCase().includes(needle))));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            { value: 'pending', label: 'To send', count: pending.length, tone: 'bg-emerald-600' },
            { value: 'sent', label: 'Sent', count: sent.length },
            { value: 'all', label: 'All', count: updates.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {customers.slice(0, 6).map(([name, n]) => (
            <button
              key={name}
              type="button"
              onClick={() => setCustomer((c) => (c === name ? null : name))}
              className={cn(
                'h-8 rounded-full border px-3 text-xs font-semibold transition-colors',
                customer === name ? 'border-charcoal bg-charcoal text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {name} <span className="opacity-60">{n}</span>
            </button>
          ))}
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="Trip, truck, driver, place…" className="ml-auto" />
      </div>

      {q.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[230px] rounded-2xl" />)}</div>
      ) : list.length === 0 ? (
        <Empty
          icon={CircleCheckBig}
          title={show === 'pending' && !needle && !customer ? 'Everything is sent' : 'Nothing here'}
          text={show === 'pending' && !needle && !customer ? 'New photos from drivers show up here as they arrive.' : 'Try another filter or search.'}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((u) => {
            const st = STAGE[u.stage];
            const partly = u.unsent_count > 0 && u.unsent_count < u.items.length;
            const last = u.shares[0];
            const waiting = needsSending(u);
            return (
              <article
                key={`${u.trip.id}-${u.key}`}
                className={cn(
                  'flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-2xs transition-shadow hover:shadow-md dark:bg-slate-900',
                  waiting ? 'border-emerald-200 dark:border-emerald-900/60' : 'border-slate-200/80 dark:border-slate-800',
                )}
              >
                <header className="flex items-start gap-3">
                  <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', st.tile)}><st.icon className="size-[18px]" /></span>
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => navigate(`/trips/${u.trip.id}`)} className="block max-w-full truncate text-left text-[15px] font-extrabold text-slate-900 hover:underline dark:text-slate-100">
                      {updateTitle(u)}
                    </button>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{u.trip.route}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">{shortAgo(u.latest_at)} ago</span>
                </header>

                <div className="grid grid-cols-4 gap-1.5">
                  {u.items.slice(0, THUMBS).map((m, i) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setViewer({ items: u.items, index: i, title: updateTitle(u) })}
                      className="relative aspect-square overflow-hidden rounded-xl bg-slate-100 ring-1 ring-black/5 transition hover:ring-2 hover:ring-emerald-500 dark:bg-slate-800"
                      aria-label="View"
                    >
                      {m.kind === 'video' && !(i === THUMBS - 1 && u.items.length > THUMBS) ? (
                        <span className="flex size-full items-center justify-center bg-charcoal text-white"><Play className="size-5 fill-current" /></span>
                      ) : (
                        <img src={resolveFileUrl(m.url) || undefined} alt="" loading="lazy" className="size-full object-cover" />
                      )}
                      {u.sent_ids.includes(m.id) && <span className="absolute top-1 right-1 rounded-full bg-emerald-600 p-0.5 text-white"><CheckCheck className="size-3" /></span>}
                      {i === THUMBS - 1 && u.items.length > THUMBS && (
                        <span className="absolute inset-0 flex items-center justify-center bg-charcoal-strong/70 text-base font-extrabold text-white">+{u.items.length - THUMBS + 1}</span>
                      )}
                    </button>
                  ))}
                </div>

                {u.delay_note && <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{u.delay_note}</p>}

                <footer className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">
                    <p className="flex items-center gap-1.5 truncate">
                      {u.customer?.name && <span className="font-bold text-slate-700 dark:text-slate-200">{u.customer.name}</span>}
                      {u.vehicle_plate && <span className="inline-flex items-center gap-0.5 font-mono"><Truck className="size-3" />{u.vehicle_plate}</span>}
                      {u.driver && <span className="inline-flex min-w-0 items-center gap-0.5 truncate"><UserRound className="size-3 shrink-0" />{u.driver.name}</span>}
                    </p>
                    <p className="mt-0.5 truncate">
                      {mediaCount(u)}
                      {last && <span className="text-emerald-700 dark:text-emerald-400"> · sent by {last.shared_by ?? 'office'} {shortAgo(last.shared_at)} ago</span>}
                    </p>
                  </div>
                  {u.unsent_count > 0 ? (
                    <Button size="sm" onClick={() => setSharing(u)} className="h-9 rounded-xl bg-[#25D366] px-3.5 font-bold text-white hover:bg-[#1ebe5b]">
                      <WhatsAppIcon className="size-4" /> {partly ? `Send ${u.unsent_count} new` : 'Send'}
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setSharing(u)} className="h-9 rounded-xl px-3 text-xs font-semibold">
                      <RefreshCw className="size-3.5" /> Send again
                    </Button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {sharing && <ShareUpdateDialog update={sharing} apiAvailable={!!q.data?.whatsapp_api_available} onClose={() => setSharing(null)} />}
      {viewer && (
        <MediaViewer
          items={viewer.items}
          index={viewer.index}
          title={viewer.title}
          onClose={() => setViewer(null)}
          onIndex={(index) => setViewer((v) => (v ? { ...v, index } : v))}
        />
      )}
    </section>
  );
}
