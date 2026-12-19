/**
 * "Monthly set" choice for a monthly trip, on Create and Edit trip (voice note 19 Dec: a trip
 * made for after midnight landed in the next day's set; "full flexibility while creating and
 * editing"). Automatic = loads before 06:00 count to the day before (shared-types monthlySetDay).
 * Only where the trip is grouped changes — never its times, stops or price.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { dayInZone, monthlySetDay, shiftDay } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { dayTitle } from './monthlySetsModel';

export interface SetDayChoice { key: string; label: string; sub: string; value: string | null }

/** The choices for a trip loading at `loadIso`: automatic, day before, loading day, day after (+ a kept odd one). */
export function setDayChoices(loadIso: string | null, tz: string, current: string | null): SetDayChoice[] {
  if (!loadIso || Number.isNaN(Date.parse(loadIso))) return [];
  const loadDay = dayInZone(loadIso, tz);
  const auto = monthlySetDay(loadIso, tz);
  const out: SetDayChoice[] = [{ key: 'auto', label: 'Automatic', sub: `${dayTitle(auto)}’s set`, value: null }];
  const days = [shiftDay(loadDay, -1), loadDay, shiftDay(loadDay, 1)];
  if (current && !days.includes(current)) days.push(current);
  for (const d of days) {
    const rel = d === loadDay ? 'loading day' : d === shiftDay(loadDay, -1) ? 'day before' : d === shiftDay(loadDay, 1) ? 'day after' : 'chosen';
    out.push({ key: d, label: `${dayTitle(d)}’s set`, sub: rel, value: d });
  }
  return out;
}

export function SetDayPicker({ loadIso, tz, value, onChange, locked }: {
  loadIso: string | null; tz: string; value: string | null; onChange: (v: string | null) => void; locked?: boolean;
}) {
  const choices = setDayChoices(loadIso, tz, value);
  if (!choices.length) return <Text style={st.hint}>Pick the loading date first.</Text>;
  const auto = monthlySetDay(loadIso!, tz);
  // Choosing the day it falls in anyway is the same as automatic.
  const selected = value && value !== auto ? value : null;
  return (
    <View style={{ gap: 8 }}>
      <View style={st.wrap}>
        {choices.filter((c) => c.value !== auto || c.key === 'auto').map((c) => {
          const on = (c.value ?? null) === selected;
          return (
            <TouchableOpacity key={c.key} style={[st.chip, on && st.chipOn, locked && { opacity: 0.5 }]} disabled={locked}
              onPress={() => onChange(c.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Text style={[st.label, on && st.labelOn]}>{c.label}</Text>
              <Text style={[st.sub, on && st.subOn]}>{c.sub}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={st.hint}>
        {selected
          ? `Shows in ${dayTitle(selected)}’s set. Times, stops and price stay the same.`
          : 'Automatic: loads before 06:00 count to the day before. Pick a day to put it in another set.'}
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: '#E3E5EA', backgroundColor: '#fff', minWidth: 104 },
  chipOn: { borderColor: '#7651D6', backgroundColor: '#F3EEFD' },
  label: { fontSize: 13.5, fontWeight: '800', color: '#3E3C3D' },
  labelOn: { color: '#5B39BF' },
  sub: { fontSize: 11.5, color: Colors.gray500, marginTop: 1 },
  subOn: { color: '#7651D6' },
  hint: { fontSize: 12, color: Colors.gray500 },
});
