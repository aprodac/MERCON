/**
 * Route: /expense-details?id=… — one expense: what, how much (VAT and net cost), paid or still a
 * bill, what it is charged to (tap through to the trip / truck / driver), how it was paid, the
 * receipt photo (full screen on tap), the note, and whether it is in the ledger. A pending bill
 * gets "Mark as paid" (method, account, day). Edit and delete sit at the bottom; truck
 * maintenance copies are changed from their maintenance job instead.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Modal, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookCheck, CheckCircle2, Copy, Pencil, Trash2, Wrench, X } from 'lucide-react-native';
import { EXPENSE_PAYMENT_METHODS } from '@mercon/shared-types';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { tap, type PickerOption } from '../../trips/create/components/ui';
import { C, ConfirmSheet, FormHeader, PickField, f, iconOptions, sar } from '../../costs/formUi';
import { financeApi } from '../../finance/financeApi';
import { BigButton, Card, DateField, Heading, IconTile, InfoRow, MONO, PAYMENT_METHOD_ICON, Tag, categoryMeta, riyadhYmd, todayYmd, ymdText } from '../../finance/financeUi';
import { driverName } from './ExpensesScreen';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

const MIRROR = 'EXP-MNT-';

export default function ExpenseDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['expenses', 'one', id], queryFn: () => financeApi.expense(id), enabled: !!id });
  const [paying, setPaying] = useState(false);
  const [asking, setAsking] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const e = q.data;
  if (!e) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Expense" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>
          {q.isError ? <Text style={f.hint}>Couldn’t load this expense.</Text> : <ActivityIndicator color={C.brand} />}
        </View>
      </SafeAreaView>
    );
  }

  const k = categoryMeta(e.category);
  const mirror = !!e.ref_id?.startsWith(MIRROR);
  const pending = e.status === 'Pending';
  const driver = driverName(e.driver);
  const receipt = e.receipt_url ? resolveMediaUrl(e.receipt_url) : null;

  const refreshAll = () => { qc.invalidateQueries({ queryKey: ['expenses'] }); qc.invalidateQueries({ queryKey: ['costs'] }); };

  const remove = async () => {
    setAsking(false);
    setBusy(true);
    try {
      await financeApi.deleteExpense(e.id);
      refreshAll();
      router.back();
    } catch (err) {
      setToast({ text: (err as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={e.ref_id ?? 'Expense'} sub={e.category} onBack={() => router.back()} />
      <ScrollView style={s.page} contentContainerStyle={[s.body, { paddingBottom: 40 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 20 }}>
          <IconTile icon={k.icon} tone={k.tone} size={52} />
          <Text style={s.title} numberOfLines={2}>{e.payee || e.description || e.category}</Text>
          <Text style={[s.amount, MONO]}>{`${e.currency} ${sar(e.amount)}`}</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Tag text={pending ? 'Bill to pay' : 'Paid'} tone={pending ? 'warn' : 'good'} />
            <Tag text={k.short} tone="muted" />
            {e.ledger_posted ? <Tag text="In ledger" tone="info" /> : null}
          </View>
          {pending && !mirror ? (
            <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 8 }}>
              <BigButton label="Mark as paid" icon={CheckCircle2} onPress={() => setPaying(true)} />
            </View>
          ) : null}
        </Card>

        <Heading title="Amount" />
        <Card>
          <InfoRow label="Total paid" value={`SAR ${sar(e.amount)}`} strong />
          <InfoRow label="VAT inside" value={e.vat_amount ? `SAR ${sar(e.vat_amount)}` : 'None'} />
          <InfoRow label="Net cost" value={`SAR ${sar(e.amount - e.vat_amount)}`} last />
        </Card>

        <Heading title="Charged to" />
        <Card>
          {e.trip ? <InfoRow label="Trip" value={e.trip.ref_id ?? 'Trip'} onPress={() => router.push({ pathname: '/trip-details', params: { id: e.trip!.id } })} /> : null}
          {e.vehicle ? <InfoRow label="Truck" value={e.vehicle.plate_number} onPress={() => router.push({ pathname: '/vehicle-details', params: { id: e.vehicle!.id } })} /> : null}
          {e.driver ? <InfoRow label="Driver" value={driver} onPress={() => router.push({ pathname: '/driver-details', params: { id: e.driver!.id } })} /> : null}
          {!e.trip && !e.vehicle && !e.driver ? <InfoRow label="Charged to" value="Company overhead" /> : null}
          <InfoRow label="Paid to" value={e.payee || '—'} last />
        </Card>

        <Heading title={pending ? 'Bill' : 'Payment'} />
        <Card>
          <InfoRow label={pending ? 'Recorded on' : 'Paid on'} value={ymdText(riyadhYmd(e.bill_paid_date ?? e.expense_date))} />
          {e.bill_issued_date ? <InfoRow label="Bill date" value={ymdText(riyadhYmd(e.bill_issued_date))} /> : null}
          {!pending ? <InfoRow label="Paid with" value={e.payment_method || '—'} /> : null}
          <InfoRow label="Entered from" value={e.entered_via === 'operator_app' ? 'Operator app' : 'Web dashboard'} />
          <InfoRow label="Ledger" value={e.ledger_posted ? 'Posted' : 'Not posted yet'} last />
        </Card>

        {e.description && e.description !== e.payee ? (
          <>
            <Heading title="Note" />
            <Card><Text style={s.note}>{e.description}</Text></Card>
          </>
        ) : null}

        <Heading title="Receipt" />
        {receipt ? (
          <TouchableOpacity activeOpacity={0.85} onPress={() => { tap(); setZoom(true); }} accessibilityRole="imagebutton" accessibilityLabel="Open receipt">
            <Image source={{ uri: receipt }} style={s.receipt} resizeMode="cover" />
          </TouchableOpacity>
        ) : (
          <Card><Text style={f.hint}>{mirror ? 'The invoice is on the maintenance job.' : 'No photo yet — add one with Edit.'}</Text></Card>
        )}

        {mirror ? (
          <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Wrench size={18} color={C.sub} />
            <Text style={[f.hint, { flex: 1, marginTop: 0 }]}>This is a copy of a maintenance job. Change or remove it from Maintenance.</Text>
          </Card>
        ) : (
          <View style={s.actions}>
            <BigButton label="Edit" icon={Pencil} ghost onPress={() => router.push({ pathname: '/expense-add', params: { id: e.id } })} />
            <BigButton label="Duplicate" icon={Copy} ghost onPress={() => router.push({ pathname: '/expense-add', params: { from: e.id } })} />
            <TouchableOpacity style={s.delete} onPress={() => { tap(); setAsking(true); }} disabled={busy} accessibilityRole="button" accessibilityLabel="Delete expense">
              {busy ? <ActivityIndicator color="#B42318" /> : <><Trash2 size={16} color="#B42318" /><Text style={s.deleteText}>Delete</Text></>}
            </TouchableOpacity>
          </View>
        )}
        {e.ledger_posted ? (
          <View style={s.foot}><BookCheck size={13} color={C.faint} /><Text style={s.footText}>Editing or deleting updates its ledger entry too.</Text></View>
        ) : null}
      </ScrollView>

      <MarkPaidSheet
        visible={paying}
        amount={e.amount}
        onClose={() => setPaying(false)}
        onSaved={(msg) => { setPaying(false); refreshAll(); setToast({ text: msg }); }}
        onError={(msg) => setToast({ text: msg, error: true })}
        id={e.id}
      />
      <ConfirmSheet
        visible={asking}
        title={`Delete ${e.ref_id ?? 'this expense'}?`}
        text="It is removed from the expenses and their totals for good, and anything it posted to the ledger is reversed."
        yes="Delete"
        no="Keep it"
        onYes={remove}
        onNo={() => setAsking(false)}
      />
      <Modal visible={zoom} transparent animationType="fade" onRequestClose={() => setZoom(false)}>
        <Pressable style={s.zoom} onPress={() => setZoom(false)}>
          {receipt ? <Image source={{ uri: receipt }} style={{ width: '100%', height: '80%' }} resizeMode="contain" /> : null}
          <View style={[s.zoomX, { top: 16 + insets.top }]}><X size={20} color="#fff" /></View>
        </Pressable>
      </Modal>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function MarkPaidSheet({ visible, id, amount, onClose, onSaved, onError }: {
  visible: boolean; id: string; amount: number; onClose: () => void; onSaved: (msg: string) => void; onError: (msg: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [method, setMethod] = useState('Cash');
  const [accountId, setAccountId] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [busy, setBusy] = useState(false);
  const accounts = useQuery({ queryKey: ['finance', 'payment-accounts'], queryFn: () => operatorService.paymentAccounts(), staleTime: 10 * 60_000, enabled: visible });
  const accountOptions: PickerOption[] = [
    { value: '', label: 'Not set', sub: 'Choose later on the web' },
    ...(accounts.data ?? []).map((a) => ({ value: a.accountId, label: a.name, sub: a.is_cash ? 'Cash' : 'Bank' })),
  ];
  const save = async () => {
    setBusy(true);
    try {
      const paidAt = `${day}T12:00:00+03:00`;
      await financeApi.updateExpense(id, { status: 'Paid', payment_method: method, payment_account_id: accountId || null, bill_paid_date: paidAt });
      onSaved(`Marked paid · SAR ${sar(amount)}`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onClose} />
      <View style={[f.sheet, { paddingBottom: 16 + insets.bottom }]}>
        <View style={f.grab} />
        <Text style={f.sheetTitle}>{`Mark paid · SAR ${sar(amount)}`}</Text>
        <PickField label="Paid with" title="Paid with" value={method} onChange={setMethod} options={iconOptions(EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m, icon: PAYMENT_METHOD_ICON[m] })))} />
        <PickField label="From account" title="Paid from" value={accountId} onChange={setAccountId} options={accountOptions} placeholder="Not set" />
        <DateField label="Paid on" value={day} onChange={setDay} />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
          <BigButton label="Cancel" ghost onPress={onClose} />
          <BigButton label="Save payment" icon={CheckCircle2} onPress={save} busy={busy} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 12 },
  title: { fontSize: 17, fontWeight: '800', color: C.ink, textAlign: 'center' },
  amount: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5 },
  note: { fontSize: 14.5, color: C.text, lineHeight: 21 },
  receipt: { width: '100%', height: 220, borderRadius: 18, backgroundColor: C.field },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  delete: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FCEBEB', minHeight: 50 },
  deleteText: { color: '#B42318', fontSize: 14.5, fontWeight: '800' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  footText: { fontSize: 12, color: C.faint, fontWeight: '500', flex: 1 },
  zoom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  zoomX: { position: 'absolute', right: 16, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
});
