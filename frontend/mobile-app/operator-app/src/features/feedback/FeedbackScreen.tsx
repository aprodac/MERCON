/**
 * Route: /feedback: everything the office sent to Linaul, open, acknowledged and fixed, and a
 * button to send more. The same list as the web; superadmins handle it from the details page.
 */
import React, { useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, MessageSquarePlus, Plus, TriangleAlert } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import type { CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { MediaThumb } from '@/components/ZoomableImage';
import { C } from '../costs/formUi';
import { Tag, shadow, u } from '../finance/financeUi';
import { Composer } from './Composer';
import { feedbackApi, feedbackKey, feedbackWhen, statusTag, waitsForSender, type FeedbackRow, type FeedbackStatus } from './feedbackApi';

type Filter = 'All' | FeedbackStatus;
const FILTERS: { key: Filter; dot?: string }[] = [{ key: 'All' }, { key: 'Open', dot: '#D97706' }, { key: 'Acknowledged', dot: '#185FA5' }, { key: 'Fixed', dot: '#3B6D11' }];

export default function FeedbackScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const [filter, setFilter] = useState<Filter>('All');
  const [writing, setWriting] = useState(false);

  const q = useInfiniteQuery({
    queryKey: [...feedbackKey, 'list', filter],
    queryFn: ({ pageParam }) => feedbackApi.list(filter, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (all.length < last.totalPages ? all.length + 1 : undefined),
    refetchOnMount: 'always',
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const counts = q.data?.pages[0]?.counts;
  const countOf = (f: Filter) => (!counts ? '–' : f === 'All' ? counts.Open + counts.Acknowledged + counts.Fixed : counts[f]);

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Feedback" actions={[{ icon: Plus, label: 'Send feedback', onPress: () => setWriting(true) }]} />
      <FlatList
        data={items}
        keyExtractor={(f) => f.id}
        contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => q.refetch()} />}
        onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); }}
        ListHeaderComponent={<FilterChips<Filter> value={filter} onChange={setFilter} items={FILTERS.map((f) => ({ key: f.key, label: f.key, dot: f.dot, count: countOf(f.key) }))} />}
        ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={C.brand} /> : null}
        ListEmptyComponent={q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={110} radius={18} /><SkeletonBlock height={110} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load feedback" subtitle={getApiErrorMessage(q.error)} />
        ) : (
          <View style={u.empty}>
            <View style={u.emptyIcon}><MessageSquarePlus size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{filter === 'All' ? 'No feedback yet' : `Nothing is ${filter.toLowerCase()}`}</Text>
            <Text style={u.emptyText}>Something not working, or an idea? Tap + to send it.</Text>
          </View>
        )}
        renderItem={({ item }) => <Row f={item} mine={item.created_by_id === profile?.id} userId={profile?.id} onPress={() => router.push({ pathname: '/feedback-details', params: { id: item.id } } as never)} />}
      />
      {writing ? <SendSheet onClose={() => setWriting(false)} /> : null}
    </SafeAreaView>
  );
}

function Row({ f, mine, userId, onPress }: { f: FeedbackRow; mine: boolean; userId?: string; onPress: () => void }) {
  const tag = statusTag(f);
  return (
    <TouchableOpacity style={s.card} activeOpacity={0.75} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Feedback ${f.number}, ${tag.text}${f.needs_me ? ', needs you' : ''}: ${f.message}`}>
      <View style={s.top}>
        {f.needs_me ? <View style={s.dot} /> : null}
        <Text style={s.number}>#{f.number}</Text>
        <Tag text={tag.text} tone={tag.tone} />
        {f.errors?.length ? <View style={s.err}><TriangleAlert size={12} color={C.bad} /><Text style={s.errText}>{f.errors.length === 1 ? '1 error' : `${f.errors.length} errors`}</Text></View> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={s.message} numberOfLines={3}>{f.message}</Text>
          <Text style={s.meta} numberOfLines={1}>{`${mine ? 'You' : f.created_by}, ${feedbackWhen(f.createdAt)}${f.page_title ? ` · ${f.page_title}` : ''}`}</Text>
        </View>
        {f.screenshots[0] ? <MediaThumb uri={resolveMediaUrl(f.screenshots[0])} style={s.thumb} position="top" /> : null}
      </View>
      {mine && waitsForSender(f) ? <Text style={s.ask}>Does it work now? Open to answer.</Text> : null}
      {f.last_message ? (
        <View style={s.reply}>
          <MessageCircle size={13} color={C.sub} /><Text style={s.replyText} numberOfLines={1}>{`${f.message_count} · ${f.last_message.created_by_id === userId ? 'You' : f.last_message.created_by}: ${f.last_message.message}`}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function SendSheet({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => feedbackApi.send(text.trim(), photos),
    onSuccess: () => { qc.invalidateQueries({ queryKey: feedbackKey }); onClose(); },
    onError: (e) => setError(getApiErrorMessage(e)),
  });
  const ready = !!text.trim() && !send.isPending;
  // Something typed or attached stays: only an empty sheet closes with a tap outside.
  const outside = () => { if (!text.trim() && !photos.length) onClose(); };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={outside} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={s.sheetTitle}>Send feedback</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button"><Text style={s.cancel}>Cancel</Text></TouchableOpacity>
          </View>
          <Composer tall text={text} onText={setText} photos={photos} onPhotos={setPhotos} onError={setError} placeholder="What went wrong, or what would help?">
            <TouchableOpacity style={[s.send, !ready && { opacity: 0.45 }]} disabled={!ready} onPress={() => { setError(null); send.mutate(); }} accessibilityRole="button">
              {send.isPending ? <ActivityIndicator color="#fff" /> : <Text style={s.sendText}>Send</Text>}
            </TouchableOpacity>
          </Composer>
          {error ? <Text style={s.error}>{error}</Text> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 12 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 8, ...shadow },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.brand },
  number: { fontSize: 13, fontWeight: '800', color: C.sub },
  err: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  errText: { fontSize: 12, fontWeight: '700', color: C.bad },
  message: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { fontSize: 12.5, color: C.sub },
  thumb: { width: 60, height: 60, borderRadius: 10, backgroundColor: C.field },
  ask: { fontSize: 13, fontWeight: '800', color: '#27500A' },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  replyText: { flex: 1, fontSize: 12.5, color: C.ink },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14 },
  sheetTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: C.ink },
  cancel: { fontSize: 15, fontWeight: '700', color: C.sub },
  send: { backgroundColor: C.brand, borderRadius: 12, minHeight: 44, paddingHorizontal: 26, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  error: { color: C.bad, fontSize: 13, fontWeight: '700' },
});
