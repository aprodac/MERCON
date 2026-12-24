/**
 * Full-screen document viewer, inside the app — no browser.
 *
 * Shows PDFs and photos; swipe sideways (or use ‹ ›) to go to the next
 * document in the same folder / list. Photos pinch to zoom; PDFs scroll
 * through every page and pinch to zoom.
 *
 * - PDF on iOS: the downloaded file in a WebView (the phone's own PDF view).
 * - PDF on Android: Android's WebView can't show PDFs, so the file is drawn
 *   page by page with pdf.js (loaded from cdnjs) from the downloaded copy.
 * - App builds without the WebView module (before it shipped) show a card
 *   with "Open with…" instead, which hands the file to another app on the
 *   phone — still no browser.
 *
 * Footer: Send (the phone's share sheet, for WhatsApp), Open with… (Files,
 * a PDF reader, Print), and an optional extra action from the caller (e.g.
 * Replace / delete on the Documents page).
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Modal, Platform, StatusBar, StyleSheet, Text, TouchableOpacity,
  TurboModuleRegistry, View, useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, ExternalLink, FileText, RefreshCw, Send, X, type LucideIcon } from 'lucide-react-native';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { ZoomableImage } from '@/components/ZoomableImage';
import { cacheDocument, docKind, openWithOtherApp, type CachedFile } from './documentFiles';
import { shareDocumentFiles } from './shareDocuments';

export interface ViewerDocument {
  /** Unique per file — names the cached download. */
  id: string;
  url: string;
  /** E.g. "Driving licence". */
  title: string;
  /** E.g. "Ahmed · Valid until 3 Mar 2027" or "Page 2 of 3". */
  subtitle?: string | null;
  mime?: string | null;
}

interface Props {
  /** null = closed. */
  docs: ViewerDocument[] | null;
  startIndex?: number;
  onClose: () => void;
  /** One more button in the footer for the document on screen, e.g. "Replace". */
  extraAction?: { label: string; icon: LucideIcon; onPress: (doc: ViewerDocument) => void } | null;
}

/** The WebView only when this build has its native part (added 22 Nov 2026); older builds fall back. */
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

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';

/** pdf.js page: every page as a canvas the width of the screen; pinch zooms the page. */
function pdfHtml(base64: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=5, user-scalable=yes">
<style>html,body{margin:0;padding:0;background:#2A2A2E}#pages{padding:8px 0}canvas{display:block;width:100%;background:#fff;margin:0 auto 8px}
#msg{color:#ddd;font:15px -apple-system,Roboto,sans-serif;text-align:center;padding:40px 16px}</style>
<script src="${PDFJS}/pdf.min.js"></script></head><body><div id="msg">Opening the PDF…</div><div id="pages"></div>
<script>
(function(){
  function post(m){ window.ReactNativeWebView && window.ReactNativeWebView.postMessage(m); }
  if (!window.pdfjsLib) { document.getElementById('msg').textContent = 'Couldn’t load the PDF reader. Check the internet connection.'; post('error'); return; }
  pdfjsLib.GlobalWorkerOptions.workerSrc = '${PDFJS}/pdf.worker.min.js';
  var raw = atob('${base64}'); var bytes = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  pdfjsLib.getDocument({ data: bytes }).promise.then(function(pdf){
    document.getElementById('msg').remove();
    var box = document.getElementById('pages'); var ratio = Math.min(window.devicePixelRatio || 2, 3);
    var chain = Promise.resolve();
    for (var n = 1; n <= pdf.numPages; n++) (function(n){
      chain = chain.then(function(){ return pdf.getPage(n); }).then(function(page){
        var base = page.getViewport({ scale: 1 }); var scale = (window.innerWidth / base.width) * ratio;
        var vp = page.getViewport({ scale: scale }); var c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height; box.appendChild(c);
        return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      });
    })(n);
    return chain.then(function(){ post('ready'); });
  }).catch(function(){ document.getElementById('msg').textContent = 'Couldn’t open this PDF.'; post('error'); });
})();
</script></body></html>`;
}

export function DocumentViewer({ docs, startIndex = 0, onClose, extraAction }: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<ViewerDocument>>(null);
  const [index, setIndex] = useState(startIndex);
  const [busy, setBusy] = useState<'send' | 'open' | null>(null);
  /** The height between header and footer: each page gets it exactly (a horizontal list doesn't stretch its pages). */
  const [pageH, setPageH] = useState(0);

  // A new set of documents starts at its own first page.
  const [shownFor, setShownFor] = useState(docs);
  if (docs !== shownFor) {
    setShownFor(docs);
    setIndex(startIndex);
  }

  const count = docs?.length ?? 0;
  const current = docs?.[Math.min(index, Math.max(0, count - 1))];

  const go = (to: number) => {
    if (!docs || to < 0 || to >= docs.length) return;
    setIndex(to);
    list.current?.scrollToIndex({ index: to, animated: true });
  };

  const send = async () => {
    if (!current || busy) return;
    setBusy('send');
    try {
      await shareDocumentFiles([{ id: current.id, url: current.url }], current.title);
    } catch (e: any) {
      Alert.alert('Couldn’t send the document', e?.message ?? 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const openElsewhere = async () => {
    if (!current || busy) return;
    setBusy('open');
    try {
      const file = await cacheDocument(current.id, current.url, current.mime);
      await openWithOtherApp(file, current.title);
    } catch (e: any) {
      Alert.alert('Couldn’t open the document', e?.message ?? 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={!!docs} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <GestureHandlerRootView style={[s.page, { paddingTop: insets.top }]}>
        {/* Header: close, what this is, n of m */}
        <View style={s.head}>
          <TouchableOpacity style={s.round} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <X size={20} color="#FFFFFF" strokeWidth={2.4} />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title} numberOfLines={1}>{current?.title ?? ''}</Text>
            {current?.subtitle ? <Text style={s.sub} numberOfLines={1}>{current.subtitle}</Text> : null}
          </View>
          {count > 1 ? <Text style={s.counter}>{index + 1} of {count}</Text> : null}
        </View>

        {/* The documents, one per page; swipe for the next */}
        <View style={{ flex: 1 }} onLayout={(e) => setPageH(e.nativeEvent.layout.height)}>
        {docs && pageH > 0 ? (
          <FlatList
            ref={list}
            data={docs}
            extraData={index}
            keyExtractor={(d) => d.id}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={Math.min(startIndex, Math.max(0, count - 1))}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            windowSize={3}
            initialNumToRender={1}
            maxToRenderPerBatch={1}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            renderItem={({ item, index: i }) => (
              <View style={{ width, height: pageH }}>
                {/* Only the page on screen and its neighbours load their file. */}
                {Math.abs(i - index) <= 1 ? <DocPage doc={item} onOpenElsewhere={openElsewhere} /> : null}
              </View>
            )}
            style={{ flex: 1 }}
          />
        ) : null}
        </View>

        {/* Footer: ‹ actions › */}
        <View style={[s.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity style={[s.round, index <= 0 && s.off]} disabled={index <= 0} onPress={() => go(index - 1)} accessibilityLabel="Previous document">
            <ChevronLeft size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={s.tools}>
            <Tool icon={Send} label="Send" busy={busy === 'send'} onPress={send} />
            <Tool icon={ExternalLink} label="Open with…" busy={busy === 'open'} onPress={openElsewhere} />
            {extraAction && current ? <Tool icon={extraAction.icon} label={extraAction.label} onPress={() => extraAction.onPress(current)} /> : null}
          </View>
          <TouchableOpacity style={[s.round, index >= count - 1 && s.off]} disabled={index >= count - 1} onPress={() => go(index + 1)} accessibilityLabel="Next document">
            <ChevronRight size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function Tool({ icon: Icon, label, onPress, busy }: { icon: LucideIcon; label: string; onPress: () => void; busy?: boolean }) {
  return (
    <TouchableOpacity style={s.tool} onPress={onPress} disabled={busy} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Icon size={20} color="#FFFFFF" />}
      <Text style={s.toolText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

/** One document: a photo straight away; a PDF (or a file of unknown type) after it downloads. */
function DocPage({ doc, onOpenElsewhere }: { doc: ViewerDocument; onOpenElsewhere: () => void }) {
  const guess = docKind(doc.url, doc.mime);
  const [file, setFile] = useState<CachedFile | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pdfReady, setPdfReady] = useState(false);

  useEffect(() => {
    if (guess === 'image') return;
    let live = true;
    (async () => {
      try {
        const f = await cacheDocument(doc.id, doc.url, doc.mime);
        if (f.kind === 'pdf' && Platform.OS === 'android' && WebView) {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const FileSystem = require('expo-file-system/legacy');
          const b64 = await FileSystem.readAsStringAsync(f.uri, { encoding: 'base64' });
          if (live) setHtml(pdfHtml(b64));
        }
        if (live) setFile(f);
      } catch (e: any) {
        if (live) setError(e?.message ?? 'Couldn’t load the document');
      }
    })();
    return () => { live = false; };
  }, [doc.id, doc.url, doc.mime, guess, attempt]);

  if (guess === 'image' || file?.kind === 'image') {
    return <ZoomableImage uri={file?.uri ?? resolveMediaUrl(doc.url)} style={{ flex: 1 }} />;
  }

  if (error) {
    return (
      <View style={s.center}>
        <FileText size={34} color="#9CA3AF" />
        <Text style={s.msg}>{error}</Text>
        <TouchableOpacity style={s.btn} onPress={() => { setError(null); setAttempt((n) => n + 1); }}>
          <RefreshCw size={16} color="#111" />
          <Text style={s.btnText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!file || (Platform.OS === 'android' && WebView && !html)) {
    return (
      <View style={s.center}>
        <ActivityIndicator color="#FFFFFF" size="large" />
        <Text style={s.msg}>Loading the document…</Text>
      </View>
    );
  }

  if (!WebView) {
    return (
      <View style={s.center}>
        <FileText size={40} color="#E5E7EB" />
        <Text style={[s.msg, { color: '#FFFFFF', fontWeight: '600' }]}>{doc.title}</Text>
        <Text style={s.msg}>Update the app to read PDFs here. For now, open it with another app on the phone.</Text>
        <TouchableOpacity style={s.btn} onPress={onOpenElsewhere}>
          <ExternalLink size={16} color="#111" />
          <Text style={s.btnText}>Open with…</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const cacheDir: string = require('expo-file-system/legacy').cacheDirectory;
  return (
    <View style={{ flex: 1 }}>
      <WebView
        style={{ flex: 1, backgroundColor: '#2A2A2E' }}
        originWhitelist={['*']}
        source={Platform.OS === 'android' ? { html: html!, baseUrl: 'https://localhost/' } : { uri: file.uri }}
        allowingReadAccessToURL={cacheDir}
        allowFileAccess
        allowFileAccessFromFileURLs
        setBuiltInZoomControls
        setDisplayZoomControls={false}
        scalesPageToFit
        onMessage={(e: any) => { if (e?.nativeEvent?.data) setPdfReady(true); }}
        onLoadEnd={() => { if (Platform.OS === 'ios') setPdfReady(true); else setTimeout(() => setPdfReady(true), 8000); }}
        onError={() => setError('Couldn’t show this document')}
      />
      {!pdfReady ? (
        <View style={[StyleSheet.absoluteFill, s.center]} pointerEvents="none">
          <ActivityIndicator color="#FFFFFF" size="large" />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#111114' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.3 },
  title: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  sub: { color: '#A1A1AA', fontSize: 13, marginTop: 1 },
  counter: { color: '#D4D4D8', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.15)' },
  tools: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tool: { flex: 1, maxWidth: 110, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 6, borderRadius: 12 },
  toolText: { color: '#E4E4E7', fontSize: 12, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  msg: { color: '#D4D4D8', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderRadius: 12, paddingHorizontal: 16, height: 44 },
  btnText: { color: '#111', fontSize: 15, fontWeight: '700' },
});
