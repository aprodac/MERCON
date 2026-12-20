import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { ArrowDown, ArrowUp, Check, ExternalLink, Focus, LocateFixed, Maximize2, Minimize2, Navigation } from 'lucide-react';
import { cn } from '@/lib/utils';
import { stopNumbersLabel } from '@/lib/fleetLive';
import { SAUDI_CENTER, DEFAULT_SAUDI_ZOOM } from '@/utils/saudiMapConfig';
import type { PublicTracking, PublicTrackingStop } from '@/services/trackingService';
import type { TrackingText } from './trackingI18n';
import { PublicMap } from './publicMap';
import { TRACK_BLUE, TruckPuck, line } from './trackingParts';

/**
 * The map on the customer tracking page (owner, 1 Dec — map plan, all phases):
 *
 * 1. It reads like the stop list: pins carry the list's numbers and colours (↑ amber loading,
 *    ↓ green offloading, ✓ once done, blue = next). Pins that would overlap share one pin
 *    ("Load 1 +2"); tapping it zooms in, or lists the stops when they are at the same spot.
 *    Tapping a pin opens its stop in the list; tapping a stop in the list shows it here.
 *    Only the next and the last stop carry a name until the map is zoomed in.
 * 2. Live: a "Next: … · ~00:55" chip on the map; the map follows the truck (truck and
 *    next stop in view) until the customer moves it, then a button brings it back. A truck
 *    that stopped reporting is grey, with "Last seen 07:40".
 * 3. Finished: the road driven goes light → dark green from start to end, and a soft ring
 *    around each stop grows with the time the truck spent there. The map is shorter once the
 *    trip is done (the list tells the story) and can be opened full screen.
 * Duty trips: several visits to the same site are one pin — "Load 1 · Load 3 · 2 visits".
 */

type Pt = { lat: number; lng: number };

/** Stops at one spot (same site, within ~10 m) — indexes into data.stops. */
interface Spot extends Pt { idx: number[] }
/** Spots drawn as one pin at this zoom. */
interface Cluster extends Pt { idx: number[]; spots: number; key: string }

/** Pins closer than this on screen share one pin, and split again when zoomed in. */
const MERGE_PX = 56;
/** From this zoom every pin carries its name. */
const LABEL_ZOOM = 14.5;

/** "Near Al Quwayiyah · 15:32" — the town once the server has named it, else just the time. */
export function wherePos(pos: NonNullable<PublicTracking['position']>, text: TrackingText): string {
  const at = text.clock(pos.recorded_at);
  return pos.place ? text.t.nearAt(pos.place, at) : text.t.locationAt(at);
}

/** Minutes the truck spent at a done stop (arrived → left), or 0. */
const stayMin = (s: PublicTrackingStop) =>
  s.actual_arrival && s.actual_departure ? Math.max(0, (Date.parse(s.actual_departure) - Date.parse(s.actual_arrival)) / 60_000) : 0;

export interface TrackingMapProps {
  data: PublicTracking;
  text: TrackingText;
  /** The stop's name as the list shows it ("Load 2" on a duty). */
  stopName: (i: number) => string;
  /** A stop picked in the list: the map shows it (`at` makes a repeat pick of the same stop count). */
  focus: { index: number; at: number } | null;
  /** A stop picked on the map: the list opens it. */
  onPick: (index: number) => void;
  expanded: boolean;
  onToggleExpand: () => void;
}

export function TrackingMap({ data, text, stopName, focus, onPick, expanded, onToggleExpand }: TrackingMapProps) {
  const { t } = text;
  const mapRef = useRef<MapRef>(null);
  const phase = data.trip.phase;
  const pos = data.position;
  const live = phase === 'active' || phase === 'planned';
  const duty = !!data.trip.duty_hours;
  const nextIdx = data.next_stop_index;
  const lastIdx = data.stops.length - 1;

  // ── Stops at the same site ────────────────────────────────────────────────
  const spots = useMemo<Spot[]>(() => {
    const out = new Map<string, Spot>();
    data.stops.forEach((s, i) => {
      if (s.lat == null || s.lng == null) return;
      const k = `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
      const g = out.get(k);
      if (g) g.idx.push(i);
      else out.set(k, { lat: s.lat, lng: s.lng, idx: [i] });
    });
    return [...out.values()];
  }, [data.stops]);

  // ── Framing ───────────────────────────────────────────────────────────────
  // Live with a truck: follow it (truck + the stop it's heading for). Otherwise the whole trip.
  const [mode, setMode] = useState<'follow' | 'all'>(() => (phase === 'active' && pos ? 'follow' : 'all'));
  const userMoved = useRef(false);

  const chip = live && nextIdx != null;
  const frame = useCallback((which: 'follow' | 'all' = mode) => {
    const next = nextIdx != null ? data.stops[nextIdx] : null;
    const pts: Pt[] = which === 'follow' && pos
      ? [pos, ...(next && next.lat != null && next.lng != null ? [{ lat: next.lat, lng: next.lng }] : [])]
      : [...spots, ...(pos ? [pos] : [])];
    if (pts.length === 0) return null;
    const lngs = pts.map((p) => p.lng);
    const lats = pts.map((p) => p.lat);
    const wide = window.matchMedia('(min-width: 768px)').matches;
    const side = wide ? 450 : 50;
    // On a phone the map is short: padding is a share of its size (room for the
    // top bar and pin labels above, the card's rounded edge below). A fixed
    // padding taller than the map makes MapLibre give up and leave the map
    // wherever it was — far from the trip.
    const box = mapRef.current?.getContainer();
    const h = box?.clientHeight || Math.max(240, window.innerHeight * 0.36);
    const w = box?.clientWidth || window.innerWidth;
    return {
      bounds: [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]] as [[number, number], [number, number]],
      options: {
        padding: wide
          ? { top: 110, bottom: 60, left: text.rtl ? 80 : side, right: text.rtl ? side : 80 }
          // Bottom: room for the "Next: …" chip when it shows, so it never covers the truck.
          : { top: Math.round(h * 0.3), bottom: Math.round(h * 0.16) + (chip ? 72 : 0), left: Math.round(w * 0.12), right: Math.round(w * 0.16) },
        maxZoom: which === 'follow' ? 14 : 15,
      },
    };
  }, [mode, nextIdx, data.stops, pos, spots, text.rtl, chip]);

  // Framed from the data when the map is created — not on the map's load event,
  // which waits for the basemap tiles and may come late (or never) on a slow line.
  const [initialView] = useState(() => {
    const f = frame();
    return f
      ? { bounds: f.bounds, fitBoundsOptions: f.options }
      : { longitude: SAUDI_CENTER[1], latitude: SAUDI_CENTER[0], zoom: DEFAULT_SAUDI_ZOOM };
  });
  // `target`: the map from its own load event — on load the component ref isn't attached yet.
  const fit = useCallback((animate: boolean, target?: MapLibreMap, which?: 'follow' | 'all') => {
    const map = target ?? mapRef.current?.getMap();
    const f = frame(which);
    if (!map || !f) return;
    map.fitBounds(f.bounds, { ...f.options, duration: animate ? 900 : 0 });
  }, [frame]);

  // Following: the truck moved (a fresh fetch) — keep it in view, unless the customer moved the map.
  useEffect(() => {
    if (mode === 'follow' && !userMoved.current) fit(true);
  }, [pos?.lat, pos?.lng, nextIdx, mode, fit]);

  const onLoad = useCallback((e: { target: MapLibreMap }) => {
    const map = e.target;
    fit(false, map);
    // Once more after the page has settled — the map's box can still change size right after load.
    setTimeout(() => { if (!userMoved.current) fit(false, map); }, 400);
  }, [fit]);
  // Re-frame when the map's box changes size (phone toolbars, full screen) — until the person moves the map.
  const onResize = useCallback(() => { if (!userMoved.current) fit(false); }, [fit]);

  // ── Pins merged at this zoom ──────────────────────────────────────────────
  const [zoom, setZoom] = useState(0);
  const [clusters, setClusters] = useState<Cluster[]>(() => spots.map((s) => ({ ...s, spots: 1, key: s.idx.join('-') })));
  const remerge = useCallback((target?: MapLibreMap) => {
    const map = target ?? mapRef.current?.getMap();
    if (!map) return;
    setZoom(map.getZoom());
    const placed = spots.map((s) => ({ s, p: map.project([s.lng, s.lat]) }));
    const out: { members: typeof placed; x: number; y: number }[] = [];
    for (const item of placed) {
      const c = out.find((k) => Math.hypot(k.x - item.p.x, k.y - item.p.y) < MERGE_PX);
      if (c) c.members.push(item);
      else out.push({ members: [item], x: item.p.x, y: item.p.y });
    }
    setClusters(out.map(({ members }) => {
      const idx = members.flatMap((m) => m.s.idx).sort((a, b) => a - b);
      return {
        lat: members.reduce((n, m) => n + m.s.lat, 0) / members.length,
        lng: members.reduce((n, m) => n + m.s.lng, 0) / members.length,
        idx,
        spots: members.length,
        key: idx.join('-'),
      };
    }));
  }, [spots]);
  useEffect(() => { remerge(); }, [remerge]);

  // ── Map ↔ list ────────────────────────────────────────────────────────────
  const [open, setOpen] = useState<string | null>(null); // a same-site pin's stop list
  const [truckOpen, setTruckOpen] = useState(false);
  const tapAt = useRef(0);
  const flyTo = useCallback((p: Pt, z = 15) => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    userMoved.current = true;
    setMode('all');
    map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), z), duration: 800 });
  }, []);
  useEffect(() => {
    if (!focus) return;
    const s = data.stops[focus.index];
    if (s?.lat != null && s.lng != null) flyTo({ lat: s.lat, lng: s.lng }, 15.5);
  }, [focus, data.stops, flyTo]);

  const pickCluster = (c: Cluster) => {
    tapAt.current = Date.now();
    setTruckOpen(false);
    if (c.spots > 1) {
      // Pins merged at this zoom: zoom in until they split.
      const pts = c.idx.map((i) => data.stops[i]).filter((s) => s.lat != null && s.lng != null) as Array<PublicTrackingStop & Pt>;
      const map = mapRef.current?.getMap();
      if (map && pts.length) {
        userMoved.current = true;
        setMode('all');
        map.fitBounds(
          [[Math.min(...pts.map((p) => p.lng)), Math.min(...pts.map((p) => p.lat))], [Math.max(...pts.map((p) => p.lng)), Math.max(...pts.map((p) => p.lat))]],
          { padding: 70, maxZoom: 17, duration: 800 },
        );
      }
      return;
    }
    if (c.idx.length > 1) return setOpen((k) => (k === c.key ? null : c.key)); // same site: list its stops
    onPick(c.idx[0]);
  };

  // ── Live chip, rings, driven road ─────────────────────────────────────────
  const next = nextIdx != null ? data.stops[nextIdx] : null;
  const eta = data.eta;
  const due = data.trip.phase === 'active' ? data.due ?? null : null;
  const rings = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: data.stops.flatMap((s) => {
      const m = stayMin(s);
      if (s.state !== 'done' || m < 5 || s.lat == null || s.lng == null) return [];
      return [{ type: 'Feature' as const, properties: { m, load: s.type === 'Pickup' ? 1 : 0 }, geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] } }];
    }),
  }), [data.stops]);
  const doneRoad = phase === 'done' && data.path.length >= 2;

  return (
    <>
      <PublicMap
        ref={mapRef}
        initialViewState={initialView}
        onLoad={(e) => { onLoad(e); remerge(e.target); setTimeout(() => remerge(e.target), 450); }}
        onResize={onResize}
        onDragStart={() => { userMoved.current = true; }}
        onZoomStart={(e) => { if (e.originalEvent) userMoved.current = true; }}
        onZoomEnd={() => remerge()}
        onClick={() => { if (Date.now() - tapAt.current > 300) { setTruckOpen(false); setOpen(null); } }}
        controls={
          <>
            {/* Full screen on a phone; on a wide screen the map already fills it. */}
            <MapButton label={expanded ? t.mapSmaller : t.mapFullScreen} onClick={onToggleExpand} className="md:hidden">
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </MapButton>
            {pos && live && (
              <MapButton
                label={t.followTruck}
                active={mode === 'follow' && !userMoved.current}
                onClick={() => { userMoved.current = false; setMode('follow'); fit(true, undefined, 'follow'); }}
              >
                <LocateFixed className="size-4" />
              </MapButton>
            )}
            <MapButton label={t.showAll} onClick={() => { userMoved.current = false; setMode('all'); fit(true, undefined, 'all'); }}>
              <Focus className="size-4" />
            </MapButton>
          </>
        }
      >
        {data.route && (
          <Source id="trk-route" type="geojson" data={line(data.route)}>
            <Layer id="trk-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': phase === 'done' ? '#16a34a' : phase === 'cancelled' ? '#a8a29e' : '#7c3aed',
                'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 13, 6],
                ...(phase === 'done' ? {} : { 'line-dasharray': [2, 1.6] }),
              }} />
          </Source>
        )}
        {data.path.length >= 2 && (
          // The road driven. Finished: light → dark green from start to end, so the map tells the order.
          <Source id="trk-path" type="geojson" data={line(data.path)} lineMetrics>
            <Layer id="trk-path-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={doneRoad
                ? { 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 13, 6], 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#a7f3d0', 1, '#047857'] }
                : { 'line-color': '#94a3b8', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 13, 6] }} />
          </Source>
        )}
        {data.ahead && (
          <Source id="trk-ahead" type="geojson" data={line(data.ahead)}>
            <Layer id="trk-ahead-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': TRACK_BLUE, 'line-width': 12, 'line-opacity': 0.18, 'line-blur': 2 }} />
            <Layer id="trk-ahead-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': TRACK_BLUE, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 13, 7] }} />
          </Source>
        )}
        {rings.features.length > 0 && (
          // Time spent at each stop: a soft ring, bigger the longer the truck stayed (5 min → 2 h+).
          <Source id="trk-rings" type="geojson" data={rings}>
            <Layer id="trk-rings-fill" type="circle"
              paint={{
                'circle-radius': ['interpolate', ['linear'], ['get', 'm'], 5, 16, 30, 24, 120, 38],
                'circle-color': ['case', ['==', ['get', 'load'], 1], '#f59e0b', '#10b981'],
                'circle-opacity': 0.16,
                'circle-stroke-color': ['case', ['==', ['get', 'load'], 1], '#f59e0b', '#10b981'],
                'circle-stroke-width': 1.5,
                'circle-stroke-opacity': 0.5,
              }} />
          </Source>
        )}
        {doneRoad && (
          <Marker longitude={data.path[0][0]} latitude={data.path[0][1]} anchor="center" style={{ zIndex: 4 }}>
            <span title={t.startPoint} className="block size-3.5 rounded-full border-[3px] border-emerald-300 bg-white shadow" />
          </Marker>
        )}
        {clusters.map((c) => (
          <TrackPin
            key={c.key}
            cluster={c}
            data={data}
            text={text}
            stopName={stopName}
            duty={duty}
            showLabel={zoom >= LABEL_ZOOM || c.idx.includes(nextIdx ?? -1) || c.idx.includes(lastIdx) || open === c.key}
            open={open === c.key}
            onTap={() => pickCluster(c)}
            onPickStop={(i) => { setOpen(null); onPick(i); }}
          />
        ))}
        {pos && (
          <Marker
            longitude={pos.lng}
            latitude={pos.lat}
            anchor="center"
            style={{ zIndex: 20, cursor: 'pointer' }}
            onClick={(e) => {
              e.originalEvent.stopPropagation();
              tapAt.current = Date.now();
              setOpen(null);
              if (truckOpen) return setTruckOpen(false);
              setTruckOpen(true);
              flyTo(pos, 10);
            }}
          >
            {/* Location not live: the same truck, calm (no pulse), with the area it's in — it reads as
                progress, never as "lost signal" (owner, 1 Dec: the customer side must not make a quiet
                tracker or a late truck look like a fault). */}
            <TruckPuck heading={pos.moving ? pos.heading_deg : null} live={pos.fresh} calm label={pos.fresh || !pos.place ? null : t.nearPlace(pos.place)} />
          </Marker>
        )}
        {pos && truckOpen && (
          <Marker longitude={pos.lng} latitude={pos.lat} anchor="bottom" offset={[0, -26]} style={{ zIndex: 30 }}>
            <div dir={text.rtl ? 'rtl' : 'ltr'} className="w-max max-w-[240px] rounded-xl bg-white px-3 py-2.5 text-xs shadow-lg ring-1 ring-black/5">
              <p className="font-semibold text-slate-900">{wherePos(pos, text)}</p>
              <a href={`https://www.google.com/maps?q=${pos.lat},${pos.lng}`} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 font-semibold text-blue-600">
                <ExternalLink className="size-3.5" /> {t.openInMaps}
              </a>
            </div>
          </Marker>
        )}
      </PublicMap>
      {/* Live: where the truck is heading, on the map itself. */}
      {live && next && nextIdx != null && (
        <button
          type="button"
          dir={text.rtl ? 'rtl' : 'ltr'}
          onClick={() => onPick(nextIdx)}
          className="absolute start-3 bottom-8 z-10 flex max-w-[calc(100%-5.5rem)] items-center gap-2 rounded-2xl bg-white/95 px-3 py-2 text-start shadow-md ring-1 ring-black/5 backdrop-blur md:bottom-4 md:start-auto md:end-16"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full text-white" style={{ backgroundColor: TRACK_BLUE }}>
            <Navigation className="size-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold text-slate-900">{t.nextStopChip(stopName(nextIdx))}</span>
            <span className="block truncate text-[11px] text-slate-500" dir="ltr">
              {/* The arrival time only — "395 km" made the trip feel long (owner, 18 Dec). */}
              {/* The due time by the TT when the page shows it (TestFlight 19 Dec), else the ETA. */}
              {due && due.stop_index === nextIdx ? `${t.due} ${text.clock(due.at)}` : eta && eta.stop_index === nextIdx ? `~${text.clock(eta.arrival)}` : t.onTheWay}
            </span>
          </span>
        </button>
      )}
    </>
  );
}

function MapButton({ label, onClick, active, className, children }: { label: string; onClick: () => void; active?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'pointer-events-auto flex size-11 items-center justify-center rounded-xl border border-black/5 shadow-md backdrop-blur',
        active ? 'bg-blue-600 text-white' : 'bg-white/90 text-slate-700',
        className,
      )}
    >
      {children}
    </button>
  );
}

/**
 * One pin: the list's numbers, coloured like the list (↑ amber loading, ↓ green offloading,
 * blue = next, outline = still to come) with a ✓ once done. A 44 px tap area.
 */
function TrackPin({ cluster, data, text, stopName, duty, showLabel, open, onTap, onPickStop }: {
  cluster: Cluster; data: PublicTracking; text: TrackingText; stopName: (i: number) => string; duty: boolean;
  showLabel: boolean; open: boolean; onTap: () => void; onPickStop: (i: number) => void;
}) {
  const { t } = text;
  const stops = cluster.idx.map((i) => data.stops[i]);
  const phase = data.trip.phase;
  const isNext = cluster.idx.includes(data.next_stop_index ?? -1);
  const done = stops.every((s) => s.state === 'done');
  const kinds = new Set(stops.map((s) => s.type));
  const kind = kinds.size === 1 ? stops[0].type : 'mixed';
  const bg = phase === 'cancelled' ? 'bg-stone-400'
    : isNext ? '' // TRACK_BLUE, inline
    : done ? (kind === 'Pickup' ? 'bg-amber-500' : kind === 'Dropoff' ? 'bg-emerald-600' : 'bg-slate-700')
    : phase === 'planned' ? 'bg-violet-600'
    : 'bg-white';
  const outline = !isNext && !done && phase !== 'planned' && phase !== 'cancelled';
  const Icon = kind === 'Pickup' ? ArrowUp : kind === 'Dropoff' ? ArrowDown : null;

  const names = [...new Set(cluster.idx.map(stopName))];
  const sameSite = cluster.spots === 1 && cluster.idx.length > 1;
  const name = (names.length <= 2 ? names.join(' · ') : `${names[0]} +${names.length - 1}`)
    + (duty && sameSite ? ` · ${t.visits(cluster.idx.length)}` : '');
  const due = data.trip.phase === 'active' ? data.due ?? null : null;
  const etaText = isNext && due && cluster.idx.includes(due.stop_index) ? `${text.t.due} ${text.clock(due.at)}`
    : isNext && !due && data.eta && cluster.idx.includes(data.eta.stop_index) ? text.clock(data.eta.arrival) : null;

  return (
    <Marker longitude={cluster.lng} latitude={cluster.lat} anchor="bottom" style={{ zIndex: open ? 25 : isNext ? 15 : 5 }}>
      <div className="flex flex-col items-center" dir={text.rtl ? 'rtl' : 'ltr'}>
        {open && (
          // Several stops at one site: pick one.
          <div className="mb-1.5 w-max max-w-[230px] overflow-hidden rounded-xl bg-white text-xs shadow-lg ring-1 ring-black/5">
            {cluster.idx.map((i) => {
              const s = data.stops[i];
              return (
                <button key={i} type="button" onClick={(e) => { e.stopPropagation(); onPickStop(i); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-slate-50 [&+&]:border-t [&+&]:border-slate-100">
                  <span className="w-4 shrink-0 text-[11px] font-semibold text-slate-400 tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{stopName(i)}</span>
                  {s.actual_arrival && <span className="shrink-0 text-slate-500" dir="ltr">{text.time(s.actual_arrival)}</span>}
                </button>
              );
            })}
          </div>
        )}
        {showLabel && !open && (
          <div className="mb-1 flex max-w-[220px] items-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] leading-4 shadow-sm ring-1 ring-black/5">
            <span className={cn('truncate font-medium', done ? 'text-slate-500' : 'text-slate-900')}>{name}</span>
            {etaText && <span className="shrink-0 font-semibold text-blue-600" dir="ltr">· {etaText}</span>}
          </div>
        )}
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onTap(); }}
          aria-label={name}
          className="-m-2 flex min-h-11 min-w-11 items-center justify-center p-2"
        >
          <span
            className={cn(
              'relative flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-full border-[2.5px] px-1.5 text-[11px] font-bold shadow-md',
              outline ? 'border-slate-300 text-slate-600' : 'border-white text-white',
              bg,
            )}
            style={isNext ? { backgroundColor: TRACK_BLUE } : undefined}
          >
            {Icon && cluster.idx.length === 1 && <Icon className="size-3" strokeWidth={3} />}
            <span className="tabular-nums" dir="ltr">{stopNumbersLabel(cluster.idx.map((i) => i + 1))}</span>
            {done && (
              <span className="absolute -end-1.5 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-white ring-1 ring-emerald-500">
                <Check className="size-2.5 text-emerald-600" strokeWidth={4} />
              </span>
            )}
            {isNext && <span className="absolute inset-0 -z-10 animate-ping rounded-full opacity-30" style={{ backgroundColor: TRACK_BLUE }} />}
          </span>
        </button>
        <div className={cn('-mt-0.5 h-2 w-0.5 rounded-full', outline ? 'bg-slate-300' : bg || 'bg-blue-600')} style={isNext ? { backgroundColor: TRACK_BLUE } : undefined} />
      </div>
    </Marker>
  );
}
