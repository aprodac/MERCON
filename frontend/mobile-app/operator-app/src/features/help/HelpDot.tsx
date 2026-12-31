/** The small ? beside a page's title. A dot on it: this page has a video you haven't watched. */
import React from 'react';
import { StyleSheet, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { usePathname } from 'expo-router';
import { CircleHelp } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { guideFor } from './guides';
import { openHelp } from './helpStore';
import { useHelpVideos, videosFor } from './useHelpVideos';

export function HelpDot({ style, size = 19 }: { style?: StyleProp<ViewStyle>; size?: number }) {
  const guide = guideFor(usePathname());
  const { videos } = useHelpVideos();
  if (!guide) return null;
  const unwatched = videosFor(guide, videos).own.some((v) => !v.watched);
  return (
    <TouchableOpacity style={[s.btn, style]} onPress={() => openHelp()} hitSlop={10} accessibilityRole="button" accessibilityLabel={unwatched ? 'Help for this page, new video' : 'Help for this page'}>
      <CircleHelp size={size} color={Colors.gray500} strokeWidth={2.2} />
      {unwatched ? <View style={s.dot} /> : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  btn: { width: 26, height: 30, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 3, right: 0, width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.primary, borderWidth: 1.5, borderColor: '#fff' },
});
