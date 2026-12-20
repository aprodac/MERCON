/**
 * The operator's "Needs action" list: everything on the fleet that someone has
 * to do something about, most urgent first, each with the one action that
 * handles it. Pure — built from the live map, trips, driver photo updates,
 * document expiries, screenshot reviews, invoices and emergency notifications.
 * Same rules as the web's Operator Inbox (components/dashboard/inbox).
 */
import type { AppNotification } from '@mercon/mobile-shared/lib/notifications';
import { liveTripLateMin, updateHeadline } from '@mercon/shared-types';
import { inCompanyZone } from '@mercon/mobile-shared/lib/dates';
import { needsSending, type DriverUpdate, type ExpiryItem, type LiveUnit, type NotRecordedTrip, type OperatorInvoice, type OperatorTripDocument, type TimeToCheck } from '../../../lib/operator';
import { brandText } from '@mercon/mobile-shared/lib/brand';

export type Urgency = 'now' | 'today' | 'watch';
export type ActionGroup = 'trips' | 'whatsapp' | 'documents' | 'money';

export type ActionKind =
  | 'emergency'
  | 'delayed'
  | 'late-start'
  | 'not-recorded'
  | 'unassigned'
  | 'gps-quiet'
  | 'partner-quiet'
  | 'gps-mismatch'
  | 'photos'
  | 'time-check'
  | 'expiry'
  | 'overdue-invoice';

/** What the card's buttons do; the screen turns these into navigation / calls. */
export type ActionIntent =
  | { type: 'call'; phone: string }
  | { type: 'whatsapp'; phone: string | null; text: string }
  | { type: 'trip'; tripId: string; tab?: 'details' | 'updates' | 'stops'; share?: 'status' | 'delay' | 'update'; assign?: 'driver' | 'truck'; times?: boolean;
      /** With share 'update': the photo set to open the WhatsApp sheet on. */
      update?: string;
      /** Opened from Photos to send: the trip page offers the next set after a send. */
      from?: 'photos' }
  | { type: 'handled'; notificationId: string }
  /** Admin only: mark a trip's stuck screenshots checked (TestFlight 14 Nov). */
  | { type: 'dismissScreens'; tripId: string; ref: string | null }
  | { type: 'driver'; id: string }
  | { type: 'vehicle'; id: string }
  | { type: 'documents'; kind: 'Driver' | 'Vehicle'; owner: string }
  | { type: 'invoices' }
  /** The Not recorded screen (trips a driver never recorded in the app), on one driver's trips. */
  | { type: 'notRecorded'; driverId?: string | null }
  | { type: 'customer'; id: string };

export interface ActionButton {
  label: string;
  intent: ActionIntent;
}

export interface ActionItem {
  key: string;
  kind: ActionKind;
  urgency: Urgency;
  group: ActionGroup;
  title: string;
  detail: string;
  /** When it happened / is due — for "12 min ago", "in 2 h". */
  at: string | null;
  tripId: string | null;
  /** The driver it's about when there's no trip (a driver's expiring licence) — for their photo on the row. */
  driverId?: string | null;
  /** The truck it's about (a truck's expiring document): its picture and its driver, for the row's face. */
  truck?: { plate: string; image: string | null; driver: { name: string; avatar: string | null } | null } | null;
  primary: ActionButton;
  secondary?: ActionButton;
  /** Small thumbnails (driver photos). */
  media?: { id: string; url: string; kind: 'photo' | 'video' }[];
  /** How many things this item stands for (a trip's screenshots to check), when more than one. */
  qty?: number;
}

/** Which trip a document to check is on (GET /documents?entity_type=Trip sends it). */
export interface ReviewTrip {
  ref_id: string | null;
  customer: string | null;
  plate: string | null;
  driver: string | null;
  from: string | null;
  to: string | null;
  round: boolean;
  planned_start: string | null;
}

export interface PartnerWatch {
  id: string;
  ref_id: string | null;
  status: string;
  customer: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  plate: string | null;
  planned_start: string | null;
  last_heard_at: string | null;
  link_sent: boolean;
  link_opened: boolean;
}

export interface ActionSources {
  units: LiveUnit[];
  unassigned: {
    id: string;
    ref_id: string | null;
    planned_start: string | null;
    customer?: { name: string } | null;
    driver?: { first_name?: string | null; last_name?: string | null } | null;
    vehicle?: { plate_number?: string | null } | null;
    is_third_party?: boolean;
    carrier_name?: string | null;
    status: string;
    /** Stops in order, as the trips list sends them — used by the Fleet map's lane search. */
    stops?: { location_lat?: number | null; location_lng?: number | null; location?: { lat?: number | null; lng?: number | null } | null }[] | null;
  }[];
  updates: DriverUpdate[];
  /** Third-party trips on the road / due, with when the partner was last heard from (GET /trips/partner-watch). */
  partners?: PartnerWatch[];
  expiries: ExpiryItem[];
  /** Driver sends whose stop time the office checks — screenshots and our customers' photos (GET /trips/times-to-check). */
  reviews: TimeToCheck[];
  /** The signed-in user is an Admin: offers "Mark checked" on screenshots stuck to check. */
  isAdmin?: boolean;
  invoices: OperatorInvoice[];
  /** Trips from past days the driver never started in the app (GET /trips/not-recorded). */
  notRecorded?: NotRecordedTrip[];
  notifications: AppNotification[];
  now?: number;
}

/** GPS silence on a running trip worth flagging (same as the web). */
export const QUIET_MINUTES = 30;
/** A third-party trip with nothing from the partner (no step, photo or position) this long is flagged. */
export const PARTNER_QUIET_MINUTES = 120;
/** Unassigned trips starting within this window show up. */
const UNASSIGNED_WINDOW_H = 48;
/** A scheduled trip this late to start is flagged. */
const LATE_START_GRACE_MIN = 15;
/** Documents expiring within this many days show up (the rest wait). */
const EXPIRY_DAYS = 7;

export const URGENCY_RANK: Record<Urgency, number> = { now: 0, today: 1, watch: 2 };
/** Within one urgency level: the most serious kind first. */
export const KIND_RANK: Record<ActionKind, number> = {
  emergency: 0, delayed: 1, 'late-start': 2, 'not-recorded': 3, 'gps-quiet': 3, 'partner-quiet': 3, unassigned: 4, photos: 5, 'time-check': 6, expiry: 7, 'gps-mismatch': 8, 'overdue-invoice': 9,
};

/** 05XXXXXXXX → 9665XXXXXXXX, the form wa.me needs; other numbers as typed. */
const saWhatsApp = (p: string | null) => {
  const d = (p ?? '').replace(/[^0-9]/g, '');
  if (!d) return null;
  if (d.startsWith('966')) return d;
  if (d.startsWith('0')) return `966${d.slice(1)}`;
  return d.length === 9 ? `966${d}` : d;
};

const minutesSince = (iso: string | null | undefined, now: number) =>
  iso ? (now - new Date(iso).getTime()) / 60000 : Infinity;

export function durationText(min: number): string {
  if (!Number.isFinite(min)) return '';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 && h < 10 ? ` ${m % 60} min` : ''}`;
  return `${Math.round(h / 24)} days`;
}

const unitName = (u: LiveUnit) => u.vehicle?.plate_number ?? u.driver?.name ?? '';

/** "Khamis Mushayt → Najran → Khamis Mushayt": the trip's places in order, a repeat in a row once. */
function routeName(u: LiveUnit): string | null {
  const names = (u.trip?.stops ?? []).map((s) => s.name?.split(',')[0].trim()).filter((n): n is string => !!n);
  const route = names.filter((n, i) => n !== names[i - 1]).join(' → ');
  return route || null;
}

function nextStopName(u: LiveUnit): string | null {
  const t = u.trip;
  if (!t || t.next_stop_index == null) return null;
  return t.stops[t.next_stop_index]?.name ?? null;
}

/** The one name for each kind of driver photo set, everywhere in the app and in the WhatsApp caption. */
export const STAGE_TITLE: Record<string, string> = {
  loaded: 'Loading photos',
  arrived: 'Arrival photos',
  stop: 'Stop photos',
  delivered: 'Proof of delivery',
  delay: 'Delay photos',
  // Short, and not "Customer-app screenshots" (Lazin #9164; it was cut off in the chip).
  log: 'Screenshots',
  other: 'Photos',
};

/**
 * A photo set's name. A trip log send is the customer-app screenshots on a
 * customer-app trip; on a MERCON trip (every trip runs as a trip log since
 * 30 Oct) it is the loading or delivery photos of its stop.
 */
export function stageTitle(u: { stage: string; screenshots?: boolean; stop?: { type: string } | null }): string {
  if (u.stage === 'log' && u.screenshots === false) {
    const type = u.stop?.type ?? '';
    return /pick|load/i.test(type) ? STAGE_TITLE.loaded : /drop|deliver|unload/i.test(type) ? STAGE_TITLE.delivered : STAGE_TITLE.stop;
  }
  return STAGE_TITLE[u.stage] ?? 'Photos';
}

/**
 * Where a photo set is from (TestFlight 23 Oct: "show which stop and which leg,
 * also loading or offloading"): "Stop 2 · Najran · Leg 1 · Unloading". The
 * loading word is left out when the set's own title already says it.
 */
export function photoSetWhere(u: { stage: string; stop?: { name: string; type: string; sequence: number; leg?: 1 | 2 | null } | null; place?: string | null }, niceName: (n?: string | null) => string): string | null {
  const st = u.stop;
  if (!st) return u.place ? `near ${u.place}` : null;
  const work = /pick|load/i.test(st.type) ? 'Loading' : /drop|deliver|unload/i.test(st.type) ? 'Unloading' : null;
  const titled = u.stage === 'loaded' || u.stage === 'delivered';
  return [`Stop ${st.sequence}`, niceName(st.name) || null, st.leg ? `Leg ${st.leg}` : null, titled ? null : work].filter(Boolean).join(' · ');
}

export function buildActions(src: ActionSources): ActionItem[] {
  const now = src.now ?? Date.now();
  const out: ActionItem[] = [];
  const unitByTrip = new Map(src.units.filter((u) => u.trip).map((u) => [u.trip!.id, u]));
  // Listed under Not recorded (one row per driver) — not again as "hasn't started".
  const notRecordedIds = new Set((src.notRecorded ?? []).map((t) => t.id));

  // 1 · Emergencies raised by a driver, until someone marks them handled.
  for (const n of src.notifications) {
    if (n.type !== 'Emergency' || n.is_read) continue;
    const tripId = n.entity_type === 'Trip' ? n.entity_id ?? null : null;
    const unit = tripId ? unitByTrip.get(tripId) : undefined;
    const phone = unit?.driver?.phone ?? null;
    out.push({
      key: `emergency-${n.id}`,
      kind: 'emergency',
      urgency: 'now',
      group: 'trips',
      // Without a leading emoji — the row's icon already says it.
      title: n.title.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim() || 'Emergency reported',
      detail: n.message,
      at: n.createdAt,
      tripId,
      primary: phone ? { label: 'Call', intent: { type: 'call', phone } } : tripId ? { label: 'Open', intent: { type: 'trip', tripId } } : { label: 'Handled', intent: { type: 'handled', notificationId: n.id } },
      secondary: { label: 'Handled', intent: { type: 'handled', notificationId: n.id } },
    });
  }

  for (const u of src.units) {
    const t = u.trip;
    if (!t) continue;
    const name = unitName(u);
    const phone = u.driver?.phone ?? null;
    const next = nextStopName(u);
    const who = [t.ref_id, t.customer_name].filter(Boolean).join(' · ');

    // 2 · Delayed trips — tell the customer.
    if (t.phase === 'delayed' && t.started !== false) {
      // How late by the TT, as the server judged it — not the next stop's booked time (TestFlight 20 Dec,
      // TRP-0600: "only 29 mins late in leg 2 .. showing 7:45 hour late"; TRP-0554: no time shown).
      const late = liveTripLateMin(t, now);
      const due = late != null ? new Date(now - late * 60000).toISOString() : null;
      out.push({
        key: `delay-${t.id}`,
        kind: 'delayed',
        urgency: 'now',
        group: 'trips',
        title: `${t.ref_id ?? 'Trip'} is delayed`,
        detail: [routeName(u), [name, u.driver?.name].filter(Boolean).join(' · '), next ? `heading to ${next}` : null, t.customer_name].filter(Boolean).join(' · '),
        at: due,
        tripId: t.id,
        primary: { label: 'Notify', intent: { type: 'trip', tripId: t.id, tab: 'updates', share: 'delay' } },
        secondary: phone ? { label: 'Call', intent: { type: 'call', phone } } : undefined,
      });
    }

    // 3 · Should have started but hasn't.
    if (!notRecordedIds.has(t.id) && (t.phase === 'upcoming' || t.started === false) && t.planned_start && minutesSince(t.planned_start, now) > LATE_START_GRACE_MIN) {
      out.push({
        key: `late-${t.id}`,
        kind: 'late-start',
        urgency: 'now',
        group: 'trips',
        title: `${t.ref_id ?? 'Trip'} hasn't started`,
        detail: [`${durationText(minutesSince(t.planned_start, now))} past its start`, routeName(u), name, u.driver?.name, t.customer_name].filter(Boolean).join(' · '),
        at: t.planned_start,
        tripId: t.id,
        primary: phone ? { label: 'Call', intent: { type: 'call', phone } } : { label: 'Open', intent: { type: 'trip', tripId: t.id } },
      });
    }

    // 5 · Truck gone quiet on a running trip.
    const quiet = minutesSince(u.position?.recorded_at, now);
    if (t.phase !== 'upcoming' && t.started !== false && quiet > QUIET_MINUTES) {
      out.push({
        key: `quiet-${t.id}`,
        kind: 'gps-quiet',
        urgency: 'now',
        group: 'trips',
        title: `${name || t.ref_id} has no GPS${Number.isFinite(quiet) ? '' : ' at all'}`,
        detail: [routeName(u), who, u.driver?.name ? `driver ${u.driver.name}` : null].filter(Boolean).join(' · '),
        at: u.position?.recorded_at ?? null,
        tripId: t.id,
        primary: phone ? { label: 'Call', intent: { type: 'call', phone } } : { label: 'Open', intent: { type: 'trip', tripId: t.id } },
      });
    }

    if (u.feeds_gap_m != null && u.feeds_gap_m > 1000) {
      out.push({
        key: `gap-${t.id}`,
        kind: 'gps-mismatch',
        urgency: 'watch',
        group: 'trips',
        title: `${name}: tracker and phone disagree`,
        detail: `${(u.feeds_gap_m / 1000).toFixed(1)} km apart · ${t.ref_id ?? ''}`,
        at: null,
        tripId: t.id,
        primary: phone ? { label: 'Call', intent: { type: 'call', phone } } : { label: 'Open', intent: { type: 'trip', tripId: t.id } },
      });
    }
  }

  // 5b · Third-party trip gone quiet: no step, photo or position from the partner for 2 h
  // (since its start when nothing came yet). Their link or "Add their update" clears it.
  for (const t of src.partners ?? []) {
    const since = t.last_heard_at ?? t.planned_start;
    const quiet = minutesSince(since, now);
    if (!since || quiet < PARTNER_QUIET_MINUTES) continue;
    const ask = `Salam${t.driver_name ? ` ${t.driver_name}` : ''}, ${brandText('MERCON')} here about trip ${t.ref_id ?? ''}. Where is the truck now? Please send a photo${t.link_sent ? ' on the trip link' : ''}.`;
    out.push({
      key: `partner-quiet-${t.id}`,
      kind: 'partner-quiet',
      urgency: 'now',
      group: 'trips',
      title: `${t.ref_id ?? 'Trip'} (3PL): nothing for ${durationText(quiet)}`,
      detail: [
        t.last_heard_at ? null : 'no update yet',
        t.link_sent ? (t.link_opened ? 'link opened' : 'link not opened') : 'no driver link sent',
        t.driver_name, t.plate, t.customer,
      ].filter(Boolean).join(' · '),
      at: since,
      tripId: t.id,
      primary: { label: 'WhatsApp', intent: { type: 'whatsapp', phone: saWhatsApp(t.driver_phone), text: ask } },
      secondary: { label: 'Add update', intent: { type: 'trip', tripId: t.id, tab: 'stops' } },
    });
  }

  // 3b · Trips from past days the driver never recorded in the app (usually done on the road without
  // it). The driver app no longer offers them; the office completes them, or cancels / reassigns.
  const byDriver = new Map<string, NotRecordedTrip[]>();
  for (const t of src.notRecorded ?? []) {
    const k = t.driver?.id ?? 'none';
    byDriver.set(k, [...(byDriver.get(k) ?? []), t]);
  }
  for (const [driverId, trips] of byDriver) {
    const driver = trips[0].driver;
    const n = trips.length;
    out.push({
      key: `not-recorded-${driverId}`,
      kind: 'not-recorded',
      urgency: 'today',
      group: 'trips',
      title: `${driver?.name ?? 'Driver'}: ${n} trip${n === 1 ? '' : 's'} not recorded`,
      detail: [daySpan(trips.map((t) => t.planned_start)), trips.map((t) => t.ref_id).filter(Boolean).slice(0, 3).join(', ') + (n > 3 ? '…' : '')].filter(Boolean).join(' · '),
      at: trips[0].planned_start,
      tripId: n === 1 ? trips[0].id : null,
      driverId: driver?.id ?? null,
      qty: n,
      primary: { label: 'Review', intent: { type: 'notRecorded', driverId: driver?.id ?? null } },
    });
  }

  // 4 · Starting soon with no driver or truck.
  const soon = now + UNASSIGNED_WINDOW_H * 3600_000;
  for (const t of src.unassigned) {
    if (t.is_third_party || ['Completed', 'Cancelled', 'Invoiced'].includes(t.status)) continue;
    const missing = [!t.driver ? 'driver' : null, !t.vehicle ? 'truck' : null].filter(Boolean) as ('driver' | 'truck')[];
    if (missing.length === 0) continue;
    const start = t.planned_start ? new Date(t.planned_start).getTime() : null;
    if (start != null && start > soon) continue;
    const overdue = start != null && start < now;
    out.push({
      key: `unassigned-${t.id}`,
      kind: 'unassigned',
      urgency: overdue || (start != null && start - now < 6 * 3600_000) ? 'now' : 'today',
      group: 'trips',
      title: `${t.ref_id ?? 'Trip'} has no ${missing.join(' or ')}`,
      detail: [t.customer?.name, start == null ? 'no start time' : overdue ? 'should have started' : `starts in ${durationText((start - now) / 60000)}`].filter(Boolean).join(' · '),
      at: t.planned_start,
      tripId: t.id,
      primary: { label: 'Assign', intent: { type: 'trip', tripId: t.id, assign: missing[0] } },
    });
  }

  // 6 · Driver photo sets nobody has sent any of to the customer yet (one photo of a set is enough).
  for (const u of src.updates) {
    if (!needsSending(u)) continue;
    const unsent = u.items.filter((m) => !u.sent_ids.includes(m.id));
    out.push({
      // An update key is only unique within its trip ("<stop>:<stage>").
      key: `photos-${u.trip.id}-${u.key}`,
      kind: 'photos',
      urgency: u.stage === 'delivered' || u.stage === 'delay' ? 'today' : 'watch',
      group: 'whatsapp',
      // The customer's words, like the WhatsApp message ("Loaded at Riyadh"), not our
      // "Customer-app screenshots to send" (Lazin #9164; UI/UX plan phase 2).
      title: updateHeadline(u),
      detail: [u.trip.ref_id, u.customer?.name, `${u.unsent_count} new`].filter(Boolean).join(' · '),
      at: u.latest_at,
      tripId: u.trip.id,
      // Straight to the WhatsApp sheet for this set, and the next set one tap away after it
      // (UI/UX plan phase 2: "finish the job where you started it").
      primary: { label: 'Send', intent: { type: 'trip', tripId: u.trip.id, share: 'update', update: u.key, from: 'photos' } },
      media: unsent.slice(0, 4).map((m) => ({ id: m.id, url: m.url, kind: m.kind })),
    });
  }

  // 7 · Driver sends whose stop time must be confirmed — customer-app screenshots (JD, iMile) and our own
  // customers' photos (Shipa, Horizon…): one Check-timestamp flow for every company (Lazin #9344 / #9848).
  const reviewsByTrip = new Map<string, { count: number; photos: boolean; trip: ReviewTrip | null }>();
  for (const d of src.reviews) {
    if (!d.entity_id) continue;
    const r = reviewsByTrip.get(d.entity_id);
    reviewsByTrip.set(d.entity_id, { count: (r?.count ?? 0) + 1, photos: (r?.photos ?? false) || d.kind === 'photo', trip: r?.trip ?? d.trip ?? null });
  }
  for (const [tripId, { count, photos, trip }] of reviewsByTrip) {
    const u = unitByTrip.get(tripId);
    // Which trip: ref · customer · truck, then the route and start (TestFlight 21 Oct:
    // "show vehicle, company, route, time" — finished trips had only "Driver uses the customer's app").
    const route = trip && (trip.from || trip.to) ? `${trip.from ?? '?'} → ${trip.to ?? '?'}${trip.round ? ' · round' : ''}` : null;
    const when = trip?.planned_start ? new Date(trip.planned_start).toLocaleString('en-GB', inCompanyZone({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })) : null;
    out.push({
      key: `review-${tripId}`,
      kind: 'time-check',
      qty: count,
      urgency: 'today',
      group: 'trips',
      title: `${count} ${photos ? 'photo' : 'screenshot'}${count > 1 ? 's' : ''} · check timestamp`,
      // …and who drove it (TestFlight 1 Nov, Check stop times: "Show driver").
      detail: [trip?.ref_id ?? u?.trip?.ref_id, trip?.customer ?? u?.trip?.customer_name, trip?.driver ?? u?.driver?.name ?? null, trip?.plate ?? (u ? unitName(u) : null), route, when].filter(Boolean).join(' · ') || (photos ? 'Driver sent photos' : 'Driver uses the customer’s app'),
      at: null,
      tripId,
      primary: { label: 'Check', intent: { type: 'trip', tripId, tab: 'stops', times: true } },
      // A screenshot the check sheet can't reach stays here for days (TRP-0213 / 0182): an Admin can clear it
      // (Lazin, TestFlight 14 Nov: "delete option only for admin").
      secondary: src.isAdmin ? { label: 'Mark checked', intent: { type: 'dismissScreens', tripId, ref: trip?.ref_id ?? u?.trip?.ref_id ?? null } } : undefined,
    });
  }

  // 9 · Documents expired / expiring within a week.
  for (const e of src.expiries) {
    if (e.days > EXPIRY_DAYS) continue;
    const expired = e.days < 0;
    const when = expired ? `expired ${Math.abs(e.days)} day${Math.abs(e.days) === 1 ? '' : 's'} ago` : e.days === 0 ? 'expires today' : `expires in ${e.days} day${e.days === 1 ? '' : 's'}`;
    const remind = e.contact
      ? `Hi ${e.contact.name}, your ${e.label} for ${e.entity_name} ${expired ? 'has expired' : `expires on ${new Date(e.expiry_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}. Please renew it and send us the new copy.`
      : '';
    out.push({
      key: `expiry-${e.key}`,
      kind: 'expiry',
      urgency: expired || e.on_trip_ref ? 'today' : 'watch',
      group: 'documents',
      title: `${e.entity_name} · ${e.label}`,
      detail: [when, e.on_trip_ref ? `on trip ${e.on_trip_ref}` : null].filter(Boolean).join(' · '),
      at: e.expiry_date,
      tripId: null,
      driverId: e.entity_type === 'Driver' ? e.entity_id : null,
      truck: e.entity_type === 'Vehicle' ? truckOf(src.units, e.entity_id, e.entity_name) : null,
      primary: e.contact
        ? { label: 'Remind', intent: { type: 'whatsapp', phone: e.contact.phone, text: remind } }
        : e.entity_type === 'Vehicle' ? { label: 'Open', intent: { type: 'vehicle', id: e.entity_id } } : { label: 'Open', intent: { type: 'driver', id: e.entity_id } },
      // Got the renewed copy already? Straight to its folder to upload it (TestFlight: "add option to Add new").
      secondary: { label: 'Add new', intent: { type: 'documents', kind: e.entity_type === 'Vehicle' ? 'Vehicle' : 'Driver', owner: e.entity_id } },
    });
  }

  // 10 · Overdue invoices.
  for (const inv of src.invoices) {
    if (!['Issued', 'PartiallyPaid', 'Overdue'].includes(inv.status) || !inv.due_date) continue;
    const late = minutesSince(inv.due_date, now) / 1440;
    if (late < 1) continue;
    out.push({
      key: `invoice-${inv.id}`,
      kind: 'overdue-invoice',
      urgency: 'watch',
      group: 'money',
      title: `${inv.ref_id ?? 'Invoice'} is ${Math.floor(late)} day${Math.floor(late) === 1 ? '' : 's'} overdue`,
      detail: [inv.customer?.name, `${inv.currency || 'SAR'} ${Math.round(Number(inv.total_amount) || 0).toLocaleString('en-US')}`].filter(Boolean).join(' · '),
      at: inv.due_date,
      tripId: null,
      primary: inv.customerId ? { label: 'Customer', intent: { type: 'customer', id: inv.customerId } } : { label: 'Open', intent: { type: 'invoices' } },
    });
  }

  return out.sort((a, b) => {
    const u = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (u !== 0) return u;
    const k = KIND_RANK[a.kind] - KIND_RANK[b.kind];
    if (k !== 0) return k;
    // Then newest first; items without a time last.
    const ta = a.at ? new Date(a.at).getTime() : 0;
    const tb = b.at ? new Date(b.at).getTime() : 0;
    return tb - ta;
  });
}

/** "5 Dec" or "5–7 Dec" / "29 Nov – 2 Dec": the days a set of trips were planned for (company time zone). */
export function daySpan(starts: (string | null)[]): string {
  const days = starts.filter((d): d is string => !!d).map((d) => new Date(d).getTime()).sort((a, b) => a - b);
  if (!days.length) return '';
  const fmt = (ms: number, o: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleDateString('en-GB', inCompanyZone(o));
  const first = days[0], last = days[days.length - 1];
  const a = fmt(first, { day: 'numeric', month: 'short' }), b = fmt(last, { day: 'numeric', month: 'short' });
  if (a === b) return a;
  const sameMonth = fmt(first, { month: 'short' }) === fmt(last, { month: 'short' });
  return sameMonth ? `${fmt(first, { day: 'numeric' })}–${b}` : `${a} – ${b}`;
}

/** A truck's picture and current driver from the live units, for a document row's face. */
function truckOf(units: LiveUnit[], vehicleId: string, plate: string): NonNullable<ActionItem['truck']> {
  const u = units.find((x) => x.vehicle?.id === vehicleId);
  return {
    plate: u?.vehicle?.plate_number ?? plate,
    image: u?.vehicle?.image_url ?? null,
    driver: u?.driver ? { name: u.driver.name, avatar: u.driver.avatar_url } : null,
  };
}

/** The small time on a row, worded for its kind: "42h late", "in 3h", "10m ago", "expired 2d". */
export function whenLabel(item: ActionItem, now = Date.now()): { text: string; hot: boolean } | null {
  if (!item.at) return null;
  const diffMin = (now - new Date(item.at).getTime()) / 60000;
  if (!Number.isFinite(diffMin)) return null;
  const d = durationText(Math.abs(diffMin)).replace(' days', 'd').replace(' h', 'h').replace(' min', 'm');
  switch (item.kind) {
    case 'delayed':
    case 'not-recorded':
      return { text: `${d} ago`, hot: false };
    case 'late-start':
      return diffMin > 0 ? { text: `${d} late`, hot: true } : { text: `due in ${d}`, hot: false };
    case 'unassigned':
      return diffMin > 0 ? { text: `${d} overdue`, hot: true } : { text: `in ${d}`, hot: diffMin > -360 };
    case 'expiry':
      return diffMin > 0 ? { text: `expired ${d}`, hot: true } : { text: `in ${d}`, hot: false };
    case 'overdue-invoice':
      return { text: `${d} overdue`, hot: false };
    case 'gps-quiet':
      return { text: `${d} silent`, hot: true };
    default:
      return diffMin < 1 ? { text: 'now', hot: false } : { text: `${d} ago`, hot: false };
  }
}
