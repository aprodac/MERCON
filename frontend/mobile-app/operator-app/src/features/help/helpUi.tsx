/** Pieces of Help used in the panel and on the Help page. */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronUp, Play } from 'lucide-react-native';
import type { LearningVideo } from '@mercon/shared-types';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { C } from '../costs/formUi';
import type { GuideTask, PageGuide } from './guides';
import { clock } from './useHelpVideos';

export const Heading = ({ children }: { children: string }) => <Text style={h.heading} accessibilityRole="header">{children}</Text>;

export function Tasks({ tasks }: { tasks: GuideTask[] }) {
  const [open, setOpen] = useState<string | null>(tasks.length === 1 ? tasks[0].title : null);
  return (
    <View style={h.card}>
      {tasks.map((t, i) => {
        const on = open === t.title;
        const Icon = on ? ChevronUp : ChevronDown;
        return (
          <View key={t.title} style={i > 0 && h.line}>
            <TouchableOpacity style={h.row} onPress={() => setOpen(on ? null : t.title)} accessibilityRole="button" accessibilityState={{ expanded: on }}>
              <Text style={h.rowText}>{t.title}</Text><Icon size={18} color={C.faint} />
            </TouchableOpacity>
            {on ? (
              <View style={h.steps}>
                {t.steps.map((step, n) => (
                  <View key={step} style={h.step}>
                    <View style={h.num}><Text style={h.numText}>{n + 1}</Text></View><Text style={h.stepText}>{step}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function Words({ words }: { words: NonNullable<PageGuide['words']> }) {
  return (
    <View style={[h.card, { paddingVertical: 12, gap: 10 }]}>
      {words.map(([word, meaning]) => <Text key={word} style={h.stepText}><Text style={{ fontWeight: '800' }}>{word}: </Text>{meaning}</Text>)}
    </View>
  );
}

export function VideoRow({ video, onPress }: { video: LearningVideo; onPress: () => void }) {
  const thumb = resolveMediaUrl(video.thumbnail_url);
  return (
    <TouchableOpacity style={h.video} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Play ${video.title}${video.watched ? ', watched' : ''}`}>
      <View style={h.thumb}>
        {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <View style={h.play}><Play size={13} color="#fff" fill="#fff" /></View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={h.videoTitle} numberOfLines={2}>{video.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text style={h.meta}>{clock(video.duration_seconds)}</Text>
          {video.watched ? <><Check size={13} color="#27500A" strokeWidth={3} /><Text style={[h.meta, { color: '#27500A' }]}>Watched</Text></> : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export const h = StyleSheet.create({
  heading: { fontSize: 15, fontWeight: '800', color: C.ink, marginBottom: 8 },
  card: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14 },
  line: { borderTopWidth: 1, borderTopColor: C.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 },
  rowText: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink },
  steps: { gap: 10, paddingBottom: 14 },
  step: { flexDirection: 'row', gap: 10 },
  num: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 12, fontWeight: '800', color: C.brandDark },
  stepText: { flex: 1, fontSize: 14.5, lineHeight: 21, color: C.ink },
  video: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 10 },
  thumb: { width: 60, height: 76, borderRadius: 10, overflow: 'hidden', backgroundColor: '#3E3C3D', alignItems: 'center', justifyContent: 'center' },
  play: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  videoTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { fontSize: 13, fontWeight: '600', color: C.sub },
});
