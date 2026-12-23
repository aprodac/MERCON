import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, Info, ArrowUp, Check, ChevronLeft, Clock, Clock3, Hash, Loader2, MapPin, MapPinOff, Play, RefreshCw, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { resolveFileUrl } from '@/lib/documents';
import { trackingService, type PublicTracking, type PublicTrackingStop } from '@/services/trackingService';
import { useTrackingText, type TrackingText } from './trackingI18n';
import { TrackingMap } from './trackingMap';
import { AskButton, BrandMark, Centered, Chip, LangToggle, Photo, PhotoViewer, TRACK_BLUE, isVideoUrl } from './trackingParts';

/**
 * The customer tracking page (/t/:token) — what a customer opens from the
 * WhatsApp status update. No login: the unguessable token is the permission.
 *
 * Answers, in this order: where is my truck (map), when does it arrive (big
 * ETA), what's done (stop timeline, with photos when the customer's settings
 * allow). Built for a phone first; on a wide screen the card floats over a
 * full-screen map. English / Arabic. A truck whose location is old is shown
 * with the clock time it was last updated — never "2h ago", never as an alarm
 * (customers read those as a fault, Lazin #9889, #9896).
 *
 * The page puts what's going well first (owner, 18 Dec): progress is the stops
 * ticked off — no km bar that sits at 1% or stays put at 71%; a stop shows when
 * it was done, not how long the truck waited; a started trip shows when it
 * started, not its booked time; an old location keeps the same calm layout
 * ("Updated 08:20 · Next stop Dammam"); and a delay names only causes outside
 * the truck (traffic, weather, the site). Every time shown is a real one.
 */
const LIVE_REFRESH_MS = 30_000;
const IDLE_REFRESH_MS = 120_000;

export default function TrackingPage() {
  const { token = '' } = useParams();
  // Opened from the customer's all-trucks page: its token, for the back button.
  const [params] = useSearchParams();
  const fleetToken = backToFleetToken(params.get('c'));
  // The first load counts as an open for ops ("customer opened 3 times"); refreshes don't.
  const counted = useRef(false);
  const { data, error, isLoading, dataUpdatedAt, refetch, isFetching } = useQuery({
    queryKey: ['public-tracking', token, fleetToken],
    queryFn: () => {
      const view = !counted.current;
      counted.current = true;
      return trackingService.getPublic(token, view, fleetToken);
    },
    retry: (n, err: any) => n < 2 && !err?.response?.status,
    refetchInterval: (q) => {
      const phase = q.state.data?.trip.phase;
      return phase === 'active' ? LIVE_REFRESH_MS : phase === 'planned' ? IDLE_REFRESH_MS : false;
    },
  });
  const text = useTrackingText(data?.timezone ?? 'Asia/Riyadh');
  const [photo, setPhoto] = useState<string | null>(null);
  // Map ↔ stop list: a stop picked in the list shows on the map; a pin opens its stop in the list.
  const [focus, setFocus] = useState<{ index: number; at: number } | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const pickOnMap = useCallback((i: number) => {
    setExpanded(false);
    setHighlight(i);
    // After a collapse the card moves: scroll once it has.
    setTimeout(() => document.getElementById(`trk-stop-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    setTimeout(() => setHighlight((h) => (h === i ? null : h)), 2600);
  }, []);
  const showOnMap = useCallback((i: number) => {
    setFocus({ index: i, at: Date.now() });
    document.getElementById('trk-map')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // Re-render every 15 s so "updated 40s ago" stays honest between fetches.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    document.title = data?.vehicle.plate ? `${data.vehicle.plate} · ${data.brand.name}` : data?.brand.name ?? 'Tracking';
  }, [data?.vehicle.plate, data?.brand.name]);

  if (isLoading) {
    return (
      <Centered>
        <Loader2 className="size-5 animate-spin text-slate-400" />
        <p className="text-sm text-slate-500">{text.t.finding}</p>
      </Centered>
    );
  }
  if (error || !data) {
    return (
      <Centered>
        <MapPinOff className="size-6 text-slate-400" />
        <p className="max-w-xs text-center text-sm text-slate-600">{(error as any)?.response?.data?.error?.message || text.t.loadFailed}</p>
      </Centered>
    );
  }

  const about = [data.trip.ref, data.vehicle.plate].filter(Boolean).join(' · ');
  const stopName = dutyView(data, text).name;
  // The map's share of a phone screen by stage: the truck matters most while live, the list once done.
  const mapH = expanded ? 'h-[100dvh]'
    : data.trip.phase === 'active' ? 'h-[46dvh] min-h-[280px]'
    : data.trip.phase === 'planned' ? 'h-[34dvh] min-h-[240px]'
    : 'h-[32dvh] min-h-[250px]';

  return (
    // Phone: one scrolling page — a short map (a quarter of the screen) with the
    // white card under it. The card is at least a screen tall, so scrolling up
    // always slides it over the whole map, however short the details are.
    // Wide screen: full-screen map with the card floating beside it.
    <div dir={text.rtl ? 'rtl' : 'ltr'} className="relative flex h-[100dvh] flex-col overflow-y-auto overscroll-none bg-[#f6f4ef] text-slate-900 md:block md:overflow-hidden">
      <div id="trk-map" dir="ltr" className={cn('relative shrink-0 overflow-hidden transition-[height] duration-300 md:absolute md:inset-0 md:h-auto md:min-h-0', mapH)}>
        <TrackingMap
          data={data}
          text={text}
          stopName={stopName}
          focus={focus}
          onPick={pickOnMap}
          expanded={expanded}
          onToggleExpand={() => setExpanded((x) => !x)}
        />
        <MapTopBar data={data} text={text} fleetToken={fleetToken} />
      </div>
      <section
        className={cn(
          'relative z-10 -mt-5 min-h-[100dvh] shrink-0 grow rounded-t-3xl bg-white px-4 pt-3 pb-6 shadow-[0_-8px_30px_rgba(0,0,0,0.10)]',
          'md:absolute md:top-4 md:bottom-4 md:mt-0 md:min-h-0 md:w-[390px] md:overflow-y-auto md:rounded-3xl md:pt-5 md:shadow-[0_8px_30px_rgba(0,0,0,0.15)]',
          text.rtl ? 'md:right-4' : 'md:left-4',
        )}
      >
        <div className="mb-3 flex justify-center md:hidden"><span className="h-1.5 w-10 rounded-full bg-slate-200" /></div>
        <Headline data={data} text={text} />
        <DelayUpdates data={data} text={text} />
        <Timeline data={data} text={text} onPhoto={setPhoto} onShowOnMap={showOnMap} highlight={highlight} />
        {/* No Ask button while the location is old: live location is an extra, not a promise (Lazin #9896–#9897). */}
        {(data.trip.phase === 'active' || data.trip.phase === 'planned') && data.eta_gap !== 'stale' && data.eta_gap !== 'no_position' && (
          <div className="mt-5"><AskButton brand={data.brand} text={text} about={about || text.t.trip} /></div>
        )}
        <Footer data={data} text={text} updatedAt={dataUpdatedAt} refreshing={isFetching} onRefresh={() => refetch()} />
      </section>
      <PhotoViewer url={photo} onClose={() => setPhoto(null)} closeLabel={text.t.close} />
    </div>
  );
}

/** The all-trucks page token from `?c=` — only a well-formed token, so the back link can only lead to a /c/ page. */
function backToFleetToken(raw: string | null): string | null {
  return raw && /^[A-Za-z0-9_-]{16,64}$/.test(raw) ? raw : null;
}

/** "‹ All trucks" — back to the customer's page this trip was opened from. */
function BackToFleet({ token, text, className }: { token: string; text: TrackingText; className?: string }) {
  return (
    <Link
      to={`/c/${token}`}
      className={cn('pointer-events-auto inline-flex h-9 items-center gap-1 rounded-xl border border-black/5 bg-white/90 px-3 text-xs font-semibold whitespace-nowrap text-slate-800 shadow-sm backdrop-blur', className)}
    >
      <ChevronLeft className={cn('size-4', text.rtl && 'rotate-180')} /> {text.t.allTrucks}
    </Link>
  );
}

function MapTopBar({ data, text, fleetToken }: { data: PublicTracking; text: TrackingText; fleetToken: string | null }) {
  const pos = data.position;
  // The link may hide where the truck is — then there's no location chip either.
  const running = (data.trip.phase === 'active' || data.trip.phase === 'planned') && data.options.show_position !== false;
  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 md:top-4 md:right-4 md:left-auto">
      {fleetToken ? (
        <BackToFleet token={fleetToken} text={text} />
      ) : (
        <span className="pointer-events-auto flex h-9 items-center gap-2 rounded-xl border border-black/5 bg-white/90 px-3 shadow-sm backdrop-blur md:hidden">
          <BrandMark brand={data.brand} className="block max-w-[150px] truncate whitespace-nowrap" />
        </span>
      )}
      <div className="flex items-center gap-2">
        {/* Always a pill here: "Live" while fresh, else the time of the last update — the page never loses a piece. */}
        {running && pos && (
          <span className="pointer-events-auto flex h-9 items-center gap-2 rounded-xl border border-black/5 bg-white/90 px-3 text-xs font-medium whitespace-nowrap text-slate-700 shadow-sm backdrop-blur">
            <span className="relative flex size-2">
              {pos.fresh && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60" />}
              {/* Green only while it is live — a grey dot for an old location, so the pill never claims more than it knows. */}
              <span className={cn('relative size-2 rounded-full', pos.fresh ? 'bg-emerald-500' : 'bg-slate-400')} />
            </span>
            {pos.fresh ? text.t.live : <span dir="ltr">{text.t.updatedAtShort(text.clock(pos.recorded_at))}</span>}
          </span>
        )}
        <LangToggle text={text} />
      </div>
    </div>
  );
}

// ── Card ────────────────────────────────────────────────────────────────────

/** "Riyadh load 3" / "الرياض Load 3" — a duty stop made from the driver's screenshot (shared-types dutyStopNames). */
const DUTY_STOP = /^(.*?)\s+(load|offload)\s+(\d+)$/i;

/**
 * A 10 / 12 h duty, as the customer reads it: the city once in the title, and each stop as
 * "Load 2" / "Offload 1" in the page's language — not "Riyadh load 1 → Riyadh load 2 → …"
 * with the city on every line and English and Arabic mixed (owner, 1 Dec).
 */
function dutyView(data: PublicTracking, text: TrackingText) {
  const hours = data.trip.duty_hours ?? null;
  const parsed = data.stops.map((s) => {
    const m = DUTY_STOP.exec(s.name.trim());
    return m ? { place: m[1].trim(), load: m[2].toLowerCase() === 'load', n: Number(m[3]) } : null;
  });
  // The city: the place most stops name, in the page's script when there is one.
  const arabic = /[\u0600-\u06FF]/;
  const counts = new Map<string, number>();
  for (const p of parsed) if (p?.place) counts.set(p.place, (counts.get(p.place) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([place]) => place);
  const city = ranked.find((c) => arabic.test(c) === text.rtl) ?? ranked[0] ?? null;
  const name = (i: number) => {
    const p = hours ? parsed[i] : null;
    if (!p) return data.stops[i]?.name ?? '';
    return p.load ? text.t.loadN(p.n) : text.t.offloadN(p.n);
  };
  const loads = data.stops.filter((s) => s.type === 'Pickup').length;
  return { hours, city, name, loads, offloads: data.stops.length - loads };
}

function StatusChips({ data, text }: { data: PublicTracking; text: TrackingText }) {
  const { phase } = data.trip;
  const pos = data.position;
  const main = phase === 'done' ? <Chip tone="green"><Check className="size-3.5" strokeWidth={3} /> {text.t.delivered}</Chip>
    : phase === 'planned' ? <Chip tone="violet"><Clock className="size-3.5" /> {text.t.scheduled}</Chip>
    : phase === 'cancelled' ? <Chip tone="slate">{text.t.cancelled}</Chip>
    : pos?.fresh && !pos.moving ? <Chip tone="blue"><span className="size-1.5 rounded-full bg-blue-500" /> {text.t.stopped}</Chip>
    : <Chip tone="blue"><Truck className="size-3.5" /> {text.t.onTheWay}</Chip>;
  const p = data.punctuality;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {main}
      {/* On time is said, gladly. Running behind gets no chip at all — the big time is the arrival time,
          and an "Updated arrival" chip only said "it changed" (owner, 18 Dec). */}
      {p && p.late_min <= 0 && !(phase === 'active' && data.due) && <Chip tone="green"><Check className="size-3.5" strokeWidth={3} /> {text.t.onTime}</Chip>}
    </div>
  );
}

/**
 * The answer to "when?", in one panel: a small label, one big value (a time
 * where there is one, else a place) and a line of detail under it.
 */
function Headline({ data, text }: { data: PublicTracking; text: TrackingText }) {
  const { t, clock, duration } = text;
  const { phase } = data.trip;
  const eta = data.eta;
  const target = eta ? data.stops[eta.stop_index] : null;
  const after = eta ? data.stops.length - 1 - eta.stop_index : 0;
  const next = data.next_stop_index != null ? data.stops[data.next_stop_index] : null;

  let label: React.ReactNode = null;
  let big: string;
  let bigIsTime = true;
  const details: string[] = [];

  const duty = dutyView(data, text);
  let dutyBar: { pct: number; over: boolean } | null = null;
  if (phase === 'done') {
    const end = data.trip.finished_at;
    label = end ? t.deliveredAtLabel : null;
    big = end ? text.time(end) : t.delivered;
    bigIsTime = !!end;
    // Which day — the big time alone didn't say (a duty often ends the next morning).
    if (end) details.push(text.day(end));
    const start = data.trip.started_at;
    if (duty.hours && start && end) {
      // A duty is billed on its hours: start → end against the 10 / 12.
      const used = Math.max(0, (Date.parse(end) - Date.parse(start)) / 1000);
      details.push(`${t.dutyLabel} ${text.time(start)} → ${text.time(end)} · ${t.dutyUsed(duration(used), duty.hours)}`);
      // Always calm green: hours past the duty are extra time, not a fault to show the customer.
      dutyBar = { pct: Math.min(100, (used / (duty.hours * 3600)) * 100), over: used > duty.hours * 3600 };
    } else if (!end) details.push(t.deliveredAll);
  } else if (phase === 'cancelled') {
    big = t.cancelled;
    bigIsTime = false;
  } else if (duty.hours) {
    // A 10 / 12 h duty: its hours, never "arrives for loading 12:06" — it has no one place to
    // arrive at (owner, 23 Dec).
    const start = data.trip.started_at ?? data.trip.planned_start;
    const end = data.trip.duty_ends_at;
    label = t.dutyTime;
    if (start && end) {
      big = `${text.time(start)} → ${text.time(end)}`;
      details.push(text.day(start));
    } else {
      big = t.hoursN(duty.hours);
      bigIsTime = false;
    }
    if (phase === 'active' && data.trip.started_at) {
      const used = Math.max(0, (Date.now() - Date.parse(data.trip.started_at)) / 1000);
      details.push(t.dutyUsed(duration(used), duty.hours));
      dutyBar = { pct: Math.min(100, (used / (duty.hours * 3600)) * 100), over: used > duty.hours * 3600 };
    }
  } else if (phase === 'active' && data.due) {
    // The due time by the transit time — the same "due 04:26" the office sees, not the live ETA
    // (TestFlight 19 Dec). A truck behind it is not called late here.
    const dueLeft = data.stops.length - 1 - data.due.stop_index;
    label = <>{t.dueAt} <span className="font-semibold text-slate-800">{duty.name(data.due.stop_index)}</span></>;
    big = clock(data.due.at);
    if (dueLeft > 0) details.push(t.thenMore(dueLeft));
  } else if (eta && target) {
    label = <>{phase === 'planned' ? t.arrivesForLoading : t.arrivesAt} <span className="font-semibold text-slate-800">{duty.name(eta!.stop_index)}</span></>;
    big = clock(eta.arrival);
    // A countdown feels like waiting: only when it is close. Otherwise the clock time says it.
    if (eta.seconds < 2 * 3600) details.push(`${t.in} ${duration(eta.seconds)}`);
    // The due time only while the truck is on it: next to a later ETA it would just say "late".
    if (target.due_at && Date.parse(eta.arrival) <= Date.parse(target.due_at)) details.push(`${t.due} ${clock(target.due_at)}`);
    if (phase === 'active' && after > 0) details.push(t.thenMore(after));
  } else if (phase === 'planned') {
    if (data.trip.planned_start) {
      label = t.tripStartsAt;
      big = clock(data.trip.planned_start);
    } else {
      big = t.scheduled;
      bigIsTime = false;
      details.push(t.soon);
    }
    if (next) details.push(`${next.type === 'Pickup' ? t.loading : t.stop}: ${duty.name(data.next_stop_index!)}`);
  } else {
    // On the way, but no arrival time just now (old location, or no route yet).
    label = next ? t.nextStopLabel : null;
    big = next ? duty.name(data.next_stop_index!) : t.onTheWay;
    bigIsTime = false;
  }

  // The cause of a delay, small and under the time — only when it is outside the truck.
  const reason = (phase === 'active' || phase === 'planned') && data.delay ? text.outsideReason(data.delay.reason) : null;

  const tone = phase === 'done' ? 'from-emerald-50 ring-emerald-100'
    : phase === 'planned' ? 'from-violet-50 ring-violet-100'
    : phase === 'cancelled' ? 'from-slate-50 ring-slate-100'
    : 'from-blue-50 ring-blue-100';

  return (
    <header>
      <div className="flex items-start justify-between gap-2">
        <StatusChips data={data} text={text} />
        <span className="hidden shrink-0 md:block"><BrandMark brand={data.brand} className="h-6" /></span>
      </div>
      <TripSummary data={data} text={text} />
      <div className={cn('mt-4 rounded-2xl bg-gradient-to-b to-white p-4 ring-1', tone)}>
        {label && <p className="text-sm leading-snug text-slate-600">{label}</p>}
        <p
          className={cn('font-semibold tracking-tight text-slate-900 tabular-nums', label && 'mt-1.5', bigIsTime ? 'text-[40px] leading-none' : 'text-[28px] leading-tight')}
          dir={bigIsTime ? 'ltr' : undefined}
          style={bigIsTime ? { textAlign: text.rtl ? 'right' : 'left' } : undefined}
        >
          {big}
        </p>
        {details.length > 0 && <p className="mt-2 text-sm leading-snug text-slate-600">{details.join(' · ')}</p>}
        {reason && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500"><Info className="size-3.5 shrink-0" /> {reason}</p>
        )}
        {dutyBar && (
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-emerald-100" dir="ltr">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(3, dutyBar.pct)}%` }} />
          </div>
        )}
        <LocationLine data={data} text={text} />
      </div>
    </header>
  );
}

/** When the location isn't live: one plain line — "Last update 08:20 · near Al Hofuf". */
function LocationLine({ data, text }: { data: PublicTracking; text: TrackingText }) {
  const { phase } = data.trip;
  const pos = data.position;
  if ((phase !== 'active' && phase !== 'planned') || data.options.show_position === false || !pos || pos.fresh) return null;
  return (
    <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
      <MapPin className="size-3.5 shrink-0 text-slate-400" /> {text.t.lastUpdate(text.clock(pos.recorded_at), pos.place ?? null)}
    </p>
  );
}

/** Route, truck and dates in one line — "Khamis Mushayt ⇄ Muhayil · 10 TON · Scheduled Thu 2 Oct, 23:40". */
function TripSummary({ data, text }: { data: PublicTracking; text: TrackingText }) {
  const { t, clock } = text;
  const duty = dutyView(data, text);
  // A duty: "12 h duty · Riyadh" and its counts. Once any trip has started only its start shows:
  // "Scheduled 08:35 · Started 08:45" invited the customer to subtract (owner, 18 Dec).
  const title = duty.hours ? t.dutyTitle(duty.hours, duty.city) : data.trip.route_label;
  const facts = [
    duty.hours && data.stops.length > 0 && t.stopCounts(duty.loads, duty.offloads),
    data.vehicle.type,
    // A duty's start is in the panel right below ("Duty time 22:00 → 08:00").
    !duty.hours && data.trip.planned_start && !data.trip.started_at && `${t.scheduledFor} ${clock(data.trip.planned_start)}`,
    !duty.hours && data.trip.started_at && `${t.startedAt} ${clock(data.trip.started_at)}`,
  ].filter(Boolean);
  if (!title && facts.length === 0 && !data.customer) return null;
  return (
    <div className="mt-3 flex items-center gap-3">
      {data.customer && <Photo url={data.customer.logo_url} name={data.customer.name} kind="logo" size={44} />}
      <div className="min-w-0">
        {title && <p className="text-base font-semibold text-slate-900">{title}</p>}
        {facts.length > 0 && <p className="text-xs text-slate-500">{facts.join(' · ')}</p>}
      </div>
    </div>
  );
}

function Timeline({ data, text, onPhoto, onShowOnMap, highlight }: {
  data: PublicTracking; text: TrackingText; onPhoto: (url: string) => void; onShowOnMap: (i: number) => void; highlight: number | null;
}) {
  if (data.stops.length === 0) return null;
  const done = data.stops.filter((s) => s.state === 'done').length;
  const duty = dutyView(data, text);
  // Stops under a heading per day ("Mon 30 Nov", "Tue 1 Dec"), so each line is just its times.
  const whenOf = (s: PublicTrackingStop) => s.actual_arrival ?? s.due_at ?? null;
  const days = new Set(data.stops.map(whenOf).filter((w): w is string => !!w).map(text.dayKey));
  const grouped = days.size > 0;
  return (
    <section className="mt-5 border-t border-slate-100 pt-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-slate-900">{text.t.stopsTitle}</h3>
        {/* A duty lists only the stops reached so far, so "2 of 2 done" would read as finished. */}
        {!duty.hours && <span className="text-xs text-slate-500">{text.t.stopsDoneShort(done, data.stops.length)}</span>}
      </div>
      <ol>
        {data.stops.map((s, i) => {
          const last = i === data.stops.length - 1;
          const kind = s.type === 'Pickup' ? text.t.loading : s.type === 'Dropoff' ? text.t.delivery : text.t.stop;
          const line = stopLine(s, i, data, text, grouped);
          const when = whenOf(s);
          const prevWhen = data.stops.slice(0, i).reverse().map(whenOf).find(Boolean) ?? null;
          const heading = grouped && when && (!prevWhen || text.dayKey(prevWhen) !== text.dayKey(when)) ? text.day(when) : null;
          // Every stop's photos sit on the stop itself — no separate proof-of-delivery block that
          // repeated the offloads' photos (owner, 1 Dec).
          const photos = s.photos.filter((ph) => !ph.delay);
          return (
            <Fragment key={i}>
            {heading && (
              <li className={cn('mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500', i > 0 && 'mt-1')}>
                <span>{heading}</span><span className="h-px flex-1 bg-slate-100" />
              </li>
            )}
            <li id={`trk-stop-${i}`} className="flex scroll-mt-24 gap-2.5">
              <div className="flex flex-col items-center pt-2.5">
                <StopDot stop={s} />
                {!last && <span className={cn('mt-1 -mb-1.5 w-0.5 flex-1 rounded-full', s.state === 'done' ? 'bg-emerald-400' : 'bg-slate-200')} />}
              </div>
              <div className={cn(
                'min-w-0 flex-1 rounded-xl px-2.5 py-2 transition-colors duration-500',
                s.state === 'next' && 'bg-blue-50/80 ring-1 ring-blue-100',
                highlight === i && 'bg-amber-50 ring-2 ring-amber-300',
                !last && 'mb-1.5',
              )}>
                {/* The row's number is the pin's number; tapping the row shows the stop on the map. */}
                <button
                  type="button"
                  disabled={s.lat == null || s.lng == null}
                  onClick={() => onShowOnMap(i)}
                  className="flex w-full items-center gap-2 text-start disabled:cursor-default"
                >
                  <span className="w-4 shrink-0 text-[11px] font-semibold text-slate-400 tabular-nums" dir="ltr">{i + 1}</span>
                  <p className={cn('min-w-0 truncate text-sm font-semibold', s.state === 'upcoming' ? 'text-slate-500' : 'text-slate-900')}>{duty.name(i)}</p>
                  <span className={cn(
                    'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                    s.type === 'Pickup' ? 'bg-amber-50 text-amber-700' : s.type === 'Dropoff' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600',
                  )}>{kind}</span>
                  {s.lat != null && s.lng != null && <MapPin className="ms-auto size-3.5 shrink-0 text-slate-300" aria-hidden />}
                </button>
                {line && <p className="mt-0.5 text-xs text-slate-600" dir={text.rtl ? undefined : 'ltr'}>{line}</p>}
                {photos.length > 0 && (
                  <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                    {photos.map((ph) => (
                      <button
                        key={ph.url}
                        type="button"
                        onClick={() => onPhoto(ph.url)}
                        className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-black/5"
                        aria-label={ph.kind === 'video' ? text.t.playVideo : text.t.photos}
                      >
                        <MediaThumb url={ph.url} video={ph.kind === 'video'} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}

/** A photo, or a video's first frame with a play mark. */
function MediaThumb({ url, video }: { url: string; video: boolean }) {
  if (video || isVideoUrl(url)) {
    return (
      <>
        <video src={`${resolveFileUrl(url)}#t=0.1`} muted playsInline preload="metadata" className="size-full object-cover" />
        <span className="absolute inset-0 flex items-center justify-center bg-black/20">
          <span className="flex size-7 items-center justify-center rounded-full bg-white/90 text-slate-900"><Play className="size-3.5 translate-x-px fill-current" /></span>
        </span>
      </>
    );
  }
  return <img src={resolveFileUrl(url)} alt="" loading="lazy" className="size-full object-cover" />;
}

/** The driver's delay photos and videos, playable right here, with the stop and time. */
function DelayUpdates({ data, text }: { data: PublicTracking; text: TrackingText }) {
  // Shown only with a cause outside the truck — a video of a truck check reads as a breakdown.
  const reason = text.outsideReason(data.delay?.reason);
  const items = data.stops.flatMap((s) => s.photos.filter((p) => p.delay).map((p) => ({ stop: s.name, ...p })));
  if (items.length === 0 || !reason) return null;
  return (
    <section className="mt-5 border-t border-slate-100 pt-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900"><Clock3 className="size-4 text-blue-600" /> {text.t.delayUpdates}</h3>
      <p className="mt-1 text-xs text-slate-500">{reason}</p>
      <div className="mt-3 space-y-3">
        {items.map((m) => (
          <figure key={m.url} className="overflow-hidden rounded-2xl bg-slate-50 ring-1 ring-black/5">
            {m.kind === 'video' || isVideoUrl(m.url) ? (
              <video src={resolveFileUrl(m.url)} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-contain" />
            ) : (
              <img src={resolveFileUrl(m.url)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
            )}
            <figcaption className="px-3 py-2 text-xs text-slate-500">{m.stop} · {text.clock(m.captured_at)}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

/**
 * Loading (↑, amber) and offloading (↓, green) tell apart at a glance; filled once done, with a
 * small tick. The next stop is the blue dot; later ones are outlines.
 */
function StopDot({ stop }: { stop: PublicTrackingStop }) {
  const Icon = stop.type === 'Pickup' ? ArrowUp : stop.type === 'Dropoff' ? ArrowDown : null;
  if (stop.state === 'done') {
    return (
      <span className={cn('relative flex size-6 items-center justify-center rounded-full text-white', stop.type === 'Pickup' ? 'bg-amber-500' : 'bg-emerald-500')}>
        {Icon ? <Icon className="size-3.5" strokeWidth={3} /> : <Check className="size-3.5" strokeWidth={3.5} />}
        {Icon && (
          <span className="absolute -right-1 -bottom-1 flex size-3 items-center justify-center rounded-full bg-white ring-1 ring-emerald-500">
            <Check className="size-2 text-emerald-600" strokeWidth={4} />
          </span>
        )}
      </span>
    );
  }
  if (stop.state === 'next') {
    return <span className="flex size-6 items-center justify-center rounded-full border-[3px] border-blue-100 text-white" style={{ backgroundColor: TRACK_BLUE }}>{Icon && <Icon className="size-3" strokeWidth={3} />}</span>;
  }
  return <span className="flex size-6 items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-400">{Icon && <Icon className="size-3" strokeWidth={2.5} />}</span>;
}

/** The times under a stop — its kind (Loading / Delivery) is the badge beside the name. */
function stopLine(s: PublicTrackingStop, i: number, data: PublicTracking, text: TrackingText, grouped = false): string {
  const { t } = text;
  // Under a day heading the day is already said: just the time.
  const clock = grouped ? text.time : text.clock;
  const due = s.due_at ? `${t.due} ${clock(s.due_at)}` : null;
  if (s.state === 'done') {
    // When it was done — "Loaded 08:43" — not "06:55 → 08:43 · 1 h 48 min at stop": a long wait
    // shown up front reads as a problem. No per-stop "On time" either: where it was missing, the
    // gap said "late" (owner, 18 Dec). Every done stop gets the same tick.
    const at = s.actual_departure ?? s.actual_arrival;
    if (!at) return '';
    return s.type === 'Pickup' ? t.loadedAt(clock(at)) : s.type === 'Dropoff' ? t.deliveredAtTime(clock(at)) : t.doneAt(clock(at));
  }
  if (s.state === 'next' && data.trip.phase === 'active' && data.due) {
    // The due time only, as in the headline (TestFlight 19 Dec).
    return due ?? t.nextStop;
  }
  if (s.state === 'next') {
    const etaHere = data.eta?.stop_index === i ? data.eta : null;
    const parts = [etaHere ? `${t.eta} ${clock(etaHere.arrival)}` : t.nextStop];
    // Its due time only while the ETA is within it.
    if (due && (!etaHere || !s.due_at || Date.parse(etaHere.arrival) <= Date.parse(s.due_at))) parts.push(due);
    return parts.join(' · ');
  }
  return due ?? '';
}

function Footer({ data, text, updatedAt, refreshing, onRefresh }: {
  data: PublicTracking; text: TrackingText; updatedAt: number; refreshing: boolean; onRefresh: () => void;
}) {
  const { t } = text;
  const live = data.trip.phase === 'active' || data.trip.phase === 'planned';
  const lastHeard = data.position && data.options.show_position !== false ? data.position.recorded_at : new Date(updatedAt).toISOString();
  return (
    <footer className="mt-5 space-y-3 border-t border-slate-100 pt-4">
      <div className="grid grid-cols-2 gap-2">
        {data.driver_first_name && (
          <Person photo={<Photo url={data.driver_photo_url} name={data.driver_first_name} />} label={t.driver} value={data.driver_first_name} />
        )}
        {data.vehicle.plate && (
          <Person
            photo={<Photo url={data.vehicle.photo_url} name={data.vehicle.plate} kind="truck" />}
            label={t.truck}
            value={data.vehicle.plate}
            sub={data.vehicle.type}
            ltr
          />
        )}
      </div>
      {data.trip.ref && (
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><Hash className="size-3.5" /> {t.trip} <span dir="ltr">{data.trip.ref}</span></p>
      )}
      {live && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
          {/* One time on the page: when we last heard from the truck (it said "1s ago" beside a 08:20 location). */}
          <span dir="ltr">{t.updatedAtShort(text.clock(lastHeard))}</span>
          <button type="button" onClick={onRefresh} className="flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-slate-600 hover:bg-slate-100">
            <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} /> {t.refresh}
          </button>
        </div>
      )}
      <p className="text-center text-[11px] text-slate-400">{t.sharedBy(data.brand.name)}</p>
    </footer>
  );
}

/** Driver or truck: photo, what it is, and who / which. */
function Person({ photo, label, value, sub, ltr }: { photo: React.ReactNode; label: string; value: string; sub?: string | null; ltr?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-slate-50 p-2.5">
      {photo}
      <div className="min-w-0">
        <p className="text-[11px] text-slate-500">{label}</p>
        <p className="truncate text-sm font-semibold text-slate-900" dir={ltr ? 'ltr' : undefined}>{value}</p>
        {sub && <p className="truncate text-[11px] text-slate-500">{sub}</p>}
      </div>
    </div>
  );
}

