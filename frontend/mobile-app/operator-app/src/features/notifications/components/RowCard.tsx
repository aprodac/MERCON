/**
 * The visual pieces every Notifications row uses instead of a sentence
 * (owner: "descriptions are a headache"):
 *   Faces     — the driver's photo with the customer's logo on its corner
 *   KindPill  — what happened, as a coloured tag with its icon ("Delayed")
 *   TripTags  — trip no. · date · round trip / one-way / duty · 3PL · plate
 *   RouteLine — from → to (+N stops)
 *   People    — driver name and customer name next to small faces
 * All take a TripCard (GET /operator-inbox/cards); without one a row keeps its icon.
 */
import React from 'react';
import { tone as uiTone } from '@/ui/tokens';
import { View, Text, StyleSheet } from 'react-native';
import {
  CalendarCheck, Weight, Zap,
  ArrowRight, Building2, CalendarDays, Clock3, Handshake, MapPin, RotateCcw, Truck, type LucideIcon,
} from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { companyDayKey, inCompanyZone } from '@mercon/mobile-shared/lib/dates';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { CompanyAvatar, initialsOf, niceName, shortName } from '../../trips/create/components/ui';
import type { DriverCard, TripCard } from '../api/notificationsApi';
import { INK, MUTED } from './parts';

export type PillTone = 'red' | 'amber' | 'green' | 'blue' | 'gray' | 'violet' | 'sky';
/** Same colours as every other pill in the app (design system, src/ui/tokens.ts). */
export const PILL: Record<PillTone, { fg: string; bg: string }> = {
  red: { fg: uiTone.red.fg, bg: uiTone.red.bg },
  amber: { fg: uiTone.amber.fg, bg: uiTone.amber.bg },
  green: { fg: uiTone.green.fg, bg: uiTone.green.bg },
  blue: { fg: uiTone.blue.fg, bg: uiTone.blue.bg },
  gray: { fg: uiTone.gray.fg, bg: uiTone.gray.bg },
  violet: { fg: uiTone.violet.fg, bg: uiTone.violet.bg },
  sky: { fg: uiTone.sky.fg, bg: uiTone.sky.bg },
};

/** The driver's photo, the customer's logo on its corner; a lone logo or the icon when that's all there is. */
export function Faces({ driver, customer, size = 46, icon: Icon, tone = 'gray' }: {
  driver?: { name: string; avatar_url: string | null } | null;
  customer?: { name: string; logo_url: string | null } | null;
  size?: number;
  /** Shown when there is no face at all. */
  icon?: LucideIcon;
  tone?: PillTone;
}) {
  const badge = Math.round(size * 0.48);
  if (driver) {
    return (
      <View style={{ width: size + 4, height: size + 4 }}>
        <DriverAvatar initials={initialsOf(driver.name)} avatarUrl={driver.avatar_url} size={size} />
        {customer ? (
          <View style={[f.badge, { borderRadius: badge / 2 + 2, right: -2, bottom: -2 }]}>
            <CompanyAvatar name={customer.name} url={customer.logo_url} size={badge} />
          </View>
        ) : null}
      </View>
    );
  }
  if (customer) {
    return (
      <View style={{ width: size + 4, height: size + 4 }}>
        <CompanyAvatar name={customer.name} url={customer.logo_url} size={size} />
        {Icon ? (
          <View style={[f.iconBadge, { width: badge, height: badge, borderRadius: badge / 2, backgroundColor: PILL[tone].bg }]}>
            <Icon size={badge * 0.55} color={PILL[tone].fg} strokeWidth={2.4} />
          </View>
        ) : null}
      </View>
    );
  }
  return (
    <View style={[f.iconBox, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: PILL[tone].bg }]}>
      {Icon ? <Icon size={size * 0.46} color={PILL[tone].fg} strokeWidth={2.2} /> : null}
    </View>
  );
}

/** Several drivers on one folded row: up to three faces overlapping, then "+N". */
export function FaceStack({ people, size = 30 }: { people: { name: string; avatar_url: string | null }[]; size?: number }) {
  const shown = people.slice(0, 3);
  const more = people.length - shown.length;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((p, i) => (
        <View key={`${p.name}-${i}`} style={[f.stackItem, { marginLeft: i === 0 ? 0 : -size * 0.35, borderRadius: size / 2 + 2 }]}>
          <DriverAvatar initials={initialsOf(p.name)} avatarUrl={p.avatar_url} size={size} />
        </View>
      ))}
      {more > 0 ? <Text style={f.stackMore}>+{more}</Text> : null}
    </View>
  );
}

export function KindPill({ icon: Icon, label, tone }: { icon: LucideIcon; label: string; tone: PillTone }) {
  const c = PILL[tone];
  return (
    <View style={[f.pill, { backgroundColor: c.bg }]}>
      <Icon size={12} color={c.fg} strokeWidth={2.6} />
      <Text style={[f.pillText, { color: c.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Tag({ icon: Icon, text, tone = 'gray', strong }: { icon?: LucideIcon; text: string; tone?: PillTone; strong?: boolean }) {
  const c = PILL[tone];
  return (
    <View style={[f.tag, { backgroundColor: strong ? INK : c.bg }]}>
      {Icon ? <Icon size={11} color={strong ? Colors.white : c.fg} strokeWidth={2.4} /> : null}
      <Text style={[f.tagText, { color: strong ? Colors.white : c.fg }, strong && f.refText]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

/** "Today · 14:30", "Tomorrow · 06:00", "Tue 17 Nov · 09:15" — in the company's time zone. */
export function cardDate(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const time = t.toLocaleTimeString('en-GB', inCompanyZone({ hour: '2-digit', minute: '2-digit', hour12: false }));
  const k = companyDayKey(t);
  const day = k === companyDayKey(now) ? 'Today'
    : k === companyDayKey(now + 86_400_000) ? 'Tomorrow'
      : k === companyDayKey(now - 86_400_000) ? 'Yesterday'
        : t.toLocaleDateString('en-GB', inCompanyZone({ weekday: 'short', day: 'numeric', month: 'short' }));
  return `${day} · ${time}`;
}

/** What kind of trip, as one tag: round trip, a city duty, or one-way. */
function tripType(c: TripCard): { icon: LucideIcon; text: string; tone: PillTone } {
  if (c.duty_hours) return { icon: Clock3, text: `${c.duty_hours} h duty`, tone: 'blue' };
  if (c.round) {
    const back = niceName(c.back);
    return { icon: RotateCcw, text: !back || back === niceName(c.from) ? 'Round trip' : `Back to ${back}`, tone: 'blue' };
  }
  return { icon: ArrowRight, text: 'One-way', tone: 'gray' };
}

export function TripTags({ card, now, date = true, plate = true }: { card: TripCard; now: number; date?: boolean; plate?: boolean }) {
  const type = tripType(card);
  const when = date ? cardDate(card.planned_start ?? card.actual_start, now) : null;
  return (
    <View style={f.tags}>
      {card.ref_id ? <Tag text={card.ref_id} strong /> : null}
      {when ? <Tag icon={CalendarDays} text={when} /> : null}
      {/* What kind of trip, as pictures (UI/UX plan rule 6): Monthly / Extra, duty or round trip, size. */}
      {card.monthly != null ? (card.monthly ? <Tag icon={CalendarCheck} text="Monthly" tone="violet" /> : <Tag icon={Zap} text="Extra" tone="amber" />) : null}
      <Tag icon={type.icon} text={type.text} tone={type.tone} />
      {card.size ? <Tag icon={Weight} text={card.size} /> : null}
      {card.third_party ? <Tag icon={Handshake} text={card.carrier_name ? `3PL · ${niceName(card.carrier_name)}` : '3PL'} tone="amber" /> : null}
      {plate && card.plate ? <Tag icon={Truck} text={card.plate} /> : null}
    </View>
  );
}

export function RouteLine({ card }: { card: TripCard }) {
  const from = niceName(card.from);
  const to = niceName(card.to);
  if (!from && !to) return null;
  const extra = Math.max(0, card.stops - (card.round ? 3 : 2));
  return (
    <View style={f.route}>
      <MapPin size={13} color={Colors.primary} strokeWidth={2.4} />
      <Text style={f.routeText} numberOfLines={1}>
        {card.duty_hours ? from || to : (
          <>
            {from || '?'}
            <Text style={f.arrow}>{'  →  '}</Text>
            {to || '?'}
          </>
        )}
        {extra > 0 && !card.duty_hours ? <Text style={f.via}>{`  +${extra} ${extra === 1 ? 'stop' : 'stops'}`}</Text> : null}
      </Text>
    </View>
  );
}

/** "Ahmed Ali · Shipa": who drives and for whom, in small type next to their faces. */
export function People({ card, driver }: { card?: TripCard | null; driver?: DriverCard | null }) {
  const d = card?.driver ?? driver ?? null;
  const c = card?.customer ?? null;
  if (!d && !c) return null;
  return (
    <View style={f.people}>
      {d ? (
        <View style={f.person}>
          <DriverAvatar initials={initialsOf(d.name)} avatarUrl={d.avatar_url} size={18} />
          <Text style={f.personText} numberOfLines={1}>{shortName(d.name)}</Text>
        </View>
      ) : card?.third_party ? null : card ? (
        <Text style={[f.personText, { color: '#B42318' }]}>No driver</Text>
      ) : null}
      {c ? (
        <View style={[f.person, { flexShrink: 1 }]}>
          {d ? <Building2 size={12} color={MUTED} strokeWidth={2.2} /> : <CompanyAvatar name={c.name} url={c.logo_url} size={18} />}
          <Text style={f.personText} numberOfLines={1}>{niceName(c.name)}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * A row's text with what the tags already show taken out: the trip no.,
 * customer, driver, plate and route are pictures now, so only what's left
 * ("2 h past its start", "link not opened", "4.2 km apart") is still worth reading.
 */
export function stripKnown(detail: string | null | undefined, card?: TripCard | null, driver?: DriverCard | null): string {
  if (!detail) return '';
  if (!card && !driver) return detail;
  const norm = (x?: string | null) => (x ?? '').trim().toLowerCase();
  const known = new Set([
    norm(card?.ref_id), norm(card?.customer?.name), norm(card?.driver?.name), norm(driver?.name), norm(card?.plate),
    norm(card?.carrier_name), norm(card?.from), norm(card?.to),
  ].filter(Boolean));
  return detail
    .split(' · ')
    .map((p) => p.trim())
    .filter((p) => {
      const n = norm(p).replace(/^driver /, '');
      if (!n || known.has(n)) return false;
      // The route ("Riyadh → Jeddah", "Riyadh → Jeddah · round") and "heading to …".
      if (p.includes('→') || /^heading to /i.test(p) || n === 'round') return false;
      return true;
    })
    .join(' · ');
}

/** The title without the trip no. / plate it starts with, now that they're tags: "TRP-0213 is delayed" → "Delayed". */
export function stripRef(title: string, card?: TripCard | null, driver?: DriverCard | null): string {
  if (!card && !driver) return title;
  let t = title;
  for (const x of [card?.ref_id, card?.plate, driver?.name]) {
    if (x && t.toLowerCase().startsWith(x.toLowerCase())) t = t.slice(x.length);
  }
  t = t.replace(/^\s*(\(3PL\))?\s*[:·-]?\s*/, '').replace(/^(is|has)\s+/i, '');
  if (!t) return title;
  return t[0].toUpperCase() + t.slice(1);
}

const f = StyleSheet.create({
  badge: { position: 'absolute', backgroundColor: Colors.white, padding: 2 },
  iconBadge: { position: 'absolute', right: -2, bottom: -2, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Colors.white },
  iconBox: { alignItems: 'center', justifyContent: 'center' },
  stackItem: { backgroundColor: Colors.white, padding: 2 },
  stackMore: { marginLeft: 6, fontSize: 12, fontWeight: '700', color: MUTED },

  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, height: 22, borderRadius: 11, maxWidth: '100%' },
  pillText: { fontSize: 12, fontWeight: '700' },

  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, height: 22, borderRadius: 6 },
  tagText: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  refText: { fontWeight: '800', letterSpacing: 0.3 },

  route: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  routeText: { flex: 1, fontSize: 14, fontWeight: '700', color: INK },
  arrow: { color: '#A1A1AA', fontWeight: '600' },
  via: { fontSize: 12, fontWeight: '600', color: MUTED },

  people: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '60%' },
  personText: { fontSize: 12.5, fontWeight: '600', color: '#52525B' },
});
