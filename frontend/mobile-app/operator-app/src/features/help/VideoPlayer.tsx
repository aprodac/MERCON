/**
 * Plays a training video inside the app, in the WebView the document viewer already uses, so no new
 * native module is needed. App builds without it open the video in the phone's browser.
 */
import React, { useMemo, useRef } from 'react';
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, TurboModuleRegistry, View } from 'react-native';
import { Check, Play } from 'lucide-react-native';
import type { LearningVideo } from '@mercon/shared-types';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { fileOrigin } from '@mercon/mobile-shared/lib/api';
import { C } from '../costs/formUi';
import { clock, useMarkWatched } from './useHelpVideos';

const WebView: any = (() => {
  try {
    if (!TurboModuleRegistry.get('RNCWebViewModule')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview');
    return mod.WebView ?? mod.default ?? null;
  } catch {
    return null;
  }
})();

const attr = (url: string) => url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const page = (url: string, poster: string | null) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#1C1B1C}video{width:100%;height:100%;object-fit:contain}</style></head><body>
<video id="v" src="${attr(url)}"${poster ? ` poster="${attr(poster)}"` : ''} controls playsinline autoplay></video>
<script>var v=document.getElementById('v'),told=false;
function tell(){if(!told){told=true;window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('watched')}}
v.addEventListener('timeupdate',function(){if(v.duration&&v.currentTime>v.duration*0.9)tell()});v.addEventListener('ended',tell);</script></body></html>`;

export function VideoPlayer({ video }: { video: LearningVideo }) {
  const url = resolveMediaUrl(video.video_url);
  const web = useRef<any>(null);
  const watched = useMarkWatched();
  const source = useMemo(() => ({ html: page(url ?? '', resolveMediaUrl(video.thumbnail_url)), baseUrl: fileOrigin() }),
    // One page per video: a refreshed link must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [video.id]);
  const done = () => { if (!video.watched) watched.mutate(video.id); };
  const jump = (at: number) => {
    if (WebView) web.current?.injectJavaScript(`v.currentTime=${Number(at)};v.play();true;`);
    else if (web.current) { web.current.currentTime = at; void web.current.play(); }
  };

  return (
    <View style={{ gap: 14 }}>
      <View style={s.frame}>
        {WebView ? (
          <WebView ref={web} source={source} originWhitelist={['*']} style={s.fill} scrollEnabled={false}
            allowsInlineMediaPlayback allowsFullscreenVideo mediaPlaybackRequiresUserAction={false}
            onMessage={(e: any) => { if (e?.nativeEvent?.data === 'watched') done(); }} />
        ) : Platform.OS === 'web' ? (
          React.createElement('video', { ref: web, src: url, controls: true, autoPlay: true, onEnded: done, style: { width: '100%', height: '100%', objectFit: 'contain' } })
        ) : (
          <TouchableOpacity style={s.open} onPress={() => { if (url) { void Linking.openURL(url); done(); } }} accessibilityRole="button">
            <Play size={30} color="#fff" fill="#fff" /><Text style={s.openText}>Play the video</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={{ gap: 4 }}>
        <Text style={s.title}>{video.title}</Text>
        {video.description ? <Text style={s.text}>{video.description}</Text> : null}
        {video.watched ? <View style={s.watched}><Check size={14} color="#27500A" strokeWidth={3} /><Text style={s.watchedText}>Watched</Text></View> : null}
      </View>
      {video.steps.length ? (
        <View style={s.card}>
          {video.steps.map((step, i) => (
            <TouchableOpacity key={`${step.at}-${i}`} style={[s.step, i > 0 && s.line]} onPress={() => jump(step.at)} accessibilityRole="button" accessibilityLabel={`Go to ${step.title}`}>
              <Text style={s.at}>{clock(step.at)}</Text><Text style={s.stepText}>{step.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { height: 420, borderRadius: 18, overflow: 'hidden', backgroundColor: '#1C1B1C' },
  fill: { flex: 1, backgroundColor: '#1C1B1C' },
  open: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  openText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  text: { fontSize: 14.5, lineHeight: 21, color: C.sub },
  watched: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  watchedText: { fontSize: 13, fontWeight: '700', color: '#27500A' },
  card: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  line: { borderTopWidth: 1, borderTopColor: C.line },
  at: { width: 40, fontSize: 13.5, fontWeight: '800', color: C.brand, fontVariant: ['tabular-nums'] },
  stepText: { flex: 1, fontSize: 14.5, fontWeight: '600', color: C.ink },
});
