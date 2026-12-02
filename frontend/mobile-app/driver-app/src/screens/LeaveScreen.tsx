/**
 * Route /leave — the driver's own leave (server module `driver-leave`): what's approved, what's
 * waiting for the office, and a sheet to ask for days off. Approve / reject happens in the office.
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, CalendarDays, CalendarOff, CalendarPlus, Clock, MessageSquare, X } from 'lucide-react-native';
import { Colors, Radius, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { useLanguage } from '@mercon/mobile-shared/lib/language-context';
import { flipInRTL } from '@mercon/mobile-shared/lib/rtl';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import {
  LEAVE_COLOR, LEAVE_STATUS_KEY, LEAVE_TYPES, LEAVE_TYPE_KEY, addDays, daySpan, fromPickerDate, isModuleOff, localToday, myLeaveApi, toPickerDate,
  type Leave, type LeaveType,
} from '@mercon/mobile-shared/lib/leave';
import { showToast } from '../components/AppToast';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

const STATUS_COLOR: Record<Leave['status'], { fg: string; bg: string }> = {
  Requested: { fg: '#B45309', bg: '#FEF3C7' },
  Approved: { fg: '#15803D', bg: '#DCFCE7' },
  Rejected: { fg: '#B91C1C', bg: '#FEE2E2' },
  Cancelled: { fg: '#52525B', bg: '#F4F4F5' },
};

export default function LeaveScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const [items, setItems] = useState<Leave[]>([]);
  const [today, setToday] = useState(localToday());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askKey, setAskKey] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const d = await myLeaveApi.list();
      setItems(d.items); setToday(d.today);
    } catch (e) {
      if (isModuleOff(e)) setOff(true); else setError(getApiErrorMessage(e));
    } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups = useMemo(() => ({
    waiting: items.filter((l) => l.status === 'Requested').sort((a, b) => a.start_date.localeCompare(b.start_date)),
    coming: items.filter((l) => l.status === 'Approved' && l.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date)),
    past: items.filter((l) => !(l.status === 'Requested' || (l.status === 'Approved' && l.end_date >= today))),
  }), [items, today]);
  const now = groups.coming.find((l) => l.start_date <= today);
  const next = groups.coming[0];

  const takeBack = async (l: Leave) => {
    setBusyId(l.id);
    try { await myLeaveApi.takeBack(l.id); showToast(t('leave_taken_back', 'Request taken back')); await load(); }
    catch (e) { showToast(getApiErrorMessage(e), 'error'); }
    finally { setBusyId(null); }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.gray100 }}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.white} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} activeOpacity={0.8} onPress={() => router.back()} accessibilityLabel="Back">
          <ArrowLeft size={22} color={Colors.gray900} strokeWidth={2.2} style={flipInRTL} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('title_my_leave', 'My leave')}</Text>
        <View style={{ width: 40 }} />
      </View>

      {off ? (
        <View style={styles.center}><CalendarOff size={36} color={Colors.gray400} /><Text style={styles.emptyText}>{t('leave_none', 'No leave booked')}</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={loading && items.length > 0} onRefresh={withRefreshHaptic(load)} />}>
          {/* Summary */}
          <View style={styles.hero}>
            <View style={styles.heroIcon}><CalendarDays size={22} color={Colors.white} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>
                {now ? t('leave_on_now', 'You are on leave until {date}').replace('{date}', now.range_text.split(/[–-]/).pop()!.trim())
                  : next ? t('leave_next', 'Next leave: {range}').replace('{range}', next.range_text)
                    : t('leave_none', 'No leave booked')}
              </Text>
              {(now ?? next) && <Text style={styles.heroSub}>{t(LEAVE_TYPE_KEY[(now ?? next)!.type], (now ?? next)!.type_label)}</Text>}
            </View>
          </View>

          <TouchableOpacity style={styles.askBtn} activeOpacity={0.85} onPress={() => { setAskKey((k) => k + 1); setAsking(true); }}>
            <CalendarPlus size={20} color={Colors.white} />
            <Text style={styles.askText}>{t('leave_ask', 'Ask for leave')}</Text>
          </TouchableOpacity>
          <Text style={styles.hint}>{t('leave_hint', 'The office approves or rejects your request. You get a notification.')}</Text>

          {loading && items.length === 0 ? <ActivityIndicator color={Colors.primary} style={{ marginTop: Spacing['2xl'] }} />
            : error ? <Text style={styles.emptyText}>{error}</Text>
              : items.length === 0 ? <Text style={styles.emptyText}>{t('leave_empty', 'You have not asked for leave yet')}</Text>
                : (
                  <>
                    <Section title={t('leave_section_waiting', 'Waiting for the office')} items={groups.waiting} busyId={busyId} onTakeBack={takeBack} />
                    <Section title={t('leave_section_coming', 'Coming up')} items={groups.coming} />
                    <Section title={t('leave_section_past', 'Earlier')} items={groups.past} muted />
                  </>
                )}
        </ScrollView>
      )}

      <AskSheet key={askKey} visible={asking} today={today} onClose={() => setAsking(false)} onSent={() => { setAsking(false); showToast(t('leave_sent', 'Request sent to the office')); load(); }} />
    </SafeAreaView>
  );
}

function Section({ title, items, muted, busyId, onTakeBack }: { title: string; items: Leave[]; muted?: boolean; busyId?: string | null; onTakeBack?: (l: Leave) => void }) {
  const { t } = useLanguage();
  if (!items.length) return null;
  return (
    <View style={{ gap: Spacing.sm }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {items.map((l) => {
        const c = LEAVE_COLOR[l.type];
        const s = STATUS_COLOR[l.status];
        return (
          <View key={l.id} style={[styles.card, muted && { opacity: 0.75 }]}>
            <View style={[styles.typeBar, { backgroundColor: c.fg }]} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.typeText, { color: c.fg }]}>{t(LEAVE_TYPE_KEY[l.type], l.type_label)}</Text>
                <View style={[styles.badge, { backgroundColor: s.bg }]}><Text style={[styles.badgeText, { color: s.fg }]}>{t(LEAVE_STATUS_KEY[l.status], l.status)}</Text></View>
              </View>
              <Text style={styles.range}>{l.range_text} {l.start_date.slice(0, 4)}</Text>
              <Text style={styles.meta}>{t('leave_days', '{count} day(s)').replace('{count}', String(l.days))}</Text>
              {!!l.reason && <Text style={styles.reason}>“{l.reason}”</Text>}
              {!!l.decision_note && (
                <View style={styles.noteRow}><MessageSquare size={14} color={Colors.gray500} /><Text style={styles.note}>{t('leave_office_note', 'Office')}: {l.decision_note}</Text></View>
              )}
              {l.status === 'Requested' && onTakeBack && (
                <TouchableOpacity style={styles.takeBack} onPress={() => onTakeBack(l)} disabled={busyId === l.id}>
                  {busyId === l.id ? <ActivityIndicator size="small" color={Colors.gray700} /> : <Text style={styles.takeBackText}>{t('leave_take_back', 'Take back')}</Text>}
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function AskSheet({ visible, today, onClose, onSent }: { visible: boolean; today: string; onClose: () => void; onSent: () => void }) {
  const { t } = useLanguage();
  const [type, setType] = useState<LeaveType>('Annual');
  const [from, setFrom] = useState(addDays(today, 1));
  const [to, setTo] = useState(addDays(today, 1));
  const [reason, setReason] = useState('');
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Remounted each time it opens (key in the parent), so it starts from tomorrow with nothing typed.

  const bad = to < from;
  const days = bad ? 0 : daySpan(from, to);
  const send = async () => {
    if (bad) return;
    setSending(true); setErr(null);
    try { await myLeaveApi.request({ type, start_date: from, end_date: to, reason: reason.trim() || null }); onSent(); }
    catch (e) { setErr(getApiErrorMessage(e)); }
    finally { setSending(false); }
  };
  const show = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.rowBetween}>
            <Text style={styles.sheetTitle}>{t('leave_ask', 'Ask for leave')}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close"><X size={20} color={Colors.gray700} /></TouchableOpacity>
          </View>

          <Text style={styles.label}>{t('leave_kind', 'Kind of leave')}</Text>
          <View style={styles.chips}>
            {LEAVE_TYPES.map((k) => {
              const on = type === k;
              return (
                <TouchableOpacity key={k} onPress={() => setType(k)} style={[styles.chip, on && { backgroundColor: LEAVE_COLOR[k].bg, borderColor: LEAVE_COLOR[k].fg }]}>
                  <View style={[styles.dot, { backgroundColor: LEAVE_COLOR[k].fg }]} />
                  <Text style={[styles.chipText, on && { color: LEAVE_COLOR[k].fg }]}>{t(LEAVE_TYPE_KEY[k], k)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.dates}>
            <TouchableOpacity style={styles.dateBox} onPress={() => setPicker('from')}>
              <Text style={styles.label}>{t('leave_first_day', 'First day')}</Text>
              <Text style={styles.dateText}>{show(from)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.dateBox, bad && { borderColor: Colors.danger }]} onPress={() => setPicker('to')}>
              <Text style={styles.label}>{t('leave_last_day', 'Last day')}</Text>
              <Text style={styles.dateText}>{show(to)}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.quickRow}>
            {[1, 2, 3, 7].map((n) => (
              <TouchableOpacity key={n} onPress={() => setTo(addDays(from, n - 1))} style={[styles.quick, days === n && styles.quickOn]}>
                <Text style={[styles.quickText, days === n && { color: Colors.primary }]}>{t('leave_days', '{count} day(s)').replace('{count}', String(n))}</Text>
              </TouchableOpacity>
            ))}
            {!bad && <Text style={styles.count}><Clock size={12} color={Colors.gray500} /> {t('leave_days', '{count} day(s)').replace('{count}', String(days))}</Text>}
          </View>
          {bad && <Text style={styles.err}>{t('leave_last_before_first', 'The last day is before the first day')}</Text>}

          <Text style={styles.label}>{t('leave_reason', 'Reason (optional)')}</Text>
          <TextInput value={reason} onChangeText={setReason} style={styles.input} maxLength={500} multiline placeholderTextColor={Colors.gray400} />
          {!!err && <Text style={styles.err}>{err}</Text>}

          <TouchableOpacity style={[styles.askBtn, (bad || sending) && { opacity: 0.5 }]} disabled={bad || sending} onPress={send}>
            {sending ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.askText}>{t('leave_send', 'Send request')}</Text>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
      <DatePickerModal visible={picker !== null} onClose={() => setPicker(null)} showPresets={false}
        title={picker === 'to' ? t('leave_last_day', 'Last day') : t('leave_first_day', 'First day')}
        selectedDate={toPickerDate(picker === 'to' ? to : from)}
        onSelectDate={(s) => {
          const d = fromPickerDate(s);
          if (picker === 'from') { setFrom(d); if (to < d) setTo(d); } else setTo(d);
          setPicker(null);
        }} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: Colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.gray100 },
  backBtn: { width: 40, height: 40, borderRadius: Radius.full, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.gray900 },
  body: { padding: Spacing.lg, gap: Spacing.lg, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#1F1F2E', borderRadius: 18, padding: 18 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: Colors.white, fontSize: 17, fontWeight: '800' },
  heroSub: { color: '#C4C4D4', fontSize: 13, marginTop: 2 },
  askBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 14, paddingVertical: 15 },
  askText: { color: Colors.white, fontSize: 16, fontWeight: '800' },
  hint: { fontSize: 12, color: Colors.gray500, textAlign: 'center', marginTop: -6 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: Colors.gray500, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: Colors.white, borderRadius: 16, padding: 14, overflow: 'hidden' },
  typeBar: { width: 4, borderRadius: 2 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  typeText: { fontSize: 13, fontWeight: '800' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  range: { fontSize: 18, fontWeight: '800', color: Colors.gray900 },
  meta: { fontSize: 13, color: Colors.gray500 },
  reason: { fontSize: 13, color: Colors.gray700, fontStyle: 'italic' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.gray100, borderRadius: 10, padding: 8, marginTop: 2 },
  note: { flex: 1, fontSize: 13, color: Colors.gray700 },
  takeBack: { alignSelf: 'flex-start', marginTop: 6, borderWidth: 1, borderColor: Colors.gray300, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  takeBackText: { fontSize: 14, fontWeight: '700', color: Colors.gray700 },
  emptyText: { textAlign: 'center', color: Colors.gray500, marginTop: Spacing.xl, fontSize: 14 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: Colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 10 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: Colors.gray900 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, fontWeight: '700', color: Colors.gray500 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: Colors.gray200, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 14, fontWeight: '700', color: Colors.gray700 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dates: { flexDirection: 'row', gap: 10, marginTop: 4 },
  dateBox: { flex: 1, borderWidth: 1, borderColor: Colors.gray200, borderRadius: 14, padding: 12, gap: 4 },
  dateText: { fontSize: 16, fontWeight: '800', color: Colors.gray900 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  quick: { backgroundColor: Colors.gray100, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  quickOn: { backgroundColor: Colors.primaryLight },
  quickText: { fontSize: 13, fontWeight: '700', color: Colors.gray700 },
  count: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: Colors.gray500 },
  err: { color: Colors.danger, fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: Colors.gray200, borderRadius: 12, padding: 12, minHeight: 64, fontSize: 15, color: Colors.gray900, textAlignVertical: 'top' },
});
