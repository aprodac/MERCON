/** Help for the page underneath: what it is for, a walkthrough, how-to steps, videos and words. */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, MousePointerClick, X } from 'lucide-react-native';
import { C } from '../costs/formUi';
import { guideFor } from './guides';
import { closeHelp, showVideo, startTour, useHelp } from './helpStore';
import { Heading, Tasks, VideoRow, Words } from './helpUi';
import { useHelpVideos, videosFor } from './useHelpVideos';
import { VideoPlayer } from './VideoPlayer';

export function HelpSheet() {
  const { open, video: picked } = useHelp();
  const { videos } = useHelpVideos();
  const path = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const guide = guideFor(path);
  const { own, related } = videosFor(guide, videos);
  const video = picked ? videos.find((v) => v.id === picked.id) ?? picked : null;
  // Back from a video goes to this page's help, or closes where there is none (the Help page).
  const back = () => (guide ? showVideo(null) : closeHelp());

  return (
    <Modal visible={open} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={video ? back : closeHelp}>
      <Pressable style={s.backdrop} onPress={closeHelp} accessibilityLabel="Close help" />
      <View style={s.sheet}>
        <View style={s.head}>
          {video && guide ? (
            <TouchableOpacity style={s.icon} onPress={back} accessibilityRole="button" accessibilityLabel="Back to help"><ChevronLeft size={22} color={C.ink} /></TouchableOpacity>
          ) : null}
          <Text style={s.title} numberOfLines={1}>{video ? 'Training video' : guide?.title ?? 'Help'}</Text>
          <TouchableOpacity style={s.icon} onPress={closeHelp} accessibilityRole="button" accessibilityLabel="Close help"><X size={20} color={C.ink} /></TouchableOpacity>
        </View>
        <ScrollView key={video?.id ?? path} contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 24 }]}>
          {video ? <VideoPlayer key={video.id} video={video} /> : guide ? (
            <>
              <Text style={s.about}>{guide.about}</Text>
              {guide.parts ? (
                <TouchableOpacity style={s.show} onPress={() => startTour(path)} activeOpacity={0.85} accessibilityRole="button">
                  <MousePointerClick size={19} color="#fff" strokeWidth={2.3} /><Text style={s.showText}>Show me around</Text>
                </TouchableOpacity>
              ) : null}
              {own.length ? <View><Heading>Videos</Heading><View style={{ gap: 8 }}>{own.map((v) => <VideoRow key={v.id} video={v} onPress={() => showVideo(v)} />)}</View></View> : null}
              {guide.tasks ? <View><Heading>How to</Heading><Tasks tasks={guide.tasks} /></View> : null}
              {guide.words ? <View><Heading>Words</Heading><Words words={guide.words} /></View> : null}
              {related.length ? <View><Heading>Related videos</Heading><View style={{ gap: 8 }}>{related.slice(0, 4).map((v) => <VideoRow key={v.id} video={v} onPress={() => showVideo(v)} />)}</View></View> : null}
              <TouchableOpacity style={s.all} onPress={() => { closeHelp(); router.push('/help' as never); }} accessibilityRole="button">
                <Text style={s.allText}>All guides and videos</Text><ChevronRight size={18} color={C.sub} />
              </TouchableOpacity>
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, minHeight: 90, backgroundColor: 'rgba(28,27,28,0.45)' },
  sheet: { maxHeight: '86%', backgroundColor: C.page, borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 20, fontWeight: '800', color: C.ink },
  body: { paddingHorizontal: 16, paddingTop: 4, gap: 20 },
  about: { fontSize: 16, lineHeight: 23, color: C.ink },
  show: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: C.brand },
  showText: { fontSize: 16, fontWeight: '800', color: '#fff' },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 50, borderRadius: 16, paddingHorizontal: 14, backgroundColor: '#fff' },
  allText: { fontSize: 15, fontWeight: '700', color: C.ink },
});
