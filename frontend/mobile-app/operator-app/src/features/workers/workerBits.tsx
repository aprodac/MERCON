/**
 * The Multi-service look on the phone (phase 5): the states of workers, crews, timesheet days and
 * partner bills come from @mercon/shared-types (multiServiceLook — the same words and colours as
 * the web dashboard) and are drawn with the app's design system (@/ui). Used by Workers, worker
 * details, the crew picker, the timesheet day and the order screen.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import type { Cue, IqamaStatus, Look } from '@mercon/shared-types';
import { StatusPill, Tag, tone as tones, radius, type Tone } from '@/ui';

/** A cue's tone in the app palette: bad red, warn amber, good green, info sky, partner violet, quiet grey. */
export const CUE_TONE: Record<Cue, Tone> = { bad: 'red', warn: 'amber', good: 'green', info: 'sky', partner: 'violet', quiet: 'gray' };

/** A state as a pill (dot + words), or as a tag when it has an icon (what it is: partner, today…). */
export function CuePill({ look, short, icon, size = 'sm' }: { look: Look; short?: boolean; icon?: LucideIcon; size?: 'sm' | 'md' }) {
  const text = short ? look.short : look.label;
  if (icon) return <Tag icon={icon} text={text} tone={CUE_TONE[look.cue]} />;
  return <StatusPill label={text} tone={CUE_TONE[look.cue]} size={size} />;
}

/**
 * Initials on the supplier's colour (violet = a partner's, grey = our own) with a red or amber "!"
 * when the Iqama is expired or due — the same as the web's worker avatar.
 */
export function WorkerAvatar({ name, partner, iqama, size = 46 }: { name: string; partner?: boolean; iqama?: IqamaStatus; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  const t = tones[partner ? 'violet' : 'gray'];
  const warn = iqama === 'expired' ? tones.red.dot : iqama === 'due' ? tones.amber.dot : null;
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: Math.round(size / 3), backgroundColor: t.bg }]}>
      <Text style={[s.initials, { color: t.fg, fontSize: Math.round(size * 0.33) }]}>{initials}</Text>
      {warn ? <View style={[s.badge, { backgroundColor: warn }]}><Text style={s.badgeText}>!</Text></View> : null}
    </View>
  );
}

/** Tinted card colours by cue, for a row that is in that state (a double-booked crew member…). */
export function cueCard(cue: Cue): { backgroundColor: string; borderColor: string } {
  const t = tones[CUE_TONE[cue]];
  return cue === 'quiet' ? { backgroundColor: '#FFFFFF', borderColor: '#E9E9EC' } : { backgroundColor: t.bg, borderColor: t.bg };
}

export const cardRadius = radius.card;

const s = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  initials: { fontWeight: '800' },
  badge: { position: 'absolute', right: -3, top: -3, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', marginTop: -1 },
});
