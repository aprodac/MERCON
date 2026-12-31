/**
 * Route: /feedback-details?id=…: what was sent, the conversation under it, and the next step for
 * whoever is looking: superadmins acknowledge and fix, the sender says whether it works.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { AppTopBar } from '@/components/AppTopBar';
import { MediaThumb } from '@/components/ZoomableImage';
import { notificationsKey } from '@/features/notifications/hooks/useNotifications';
import { DocumentViewer, type ViewerDocument } from '../documents/DocumentViewer';
import { C } from '../costs/formUi';
import { Tag } from '../finance/financeUi';
import { Composer } from './Composer';
import { feedbackApi, feedbackCountKey, feedbackKey, feedbackWhen, senderCannotReply, statusTag, useIsSuperAdmin, waitsForSender, type FeedbackEvent, type FeedbackMessage, type FeedbackThread } from './feedbackApi';

const STEP: Record<FeedbackEvent, { you: string; other: string }> = {
  Open: { you: 'opened this again', other: 'opened this again' },
  Acknowledged: { you: 'have seen this and are working on it', other: 'has seen this and is working on it' },
  Fixed: { you: 'marked this as fixed', other: 'marked this as fixed' },
  Confirmed: { you: 'said it works now', other: 'says it works now' },
  Reopened: { you: 'said it is still a problem', other: 'says it is still a problem' },
};

export default function FeedbackDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { profile } = useAuth();
  const canManage = useIsSuperAdmin();
  const scroll = useRef<ScrollView>(null);
  const [viewer, setViewer] = useState<{ docs: ViewerDocument[]; index: number } | null>(null);

  const q = useQuery({ queryKey: [...feedbackKey, 'item', id], queryFn: () => feedbackApi.get(id), enabled: !!id, refetchOnMount: 'always', refetchInterval: 10_000 });
  const f = q.data;
  const replies = f?.messages.length ?? 0;
  // Reading it cleared its notifications on the server: refresh the menu's number and the bell.
  useEffect(() => {
    if (!f) return;
    qc.invalidateQueries({ queryKey: feedbackCountKey });
    qc.invalidateQueries({ queryKey: notificationsKey });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f?.id, replies, qc]);

  const show = (urls: string[], index: number) => setViewer({ index, docs: urls.map((url, i) => ({ id: `feedback-${url.split('/').pop()}`, url, title: `Feedback #${f?.number}`, subtitle: urls.length > 1 ? `Picture ${i + 1} of ${urls.length}` : null, mime: 'image/jpeg' })) });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feedback' as never));

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title={f ? `Feedback #${f.number}` : 'Feedback'} onBack={back} hideBell />
      {!f ? (
        <View style={{ padding: 14 }}>
          {q.isError ? <EmptyState title="Couldn’t open this feedback" subtitle={getApiErrorMessage(q.error)} /> : <SkeletonBlock height={220} radius={18} />}
        </View>
      ) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView ref={scroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" onContentSizeChange={() => { if (replies) scroll.current?.scrollToEnd({ animated: false }); }}>
            <View style={s.card}>
              <View style={{ flexDirection: 'row' }}><Tag {...statusTag(f)} /></View>
              <Text style={s.message}>{f.message}</Text>
              <Pictures urls={f.screenshots} onOpen={show} large />
              <Text style={s.meta}>{`${f.created_by_id === profile?.id ? 'You' : f.created_by}, ${feedbackWhen(f.createdAt)}${f.page_title ? ` · ${f.page_title}` : ''}`}</Text>
              {canManage && f.browser ? <Text style={s.meta}>{f.browser}</Text> : null}
              {senderCannotReply(f) ? <Text style={s.meta}>Sent from TestFlight by someone without a MERCON login, so they don’t see replies here.</Text> : null}
            </View>
            {canManage && f.errors?.length ? (
              <View style={s.card}>
                <Text style={s.errHead}>{f.errors.length === 1 ? '1 error just before this was sent' : `${f.errors.length} errors just before this was sent`}</Text>
                {f.errors.map((e, i) => (
                  <View key={i}>
                    <Text style={s.err}>{`${e.status ? `${e.status} · ` : ''}${e.message}`}</Text>
                    <Text style={s.meta} selectable>{[e.request, `on ${e.route}`, feedbackWhen(e.at), e.ref && `Ref: ${e.ref}`].filter(Boolean).join(' · ')}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {f.messages.map((m) => <Message key={m.id} m={m} mine={!!profile && m.created_by_id === profile.id} onOpen={show} />)}
          </ScrollView>
          <Answer key={f.id} f={f} canManage={canManage} isSender={f.created_by_id === profile?.id} />
        </KeyboardAvoidingView>
      )}
      <DocumentViewer key={viewer ? `${viewer.docs[0]?.id}-${viewer.index}` : 'closed'} docs={viewer?.docs ?? null} startIndex={viewer?.index ?? 0} onClose={() => setViewer(null)} />
    </SafeAreaView>
  );
}

function Pictures({ urls, onOpen, large }: { urls: string[]; onOpen: (urls: string[], index: number) => void; large?: boolean }) {
  if (!urls.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {urls.map((url, i) => (
        <TouchableOpacity key={i} onPress={() => onOpen(urls, i)} accessibilityRole="imagebutton" accessibilityLabel={`Open picture ${i + 1}`} style={large && urls.length === 1 ? { width: '100%' } : undefined}>
          <MediaThumb uri={resolveMediaUrl(url)} style={large && urls.length === 1 ? s.shotLarge : s.shot} position="top" />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function Message({ m, mine, onOpen }: { m: FeedbackMessage; mine: boolean; onOpen: (urls: string[], index: number) => void }) {
  return (
    <View style={{ gap: 5, alignItems: mine ? 'flex-end' : 'flex-start' }}>
      <Text style={[s.meta, mine && { textAlign: 'right' }]}>
        <Text style={s.who}>{mine ? 'You' : m.created_by}</Text>{m.event ? ` ${STEP[m.event][mine ? 'you' : 'other']}` : ''}, {feedbackWhen(m.createdAt)}
      </Text>
      {m.message || m.screenshots.length ? (
        <View style={[s.bubble, { backgroundColor: m.from_team ? C.brandSoft : '#fff' }]}>
          {m.message ? <Text style={s.bubbleText} selectable>{m.message}</Text> : null}
          <Pictures urls={m.screenshots} onOpen={onOpen} />
        </View>
      ) : null}
    </View>
  );
}

function Answer({ f, canManage, isSender }: { f: FeedbackThread; canManage: boolean; isSender: boolean }) {
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (event?: FeedbackEvent) => feedbackApi.reply(f.id, text.trim(), photos, event),
    onSuccess: (next) => { qc.setQueryData([...feedbackKey, 'item', f.id], next); setText(''); setPhotos([]); },
    onError: (e) => setError(getApiErrorMessage(e)),
    // Also after a failure: someone else may have moved it on in the meantime.
    onSettled: () => qc.invalidateQueries({ queryKey: feedbackKey }),
  });
  const act = (event?: FeedbackEvent) => { setError(null); save.mutate(event); };
  const busy = save.isPending;
  const asks = isSender && waitsForSender(f);
  const canReply = !busy && (!!text.trim() || photos.length > 0);

  return (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {asks ? (
        <View style={s.askBox}>
          <Text style={s.askText}>This is marked as fixed. Does it work now?</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn label="Still a problem" onPress={() => act('Reopened')} disabled={busy} grow />
            <Btn label="Yes, works" tone="good" onPress={() => act('Confirmed')} disabled={busy} grow />
          </View>
        </View>
      ) : null}
      {canManage ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {f.status === 'Open' ? <Btn label="Acknowledge" onPress={() => act('Acknowledged')} disabled={busy} grow /> : <Btn label="Open again" onPress={() => act('Open')} disabled={busy} grow />}
          {f.status !== 'Fixed' ? <Btn label="Mark fixed" tone="good" onPress={() => act('Fixed')} disabled={busy} grow /> : null}
        </View>
      ) : null}
      <Composer text={text} onText={setText} photos={photos} onPhotos={setPhotos} onError={setError} placeholder={asks ? 'Still a problem? Say what happens (optional)' : 'Write a reply'}>
        {busy ? <ActivityIndicator color={C.brand} /> : null}
        <Btn label="Reply" tone="brand" onPress={() => act()} disabled={!canReply} />
      </Composer>
      {error ? <Text style={s.err}>{error}</Text> : null}
    </View>
  );
}

const TONE = { plain: { bg: C.field, fg: C.ink }, good: { bg: '#EAF3DE', fg: '#27500A' }, brand: { bg: C.brand, fg: '#FFFFFF' } };
function Btn({ label, onPress, disabled, tone = 'plain', grow }: { label: string; onPress: () => void; disabled?: boolean; tone?: keyof typeof TONE; grow?: boolean }) {
  return (
    <TouchableOpacity style={[s.btn, grow && { flex: 1 }, { backgroundColor: TONE[tone].bg }, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} accessibilityRole="button">
      <Text style={[s.btnText, { color: TONE[tone].fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 14, gap: 14 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10 },
  message: { fontSize: 16, fontWeight: '600', color: C.ink, lineHeight: 22 },
  meta: { fontSize: 12.5, color: C.sub },
  who: { fontWeight: '800', color: C.ink },
  shot: { width: 96, height: 96, borderRadius: 12, backgroundColor: C.field },
  shotLarge: { width: '100%', height: 190, borderRadius: 12, backgroundColor: C.field },
  errHead: { fontSize: 13, fontWeight: '800', color: C.ink },
  err: { fontSize: 13, fontWeight: '700', color: C.bad },
  bubble: { maxWidth: '86%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  bubbleText: { fontSize: 15, color: C.ink, lineHeight: 20 },
  bar: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 14, paddingTop: 12, gap: 10 },
  askBox: { backgroundColor: '#F3F8EC', borderRadius: 14, padding: 12, gap: 10 },
  askText: { fontSize: 14, fontWeight: '800', color: C.ink },
  btn: { minHeight: 44, borderRadius: 12, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 14.5, fontWeight: '800' },
});
