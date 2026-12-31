/** "New here?": the first pages to learn, each opening its walkthrough. On Home until done or hidden. */
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Check, Play, X } from 'lucide-react-native';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { C } from '../costs/formUi';
import { FIRST_STEPS, PAGE_GUIDES } from './guides';
import { hideFirstSteps, startTour, useFirstSteps } from './helpStore';

export function FirstSteps({ canHide }: { canHide?: boolean }) {
  const { profile } = useAuth();
  const steps = useFirstSteps(profile?.id);
  const path = usePathname();
  const router = useRouter();
  if (!steps) return null;
  const done = FIRST_STEPS.filter((r) => steps.seen.includes(r)).length;
  if (canHide && (steps.hidden || done === FIRST_STEPS.length)) return null;
  const go = (route: string) => { startTour(route); if (route !== path) router.push(route as never); };

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>New here?</Text>
          <Text style={s.sub}>{`Tap a page and we show you around. ${done} of ${FIRST_STEPS.length} done.`}</Text>
        </View>
        {canHide ? <TouchableOpacity onPress={hideFirstSteps} hitSlop={12} accessibilityRole="button" accessibilityLabel="Hide the first steps"><X size={19} color={C.sub} /></TouchableOpacity> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {FIRST_STEPS.map((route) => {
          const seen = steps.seen.includes(route);
          return (
            <TouchableOpacity key={route} style={[s.step, seen && s.seen]} onPress={() => go(route)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Show me ${PAGE_GUIDES[route].title}${seen ? ', done' : ''}`}>
              {seen ? <Check size={15} color="#27500A" strokeWidth={3} /> : <Play size={13} color={C.brand} fill={C.brand} />}
              <Text style={[s.stepText, seen && { color: '#27500A' }]}>{PAGE_GUIDES[route].title}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 18, paddingVertical: 14, gap: 12 },
  head: { flexDirection: 'row', gap: 10, paddingHorizontal: 14 },
  title: { fontSize: 16, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13.5, color: C.sub, marginTop: 2 },
  row: { gap: 8, paddingHorizontal: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, borderRadius: 21, paddingHorizontal: 15, backgroundColor: C.brandSoft },
  seen: { backgroundColor: '#EAF3DE' },
  stepText: { fontSize: 14, fontWeight: '700', color: C.ink },
});
