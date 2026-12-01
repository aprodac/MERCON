/**
 * Route: /work-timesheet?order=<id>&work=<id> — the site supervisor fills a day's hours for the
 * whole crew in one screen (start, finish, break; hours work themselves out, or type them), saves,
 * and hands the phone to the client to sign (Multi-service phase 3). Day chips show each day's
 * state: signed ✓ green, filled waiting for the signature amber, empty grey. A signed day is
 * read-only with its signature; taking the signature off asks why. Only signed days are billed.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, TextInput, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CircleDot, Copy, Lock, PenLine, Plus, Save, Undo2, X } from 'lucide-react-native';
import { sheetHours, type TimesheetDay, type TimesheetView } from '@mercon/shared-types';
import { Colors, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { SkeletonRows, tap } from '../../trips/create/components/ui';
import { Note } from '../create/orderFormUi';
import { ordersApi, type Order } from '../ordersApi';
import { SignaturePad, SignatureImage } from './SignaturePad';

const GREEN = { bg: '#EAF3DE', fg: '#27500A' };
const AMBER = { bg: '#FAEEDA', fg: '#854F0B' };

type Row = { key: string; worker_id: string | null; name: string; label: string; start: string; end: string; brk: string; hours: string };

let seq = 0;
const k = () => `r${++seq}`;
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** "0700" / "7" / "7:5" → "07:00" / "07:00" / "07:05"; anything else as typed. */
function tidyTime(v: string): string {
  const t = v.trim();
  if (/^\d{3,4}$/.test(t)) { const p = t.padStart(4, '0'); return `${p.slice(0, 2)}:${p.slice(2)}`; }
  if (/^\d{1,2}$/.test(t)) return `${t.padStart(2, '0')}:00`;
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(t);
  return m ? `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}` : t;
}

export default function WorkTimesheetScreen() {
  const { order: orderId, work: workId } = useLocalSearchParams<{ order: string; work: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const key = ['job-orders', 'timesheets', workId];
  const q = useQuery({ queryKey: key, queryFn: () => ordersApi.timesheets(String(orderId), String(workId)), enabled: !!orderId && !!workId });
  const [picked, setPicked] = useState<string | null>(null);
  const v = q.data;
  const days = v?.days ?? [];
  const current = picked ?? (days.find((d) => d.rows.length && !d.signoff) ?? days.find((d) => !d.rows.length) ?? days[days.length - 1])?.day ?? null;
  const day = days.find((d) => d.day === current) ?? null;
  const toSign = days.filter((d) => d.rows.length && !d.signoff).length;
  const unit = v?.work.rate_unit === 'Hour' ? 'h' : 'person-days';

  const stored = (o: Order) => {
    qc.setQueryData(['job-orders', 'one', String(orderId)], o);
    qc.invalidateQueries({ queryKey: ['job-orders', 'list'] });
    qc.invalidateQueries({ queryKey: key });
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/orders' as any))} hitSlop={10} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={20} color={Colors.charcoal} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>Hours</Text>
          <Text style={s.sub} numberOfLines={1}>{v ? `${v.work.resource_label || `${v.work.service === 'Manpower' ? 'Crew' : v.work.what} ${v.work.work_no}`} · ${v.work.what} · ${v.work.order_ref ?? 'Order'}` : ' '}</Text>
        </View>
      </View>

      {q.isLoading ? <View style={[s.body, s.pad]}><SkeletonRows rows={4} height={70} /></View>
        : q.isError || !v ? <View style={[s.body, s.pad]}><Note tone="bad" text={(q.error as Error)?.message ?? 'Couldn’t load the hours'} /></View>
          : (
            <View style={s.body}>
              <View style={s.strip}>
                {v.summary ? <Chip look={GREEN} icon={<Check size={13} color={GREEN.fg} strokeWidth={3} />} text={`${v.summary.units} ${unit} signed`} />
                  : <Text style={s.muted}>{v.work.rate_unit === 'Job' ? 'Billed as a whole job' : 'Nothing signed yet'}</Text>}
                {toSign ? <Chip look={AMBER} icon={<PenLine size={13} color={AMBER.fg} />} text={`${toSign} to sign`} /> : null}
                {v.locked ? <Chip look={{ bg: Colors.gray100, fg: Colors.gray600 }} icon={<Lock size={12} color={Colors.gray600} />} text={v.locked} /> : null}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.days} style={{ flexGrow: 0 }}>
                {days.map((d) => {
                  const on = d.day === current;
                  const state = d.signoff ? 'signed' : d.rows.length ? 'filled' : 'empty';
                  return (
                    <Pressable key={d.day} onPress={() => { tap(); setPicked(d.day); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
                      accessibilityLabel={`${dayLabel(d.day)}, ${state === 'signed' ? 'signed' : state === 'filled' ? 'waiting for signature' : 'empty'}`}
                      style={[s.dayChip, on && s.dayOn]}>
                      {state === 'signed' ? <Check size={14} color={on ? Colors.white : GREEN.fg} strokeWidth={3} />
                        : <CircleDot size={12} color={on ? Colors.white : state === 'filled' ? '#D97706' : Colors.gray400} />}
                      <Text style={[s.dayText, on && { color: Colors.white }]}>{dayLabel(d.day)}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              {!day ? <View style={s.pad}><Note text="The work hasn’t reached its first day yet." /></View>
                : day.signoff ? <SignedDay key={day.day} orderId={String(orderId)} workId={String(workId)} view={v} day={day} onStored={stored} />
                  : <OpenDay key={day.day} orderId={String(orderId)} workId={String(workId)} view={v} day={day} onStored={stored} />}
            </View>
          )}
    </SafeAreaView>
  );
}

function Chip({ look, icon, text }: { look: { bg: string; fg: string }; icon: React.ReactNode; text: string }) {
  return <View style={[s.chip, { backgroundColor: look.bg }]}>{icon}<Text style={[s.chipText, { color: look.fg }]} numberOfLines={1}>{text}</Text></View>;
}

function OpenDay({ orderId, workId, view, day, onStored }: { orderId: string; workId: string; view: TimesheetView; day: TimesheetDay; onStored: (o: Order) => void }) {
  const locked = !!view.locked;
  const initial = (): Row[] => {
    if (day.rows.length) {
      return day.rows.map((r) => ({ key: k(), worker_id: r.worker?.id ?? null, name: r.worker?.name ?? '', label: r.label ?? '', start: r.start_time ?? '', end: r.end_time ?? '', brk: r.break_minutes ? String(r.break_minutes) : '', hours: r.start_time && r.end_time ? '' : String(r.hours) }));
    }
    const prev = [...view.days].reverse().find((d) => d.day < day.day && d.rows.length);
    const people = view.crew.length ? view.crew.map((c) => ({ worker_id: c.id as string | null, name: c.name, label: '' }))
      : view.work.service === 'Equipment' ? [{ worker_id: null, name: '', label: view.work.resource_label || view.work.what }] : [];
    return people.map((p) => {
      const t = prev?.rows.find((r) => (p.worker_id ? r.worker?.id === p.worker_id : r.label === p.label));
      return { key: k(), ...p, start: t?.start_time ?? '', end: t?.end_time ?? '', brk: t?.break_minutes ? String(t.break_minutes) : '', hours: '' };
    });
  };
  const [rows, setRows] = useState<Row[]>(initial);
  const [dirty, setDirty] = useState(!day.rows.length && rows.length > 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const set = (key: string, p: Partial<Row>) => { setDirty(true); setError(null); setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r))); };
  const hoursOf = (r: Row) => (r.hours.trim() !== '' ? Number(r.hours) : sheetHours(tidyTime(r.start), tidyTime(r.end), Number(r.brk || 0)));
  const total = Math.round(rows.reduce((a, r) => a + (hoursOf(r) ?? 0), 0) * 100) / 100;
  const unused = view.crew.filter((c) => !rows.some((r) => r.worker_id === c.id));
  const problem = rows.map((r) => (!r.worker_id && !r.label.trim() ? 'Say who or which machine' : hoursOf(r) == null ? `${r.name || r.label}: start and finish, or hours` : null)).find(Boolean) ?? null;
  const saved = day.rows.length > 0 && !dirty;

  const copyFirst = () => {
    const f = rows[0];
    if (!f) return;
    tap();
    setDirty(true);
    setRows((rs) => rs.map((r, i) => (i === 0 ? r : { ...r, start: f.start, end: f.end, brk: f.brk, hours: f.hours })));
  };
  const save = async () => {
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError(null);
    try {
      onStored(await ordersApi.saveTimesheetDay(orderId, workId, day.day, {
        rows: rows.map((r) => ({ worker_id: r.worker_id, label: r.worker_id ? null : r.label.trim(), start_time: r.start ? tidyTime(r.start) : null, end_time: r.end ? tidyTime(r.end) : null, break_minutes: Number(r.brk || 0), hours: r.hours.trim() !== '' ? Number(r.hours) : null })),
      }));
      setDirty(false);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };

  return (
    <>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {rows.map((r, i) => {
          const auto = sheetHours(tidyTime(r.start), tidyTime(r.end), Number(r.brk || 0));
          const h = hoursOf(r);
          return (
            <View key={r.key} style={s.card}>
              <View style={s.rowHead}>
                {r.worker_id ? <Text style={s.name} numberOfLines={1}>{r.name}</Text>
                  : <TextInput value={r.label} onChangeText={(t) => set(r.key, { label: t })} placeholder="Machine / name" placeholderTextColor={Colors.gray400} style={[s.name, s.nameInput]} editable={!locked} accessibilityLabel="Who or which machine" />}
                <Text style={[s.hours, h == null && { color: Colors.gray300 }]}>{h == null ? '— h' : `${h} h`}</Text>
                {!locked ? (
                  <Pressable onPress={() => { tap(); setDirty(true); setRows((rs) => rs.filter((x) => x.key !== r.key)); }} hitSlop={8} style={s.x} accessibilityRole="button" accessibilityLabel={`Take ${r.name || r.label} off this day`}>
                    <X size={14} color={Colors.gray500} />
                  </Pressable>
                ) : null}
              </View>
              <View style={s.times}>
                <TimeBox caption="Start" value={r.start} onChange={(t) => set(r.key, { start: t })} disabled={locked} />
                <TimeBox caption="Finish" value={r.end} onChange={(t) => set(r.key, { end: t })} disabled={locked} />
                <TimeBox caption="Break min" value={r.brk} onChange={(t) => set(r.key, { brk: t.replace(/\D/g, '') })} disabled={locked} numeric />
                <TimeBox caption="Hours" value={r.hours} placeholder={auto != null ? String(auto) : '—'} onChange={(t) => set(r.key, { hours: t.replace(/[^\d.]/g, '') })} disabled={locked} numeric />
              </View>
              {i === 0 && rows.length > 1 && !locked && (r.start || r.hours) ? (
                <Pressable onPress={copyFirst} style={s.copy} accessibilityRole="button"><Copy size={13} color={Colors.primary} /><Text style={s.copyText}>Same times for everyone</Text></Pressable>
              ) : null}
            </View>
          );
        })}
        {!rows.length ? <Note text={view.crew.length ? 'No one on this day yet.' : 'Name the crew on the order first, or add a row.'} /> : null}
        {!locked ? (
          <View style={s.adders}>
            {unused.map((c) => (
              <Pressable key={c.id} onPress={() => { tap(); setDirty(true); setRows((rs) => [...rs, { key: k(), worker_id: c.id, name: c.name, label: '', start: rs[0]?.start ?? '', end: rs[0]?.end ?? '', brk: rs[0]?.brk ?? '', hours: '' }]); }} style={s.adder} accessibilityRole="button">
                <Plus size={13} color={Colors.gray600} strokeWidth={2.6} /><Text style={s.adderText}>{c.name}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => { tap(); setDirty(true); setRows((rs) => [...rs, { key: k(), worker_id: null, name: '', label: view.work.service === 'Equipment' ? (view.work.resource_label || view.work.what) : '', start: '', end: '', brk: '', hours: '' }]); }} style={s.adder} accessibilityRole="button">
              <Plus size={13} color={Colors.gray600} strokeWidth={2.6} /><Text style={s.adderText}>{view.work.service === 'Equipment' ? 'Machine hours' : 'Someone else'}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {!locked ? (
        <View style={s.bar}>
          {error ? <Note tone="bad" text={error} /> : null}
          <View style={s.totalRow}>
            <Text style={s.totalLabel}>{dayLabel(day.day)}</Text>
            <Text style={s.total}>{`${total} h`}</Text>
          </View>
          {saved ? (
            <Pressable onPress={() => { tap(); setSigning(true); }} accessibilityRole="button" style={({ pressed }) => [s.save, { backgroundColor: '#1F7A3A' }, pressed && { opacity: 0.85 }]}>
              <PenLine size={18} color={Colors.white} /><Text style={s.saveText}>Client signs</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => { tap(); void save(); }} disabled={saving} accessibilityRole="button" style={({ pressed }) => [s.save, (saving || (!dirty && !rows.length)) && { opacity: 0.6 }, pressed && { opacity: 0.85 }]}>
              {saving ? <ActivityIndicator color={Colors.white} /> : <><Save size={18} color={Colors.white} /><Text style={s.saveText}>{rows.length ? 'Save day' : 'Clear day'}</Text></>}
            </Pressable>
          )}
        </View>
      ) : null}
      <SignModal visible={signing} hours={day.total_hours} dayText={dayLabel(day.day)} onClose={() => setSigning(false)}
        onSign={async (p) => { onStored(await ordersApi.signTimesheetDay(orderId, workId, day.day, p)); setSigning(false); }} />
    </>
  );
}

function TimeBox({ caption, value, onChange, placeholder, disabled, numeric }: { caption: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; numeric?: boolean }) {
  const filled = value.trim() !== '';
  return (
    <View style={[s.box, filled && s.boxOn]}>
      <Text style={[s.boxCap, filled && { color: Colors.primary }]}>{caption}</Text>
      <TextInput value={value} onChangeText={onChange} onBlur={() => { if (!numeric && value && tidyTime(value) !== value) onChange(tidyTime(value)); }}
        placeholder={placeholder ?? (numeric ? '0' : '07:00')} placeholderTextColor={Colors.gray400} editable={!disabled}
        keyboardType={numeric ? 'decimal-pad' : 'numbers-and-punctuation'} maxLength={5} style={s.boxInput} accessibilityLabel={caption} />
    </View>
  );
}

function SignModal({ visible, hours, dayText, onClose, onSign }: {
  visible: boolean; hours: number; dayText: string; onClose: () => void;
  onSign: (p: { signer_name: string; signer_role: string | null; signature: string }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length >= 2 && !!sig;
  const go = async () => {
    setBusy(true); setError(null);
    try { await onSign({ signer_name: name.trim(), signer_role: role.trim() || null, signature: sig! }); setSig(null); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Close"><X size={20} color={Colors.charcoal} /></Pressable>
          <View style={{ flex: 1 }}><Text style={s.title}>Client sign-off</Text><Text style={s.sub}>{`${dayText} · ${hours} h`}</Text></View>
        </View>
        <KeyboardAvoidingView style={s.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" scrollEnabled={false}>
            <View style={s.card}>
              <TextInput value={name} onChangeText={setName} placeholder="Name of the person signing" placeholderTextColor={Colors.gray400} style={s.field} accessibilityLabel="Signer's name" />
              <TextInput value={role} onChangeText={setRole} placeholder="Role (site engineer, foreman…)" placeholderTextColor={Colors.gray400} style={s.field} accessibilityLabel="Signer's role" />
            </View>
            <SignaturePad onChange={setSig} height={240} />
            <Text style={s.muted}>{`By signing, the client confirms the hours on ${dayText}.`}</Text>
            {error ? <Note tone="bad" text={error} /> : null}
          </ScrollView>
          <View style={s.bar}>
            <Pressable onPress={() => { tap(); void go(); }} disabled={!ready || busy} accessibilityRole="button"
              style={({ pressed }) => [s.save, { backgroundColor: '#1F7A3A' }, (!ready || busy) && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}>
              {busy ? <ActivityIndicator color={Colors.white} /> : <><Check size={18} color={Colors.white} strokeWidth={3} /><Text style={s.saveText}>{`Sign ${hours} h`}</Text></>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function SignedDay({ orderId, workId, view, day, onStored }: { orderId: string; workId: string; view: TimesheetView; day: TimesheetDay; onStored: (o: Order) => void }) {
  const sign = day.signoff!;
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const when = useMemo(() => new Date(sign.signed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), [sign.signed_at]);
  const unsign = async () => {
    setBusy(true); setError(null);
    try { onStored(await ordersApi.unsignTimesheetDay(orderId, workId, day.day, reason!.trim())); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <View style={s.card}>
        {day.rows.map((r, i) => (
          <View key={r.id} style={[s.signedRow, i > 0 && s.sep]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{r.worker?.name ?? r.label}</Text>
              <Text style={s.muted}>{[r.start_time && r.end_time ? `${r.start_time}–${r.end_time}` : null, r.break_minutes ? `${r.break_minutes} min break` : null].filter(Boolean).join(' · ') || 'Hours typed'}</Text>
            </View>
            <Text style={s.hours}>{`${r.hours} h`}</Text>
          </View>
        ))}
        <View style={[s.signedRow, s.sep]}><Text style={[s.name, { flex: 1 }]}>Total</Text><Text style={[s.hours, { color: GREEN.fg }]}>{`${day.total_hours} h`}</Text></View>
      </View>
      <View style={[s.card, { backgroundColor: '#F3F9EC' }]}>
        <View style={s.signedHead}><Check size={16} color={GREEN.fg} strokeWidth={3} /><Text style={s.signedBy}>{`Signed by ${sign.signer_name}${sign.signer_role ? ` · ${sign.signer_role}` : ''}`}</Text></View>
        <SignatureImage uri={sign.signature} />
        <Text style={s.muted}>{`${when}${sign.signed_by ? ` · taken by ${sign.signed_by}` : ''}`}</Text>
      </View>
      {!view.locked ? (reason == null ? (
        <Pressable onPress={() => { tap(); setReason(''); }} style={s.unsign} accessibilityRole="button"><Undo2 size={14} color={Colors.gray600} /><Text style={s.unsignText}>Take the signature off</Text></Pressable>
      ) : (
        <View style={s.card}>
          <TextInput autoFocus value={reason} onChangeText={setReason} placeholder="Why? (kept in the log)" placeholderTextColor={Colors.gray400} style={s.field} accessibilityLabel="Why take the signature off" />
          {error ? <Note tone="bad" text={error} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => setReason(null)} style={[s.small, { backgroundColor: Colors.gray100 }]} accessibilityRole="button"><Text style={s.smallText}>Keep</Text></Pressable>
            <Pressable onPress={() => { tap(); void unsign(); }} disabled={reason.trim().length < 3 || busy} style={[s.small, { backgroundColor: AMBER.bg }, (reason.trim().length < 3 || busy) && { opacity: 0.5 }]} accessibilityRole="button">
              <Text style={[s.smallText, { color: AMBER.fg }]}>Take it off</Text>
            </Pressable>
          </View>
        </View>
      )) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.base, paddingTop: Spacing.sm, paddingBottom: 12, backgroundColor: Colors.white },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: Colors.charcoal },
  sub: { fontSize: 12.5, fontWeight: '600', color: Colors.gray500, marginTop: 1 },
  body: { flex: 1, backgroundColor: Colors.coolGray },
  pad: { padding: Spacing.md },
  scroll: { padding: Spacing.md, paddingTop: 4, paddingBottom: Spacing['2xl'], gap: 10 },
  strip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.md, paddingTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, maxWidth: 260 },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  muted: { fontSize: 12.5, color: Colors.gray500 },
  days: { paddingHorizontal: Spacing.md, paddingVertical: 10, gap: 6 },
  dayChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, backgroundColor: Colors.white },
  dayOn: { backgroundColor: Colors.charcoal },
  dayText: { fontSize: 13, fontWeight: '800', color: Colors.charcoal },
  card: { backgroundColor: Colors.white, borderRadius: 18, padding: 12, gap: 10 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15.5, fontWeight: '800', color: Colors.charcoal },
  nameInput: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10, backgroundColor: Colors.gray100 },
  hours: { fontSize: 17, fontWeight: '900', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
  x: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray100 },
  times: { flexDirection: 'row', gap: 6 },
  box: { flex: 1, minWidth: 0, borderRadius: 12, backgroundColor: Colors.gray100, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  boxOn: { backgroundColor: Colors.primaryLight },
  boxCap: { fontSize: 11, fontWeight: '800', color: Colors.gray500 },
  boxInput: { fontSize: 16, fontWeight: '800', color: Colors.charcoal, paddingVertical: 2, paddingHorizontal: 0, fontVariant: ['tabular-nums'] },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  copyText: { fontSize: 13, fontWeight: '800', color: Colors.primary },
  adders: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  adder: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: Colors.white },
  adderText: { fontSize: 13, fontWeight: '700', color: Colors.gray600 },
  bar: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: Spacing.base, paddingTop: 12, paddingBottom: 10, gap: 8,
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: -3 }, elevation: 8 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  totalLabel: { fontSize: 13, fontWeight: '700', color: Colors.gray500 },
  total: { fontSize: 20, fontWeight: '900', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
  save: { flexDirection: 'row', gap: 8, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  saveText: { color: Colors.white, fontSize: 15.5, fontWeight: '800' },
  field: { fontSize: 15.5, fontWeight: '600', color: Colors.charcoal, backgroundColor: Colors.gray100, borderRadius: 12, paddingHorizontal: 12, height: 46 },
  signedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  signedHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  signedBy: { fontSize: 14, fontWeight: '800', color: GREEN.fg, flexShrink: 1 },
  unsign: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 8 },
  unsignText: { fontSize: 13.5, fontWeight: '700', color: Colors.gray600 },
  small: { flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  smallText: { fontSize: 14, fontWeight: '800', color: Colors.charcoal },
});
