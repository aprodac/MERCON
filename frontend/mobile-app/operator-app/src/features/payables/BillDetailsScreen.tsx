/**
 * Route: /bill-details?id=… — one supplier bill.
 * Top card: supplier, what is left to pay, status, due; the action for where it stands —
 *   Draft → Approve (posts it to the ledger) · Edit · Delete
 *   Approved / Part paid → Pay (from a bank or cash account, showing each account's balance)
 *   Approved with no payments → Void
 * Then its lines (with the expense account each is booked to), VAT and totals, and the payments.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, Modal, Pressable, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, CircleDollarSign, Pencil, Stamp, Trash2, Wallet } from 'lucide-react-native';
import { EXPENSE_PAYMENT_METHODS } from '@mercon/shared-types';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { niceName, tap, type PickerOption } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C, ConfirmSheet, FormHeader, NumField, PickField, TextField, f, iconOptions, sar } from '../costs/formUi';
import { BigButton, Card, DateField, InfoRow, MONO, PAYMENT_METHOD_ICON, Tag, money, todayYmd, ymdText } from '../finance/financeUi';
import { payablesApi, type Bill } from './payablesApi';
import { billTag, dueLine, isOpen } from './billModel';

export default function BillDetailsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['bills', 'one', id], queryFn: () => payablesApi.bill(String(id)), enabled: !!id });
  const [paying, setPaying] = useState(false);
  const [ask, setAsk] = useState<null | 'approve' | 'void' | 'delete'>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const b = q.data;

  const refresh = () => { qc.invalidateQueries({ queryKey: ['bills'] }); qc.invalidateQueries({ queryKey: ['fin'] }); qc.invalidateQueries({ queryKey: ['banks'] }); };
  const act = async (what: 'approve' | 'void' | 'delete') => {
    if (!b) return;
    setAsk(null);
    setBusy(true);
    try {
      if (what === 'approve') await payablesApi.approveBill(b.id);
      if (what === 'void') await payablesApi.voidBill(b.id);
      if (what === 'delete') await payablesApi.deleteBill(b.id);
      refresh();
      if (what === 'delete') { router.back(); return; }
      await q.refetch();
      setToast({ text: what === 'approve' ? 'Bill approved and posted' : 'Bill voided' });
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  if (!b) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Bill" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>{q.isError ? <Text style={f.hint}>{(q.error as Error).message}</Text> : <ActivityIndicator color={C.brand} />}</View>
      </SafeAreaView>
    );
  }

  const tag = billTag(b);
  const due = dueLine(b);
  const open = isOpen(b);
  const paidPct = b.total_amount > 0 ? Math.min(1, b.paid_amount / b.total_amount) : 0;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={b.ref_id ?? 'Draft bill'} sub={`Dated ${ymdText(b.bill_date)}`} onBack={() => router.back()} />
      <ScrollView style={s.page} contentContainerStyle={s.body}>
        <Card style={{ gap: 12 }}>
          <View style={s.who}>
            <Face kind="customer" name={b.supplier} size={42} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{niceName(b.supplier)}</Text>
              <Text style={s.label}>Supplier</Text>
            </View>
            <Tag text={tag.text} tone={tag.tone} />
          </View>
          <View>
            <Text style={s.label}>{open ? 'Left to pay' : b.status === 'Paid' ? 'Paid in full' : 'Bill total'}</Text>
            <Text style={[s.big, MONO]}>{money(open ? b.balance_due : b.total_amount, 'SAR', 2)}</Text>
            <Text style={[s.label, due?.bad && { color: C.bad }]}>{[open ? `of ${money(b.total_amount, 'SAR', 2)}` : null, due?.text ?? (b.due_date ? `Due ${ymdText(b.due_date)}` : null)].filter(Boolean).join(' · ')}</Text>
          </View>
          {b.paid_amount > 0 && b.status !== 'Void' ? <View style={s.bar}><View style={[s.barFill, { flex: paidPct }]} /><View style={{ flex: 1 - paidPct }} /></View> : null}

          {b.status === 'Draft' ? (
            <>
              <BigButton label="Approve bill" icon={Stamp} onPress={() => setAsk('approve')} busy={busy} />
              <View style={s.row}>
                <BigButton label="Edit" icon={Pencil} ghost onPress={() => router.push({ pathname: '/bill-create', params: { id: b.id } })} />
                <TouchableOpacity style={s.delete} onPress={() => { tap(); setAsk('delete'); }} disabled={busy} accessibilityRole="button">
                  <Trash2 size={16} color="#B42318" /><Text style={s.deleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : open ? (
            <BigButton label={b.paid_amount > 0 ? 'Pay the rest' : 'Pay this bill'} icon={CircleDollarSign} onPress={() => setPaying(true)} />
          ) : b.status === 'Paid' ? (
            <View style={s.paid}><CheckCircle2 size={18} color={C.ok} /><Text style={s.paidText}>Paid in full</Text></View>
          ) : null}
        </Card>

        <Text style={s.head}>{`Lines · ${b.lines.length}`}</Text>
        <Card>
          {b.lines.map((l, i) => (
            <View key={l.id} style={[s.line, i > 0 && s.lineBorder]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.lineDesc} numberOfLines={2}>{l.description}</Text>
                <Text style={s.lineSub} numberOfLines={1}>{l.account ? `${l.account.account_code} · ${l.account.name}` : 'Account set when approved'}</Text>
              </View>
              <Text style={[s.lineAmt, MONO]}>{sar(l.amount)}</Text>
            </View>
          ))}
        </Card>
        <Card>
          <InfoRow label="Subtotal" value={`SAR ${sar(b.subtotal)}`} />
          <InfoRow label="VAT" value={b.tax_amount ? `SAR ${sar(b.tax_amount)}` : 'None'} />
          <InfoRow label="Total" value={`SAR ${sar(b.total_amount)}`} strong last={!b.paid_amount} />
          {b.paid_amount ? <InfoRow label="Paid" value={`SAR ${sar(b.paid_amount)}`} last /> : null}
        </Card>

        {b.payments.length ? (
          <>
            <Text style={s.head}>{`Payments · ${b.payments.length}`}</Text>
            <Card>
              {b.payments.map((p, i) => (
                <View key={p.id} style={[s.line, i > 0 && s.lineBorder]}>
                  <View style={s.payIcon}><Wallet size={15} color={C.ok} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.lineDesc}>{ymdText(p.payment_date)}</Text>
                    <Text style={s.lineSub} numberOfLines={1}>{[p.account?.name, p.payment_method, p.reference].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={[s.lineAmt, MONO]}>{sar(p.amount)}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {(b.status === 'Approved' && b.paid_amount === 0) ? (
          <TouchableOpacity style={s.voidBtn} onPress={() => { tap(); setAsk('void'); }} disabled={busy} accessibilityRole="button">
            <Ban size={15} color="#B42318" /><Text style={s.deleteText}>Void this bill</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      <PaySheet visible={paying} bill={b} onClose={() => setPaying(false)} onPaid={async (amt) => { setPaying(false); refresh(); await q.refetch(); setToast({ text: `Paid SAR ${sar(amt)}` }); }} />
      <ConfirmSheet
        visible={ask !== null}
        title={ask === 'approve' ? 'Approve this bill?' : ask === 'void' ? 'Void this bill?' : 'Delete this draft?'}
        text={ask === 'approve' ? `It is posted to the ledger as SAR ${sar(b.total_amount)} owed to ${niceName(b.supplier)}, and can then be paid.` : ask === 'void' ? 'The ledger entry is reversed and it can no longer be paid.' : 'The draft is removed.'}
        yes={ask === 'approve' ? 'Approve' : ask === 'void' ? 'Void' : 'Delete'}
        onYes={() => ask && act(ask)}
        onNo={() => setAsk(null)}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function PaySheet({ visible, bill, onClose, onPaid }: { visible: boolean; bill: Bill; onClose: () => void; onPaid: (amount: number) => void }) {
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState(String(bill.balance_due));
  const [accountPick, setAccount] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [method, setMethod] = useState('Bank Transfer');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const banks = useQuery({ queryKey: ['banks', 'list'], queryFn: () => payablesApi.banks(), enabled: visible, staleTime: 60_000 });

  const list = banks.data ?? [];
  const accountId = accountPick || (method === 'Cash' ? list.find((a) => a.is_cash) : list.find((a) => !a.is_cash))?.accountId || list[0]?.accountId || '';
  const chosen = list.find((a) => a.accountId === accountId) ?? null;
  const A = Number(amount);
  const tooMuch = A > bill.balance_due + 0.001;
  const short = chosen && A > chosen.book_balance + 0.001;
  const ok = A > 0 && !tooMuch && !!accountId;
  const options: PickerOption[] = list.map((a) => ({ value: a.accountId, label: a.name, sub: `${a.is_cash ? 'Cash' : 'Bank'} · balance SAR ${sar(a.book_balance, 0)}` }));

  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await payablesApi.payBill(bill.id, { amount: A, accountId, payment_date: `${day}T12:00:00+03:00`, payment_method: method, reference: ref.trim() || null });
      onPaid(A);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onClose} />
        <View style={[f.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={f.grab} />
          <Text style={f.sheetTitle}>{`Pay ${niceName(bill.supplier)}`}</Text>
          <NumField label={`Amount — ${sar(bill.balance_due)} left to pay`} value={amount} onChange={setAmount} prefix="SAR" big warn={tooMuch ? 'More than is left to pay' : null} />
          <View style={s.quick}>
            {[1, 0.5].map((p) => (
              <TouchableOpacity key={p} style={s.quickBtn} onPress={() => { tap(); setAmount(String(Math.round(bill.balance_due * p * 100) / 100)); }} accessibilityRole="button">
                <Text style={s.quickText}>{p === 1 ? 'All of it' : 'Half'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <PickField label="Paid with" title="Paid with" value={method} onChange={(m) => { setMethod(m); setAccount(''); }} options={iconOptions(EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m, icon: PAYMENT_METHOD_ICON[m] })))} style={{ flex: 1, minWidth: 0 }} />
            <DateField label="Paid on" value={day} onChange={setDay} />
          </View>
          {banks.data && !list.length ? (
            <Text style={[f.hint, { color: C.bad }]}>No bank or cash account is set up yet. Add one on the web under Finance → Bank accounts.</Text>
          ) : (
            <PickField label="From account" title="Pay from" value={accountId} onChange={setAccount} options={options} placeholder={banks.isLoading ? 'Loading…' : 'Choose an account'} />
          )}
          {short ? <Text style={[f.hint, { color: C.warn }]}>{`${chosen?.name} has SAR ${sar(chosen?.book_balance ?? 0)} on the books — less than this payment.`}</Text> : null}
          <TextField label="Reference" value={ref} onChange={setRef} placeholder="Transfer or cheque no. (optional)" />
          {error ? <Text style={[f.hint, { color: C.bad }]}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <BigButton label="Cancel" ghost onPress={onClose} />
            <BigButton label={A > 0 ? `Pay SAR ${sar(A, Number.isInteger(A) ? 0 : 2)}` : 'Pay'} icon={CheckCircle2} onPress={save} busy={busy} disabled={!ok} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 12, paddingBottom: 60 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontSize: 16, fontWeight: '800', color: C.ink },
  label: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  big: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5, marginVertical: 2 },
  bar: { flexDirection: 'row', height: 7, borderRadius: 4, backgroundColor: C.field, overflow: 'hidden' },
  barFill: { backgroundColor: C.ok, borderRadius: 4 },
  row: { flexDirection: 'row', gap: 10 },
  paid: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.okSoft, borderRadius: 12, padding: 10 },
  paidText: { fontSize: 14, fontWeight: '800', color: C.ok },
  head: { fontSize: 13, fontWeight: '800', color: C.sub, letterSpacing: 0.3, textTransform: 'uppercase', paddingHorizontal: 6, marginBottom: -4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  lineBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  lineDesc: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  lineSub: { fontSize: 12, fontWeight: '600', color: C.sub, marginTop: 2 },
  lineAmt: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  payIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.okSoft, alignItems: 'center', justifyContent: 'center' },
  delete: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FCEBEB', minHeight: 50 },
  deleteText: { color: '#B42318', fontSize: 14.5, fontWeight: '800' },
  voidBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FCEBEB', minHeight: 48 },
  quick: { flexDirection: 'row', gap: 8, marginTop: -4 },
  quickBtn: { backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  quickText: { fontSize: 12.5, fontWeight: '700', color: C.text },
});
