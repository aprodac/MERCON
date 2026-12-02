/**
 * Route: /leave — driver leave (module `driver-leave`): requests from the driver app to approve or
 * turn down, approved leave coming up, and everything else. Adding leave and the drivers × days
 * calendar are on the web (Fleet → Driver availability).
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, Truck } from 'lucide-react-native';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { LEAVE_COLOR, leaveApi, type Leave } from '@mercon/mobile-shared/lib/leave';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { tap } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C, ConfirmSheet } from '../costs/formUi';
import { Hero, HeroStat, MONO, Tag, shadow, u } from '../finance/financeUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Tab = 'Requested' | 'Upcoming' | 'All';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'Requested', label: 'Requests', dot: '#D97706' },
  { key: 'Upcoming', label: 'Coming up', dot: '#7C3AED' },
  { key: 'All', label: 'All' },
];

const statusTag = (l: Leave): { text: string; tone: 'good' | 'warn' | 'bad' | 'muted' | 'info' } =>
  l.status === 'Requested' ? { text: 'Waiting', tone: 'warn' }
    : l.status === 'Approved' ? (l.state === 'now' ? { text: 'On leave now', tone: 'info' } : l.state === 'past' ? { text: 'Taken', tone: 'muted' } : { text: 'Approved', tone: 'good' })
      : l.status === 'Rejected' ? { text: 'Not approved', tone: 'bad' } : { text: 'Cancelled', tone: 'muted' };

export default function LeaveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('Requested');
  const [search, setSearch] = useState('');
  const [rejecting, setRejecting] = useState<Leave | null>(null);
  const [cancelling, setCancelling] = useState<Leave | null>(null);
  const [error, setError] = useState<string | null>(null);

  const q = useQuery({ queryKey: ['driver-leave', tab], queryFn: () => leaveApi.list(tab) });
  const counts = q.data?.counts;
  const shown = useMemo(() => (q.data?.items ?? []).filter((l) => matchesSearch(search, [l.driver.name, l.driver.ref ?? '', l.type_label, l.reason ?? ''])), [q.data, search]);

  const act = useMutation({
    mutationFn: (job: () => Promise<Leave>) => job(),
    onSuccess: () => { setError(null); setRejecting(null); setCancelling(null); qc.invalidateQueries({ queryKey: ['driver-leave'] }); },
    onError: (e) => setError(getApiErrorMessage(e)),
  });

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Driver leave" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        <Hero>
          <Text style={u.heroLabel}>Waiting for you</Text>
          <Text style={[u.heroAmount, MONO]}>{counts ? String(counts.requested) : '…'}</Text>
          <Text style={u.heroFoot}>{counts ? (counts.requested ? 'Leave requests from drivers' : 'No requests waiting') : ' '}</Text>
          <View style={u.heroStats}>
            <HeroStat label="On leave today" value={counts ? String(counts.on_leave_today) : '–'} tone={counts?.on_leave_today ? 'warn' : undefined} />
            <HeroStat label="Coming up" value={counts ? String(counts.upcoming) : '–'} />
          </View>
        </Hero>

        <FilterChips<Tab> value={tab} onChange={setTab} items={TABS.map((t) => ({ key: t.key, label: t.label, dot: t.dot, count: t.key === 'Requested' ? counts?.requested ?? '–' : t.key === 'Upcoming' ? counts?.upcoming ?? '–' : '' }))} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search driver" />
        {!!error && <Text style={s.error}>{error}</Text>}

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={120} radius={18} /><SkeletonBlock height={120} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState title="Couldn’t load leave" subtitle={getApiErrorMessage(q.error)} />
        ) : !shown.length ? (
          <View style={u.empty}>
            <View style={u.emptyIcon}><CalendarDays size={26} color={C.brand} /></View>
            <Text style={u.emptyTitle}>{search ? 'Nothing matches' : tab === 'Requested' ? 'No requests waiting' : 'No leave here'}</Text>
            <Text style={u.emptyText}>Drivers ask in the driver app. Add leave yourself on the web: Fleet → Driver availability.</Text>
          </View>
        ) : shown.map((l) => (
          <LeaveCard key={l.id} l={l} busy={act.isPending}
            onApprove={() => { tap(); act.mutate(() => leaveApi.approve(l.id)); }}
            onReject={() => setRejecting(l)}
            onCancel={() => setCancelling(l)}
            onTrip={(ref) => router.push({ pathname: '/trip-details', params: { id: ref } })} />
        ))}
      </ScrollView>

      <RejectSheet key={rejecting?.id ?? 'none'} leave={rejecting} busy={act.isPending} onClose={() => setRejecting(null)} onSend={(note) => rejecting && act.mutate(() => leaveApi.reject(rejecting.id, note))} />
      <ConfirmSheet visible={!!cancelling} title="Cancel this leave?" text={cancelling ? `${cancelling.driver.name}: ${cancelling.type_label.toLowerCase()} ${cancelling.range_text}. The driver is told, and the days are free for trips again.` : ''}
        yes="Cancel leave" onYes={() => cancelling && act.mutate(() => leaveApi.cancel(cancelling.id))} onNo={() => setCancelling(null)} />
    </SafeAreaView>
  );
}

function LeaveCard({ l, busy, onApprove, onReject, onCancel, onTrip }: { l: Leave; busy: boolean; onApprove: () => void; onReject: () => void; onCancel: () => void; onTrip: (ref: string) => void }) {
  const c = LEAVE_COLOR[l.type];
  const tag = statusTag(l);
  return (
    <View style={[s.card, (l.status === 'Rejected' || l.status === 'Cancelled') && { opacity: 0.65 }]}>
      <View style={s.cardTop}>
        <Face kind="driver" name={l.driver.name} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{l.driver.name}</Text>
          <Text style={[s.typeText, { color: c.fg }]}>{l.type_label}</Text>
        </View>
        <Tag text={tag.text} tone={tag.tone} />
      </View>
      <View style={[s.rangeBox, { backgroundColor: c.bg }]}>
        <CalendarDays size={16} color={c.fg} />
        <Text style={[s.range, MONO]}>{`${l.range_text} ${l.start_date.slice(0, 4)}`}</Text>
        <Text style={s.days}>{`${l.days} day${l.days === 1 ? '' : 's'}`}</Text>
      </View>
      {(l.from_driver || l.reason) ? (
        <Text style={s.reason} numberOfLines={3}>
          {l.from_driver ? <Text style={s.fromApp}>From the driver app{l.reason ? ' · ' : ''}</Text> : null}
          {l.reason ? `“${l.reason}”` : ''}
        </Text>
      ) : null}
      {l.decision_note ? <Text style={s.note}>Note: {l.decision_note}</Text> : null}
      {l.trips && l.trips.length > 0 ? (
        <View style={s.warn}>
          <View style={s.warnHead}><AlertTriangle size={13} color="#854F0B" /><Text style={s.warnText}>{`${l.trips.length} trip${l.trips.length === 1 ? '' : 's'} booked on these days ${l.status === 'Approved' ? 'need' : 'would need'} another driver`}</Text></View>
          <View style={s.tripRow}>
            {l.trips.map((t) => (
              <TouchableOpacity key={t.id} style={s.tripChip} onPress={() => onTrip(t.id)}>
                <Truck size={12} color={C.ink} /><Text style={s.tripText}>{t.ref}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
      {l.status === 'Requested' ? (
        <View style={s.actions}>
          <TouchableOpacity style={[s.btn, s.btnGhost]} onPress={onReject} disabled={busy}><Text style={s.btnGhostText}>Don’t approve</Text></TouchableOpacity>
          <TouchableOpacity style={[s.btn, s.btnMain]} onPress={onApprove} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnMainText}>Approve</Text>}
          </TouchableOpacity>
        </View>
      ) : l.status === 'Approved' && l.state !== 'past' ? (
        <TouchableOpacity style={[s.btn, s.btnGhost, { alignSelf: 'flex-start', paddingHorizontal: 16 }]} onPress={onCancel}><Text style={[s.btnGhostText, { color: C.bad }]}>Cancel leave</Text></TouchableOpacity>
      ) : null}
    </View>
  );
}

function RejectSheet({ leave, busy, onClose, onSend }: { leave: Leave | null; busy: boolean; onClose: () => void; onSend: (note: string) => void }) {
  // Remounted per leave (key), so the note starts empty each time.
  const [note, setNote] = useState('');
  return (
    <Modal visible={!!leave} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={onClose} />
        <View style={s.sheet}>
          <Text style={s.sheetTitle}>Don’t approve?</Text>
          {leave ? <Text style={s.sheetSub}>{`${leave.driver.name}: ${leave.type_label.toLowerCase()} ${leave.range_text}`}</Text> : null}
          <Text style={s.label}>Note for the driver (optional)</Text>
          <TextInput value={note} onChangeText={setNote} placeholder="e.g. Busy week, try the week after" placeholderTextColor={C.faint} style={s.input} multiline maxLength={500} />
          <View style={s.actions}>
            <TouchableOpacity style={[s.btn, s.btnGhost]} onPress={onClose}><Text style={s.btnGhostText}>Go back</Text></TouchableOpacity>
            <TouchableOpacity style={[s.btn, { backgroundColor: C.bad }]} onPress={() => onSend(note.trim())} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnMainText}>Don’t approve</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  error: { color: C.bad, fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  typeText: { fontSize: 12.5, fontWeight: '800', marginTop: 1 },
  rangeBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  range: { flex: 1, fontSize: 16, fontWeight: '800', color: C.ink },
  days: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  reason: { fontSize: 13, color: C.ink },
  fromApp: { fontWeight: '700', color: C.sub },
  note: { fontSize: 12.5, color: C.sub },
  warn: { backgroundColor: '#FAEEDA', borderRadius: 12, padding: 10, gap: 8 },
  warnHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  warnText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#854F0B' },
  tripRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tripChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  tripText: { fontSize: 12, fontWeight: '800', color: C.ink },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  btnMain: { backgroundColor: C.brand },
  btnMainText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  btnGhost: { backgroundColor: C.field },
  btnGhostText: { color: C.ink, fontSize: 15, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 10 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: C.ink },
  sheetSub: { fontSize: 14, color: C.sub },
  label: { fontSize: 12, fontWeight: '700', color: C.sub, marginTop: 4 },
  input: { borderRadius: 12, backgroundColor: C.field, padding: 12, minHeight: 70, fontSize: 15, color: C.ink, textAlignVertical: 'top' },
});
