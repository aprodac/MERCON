/**
 * Route: /invoice-details?id=… — one invoice. The top card: customer, total, status, balance and
 * when it is due, with a bar for how much is paid. What can be done depends on the status, as on
 * the web: a draft can be issued, edited or deleted; an issued invoice takes payments (amount,
 * account, day, method, reference), can be sent on WhatsApp or shared, and — while nothing is
 * paid — voided. Below: the lines (trip lines open the trip), the totals, the payments and the
 * activity log.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl, Modal, Pressable, Share, Linking, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban, Banknote, CheckCircle2, CircleDollarSign, FileDown, FilePen, MessageCircle, MoreHorizontal, Pencil, Send, Share2, ShieldCheck, Trash2,
} from 'lucide-react-native';
import { EXPENSE_PAYMENT_METHODS } from '@mercon/shared-types';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { tap, type PickerOption } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { C, ConfirmSheet, FormHeader, NumField, PickField, TextField, f, iconOptions, sar } from '../../costs/formUi';
import { financeApi, isOverdue, type InvoiceDetail } from '../../finance/financeApi';
import {
  ActionSheet, BigButton, Card, DateField, Heading, InfoRow, MONO, PAYMENT_METHOD_ICON, Tag, invoiceTag, money, riyadhYmd, todayYmd, ymdText, type SheetAction,
} from '../../finance/financeUi';
import { dueText } from './InvoiceListScreen';

const ACTION_TEXT: Record<string, string> = {
  INVOICE_DRAFT_CREATED: 'Draft created',
  INVOICE_DRAFT_UPDATED: 'Draft edited',
  INVOICE_ISSUED: 'Approved',
  INVOICE_PAYMENT_RECORDED: 'Payment recorded',
  INVOICE_VOIDED: 'Voided',
  INVOICE_SENT: 'Sent',
  CREDIT_NOTE_ISSUED: 'Credit note issued',
};

function shareText(i: InvoiceDetail) {
  const lines = [
    `Invoice ${i.ref_id ?? ''} — ${i.customer?.name ?? ''}`.trim(),
    `Date: ${ymdText(riyadhYmd(i.invoice_date))}${i.due_date ? ` · Due: ${ymdText(riyadhYmd(i.due_date))}` : ''}`,
    '',
    ...i.rows.map((l) => `• ${l.description}${l.quantity !== 1 ? ` × ${l.quantity}` : ''} — ${i.currency} ${sar(l.amount)}`),
    '',
    `Subtotal: ${i.currency} ${sar(i.subtotal)}`,
    `VAT: ${i.currency} ${sar(i.tax_amount)}`,
    `Total: ${i.currency} ${sar(i.total_amount)}`,
  ];
  if (i.paid_amount > 0) lines.push(`Paid: ${i.currency} ${sar(i.paid_amount)}`);
  if (i.balance_due > 0 && i.status !== 'Draft') lines.push(`Balance due: ${i.currency} ${sar(i.balance_due)}`);
  return lines.join('\n');
}

export default function InvoiceDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ id: string; saved?: string; reason?: string }>();
  const id = params.id;
  const q = useQuery({ queryKey: ['invoices', 'one', id], queryFn: () => financeApi.invoice(id), enabled: !!id });
  const activity = useQuery({ queryKey: ['invoices', 'activity', id], queryFn: () => financeApi.activity(id), enabled: !!id });
  // Coming from the form: say what happened to the save.
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(() =>
    params.saved === 'issued' ? { text: 'Invoice approved' }
      : params.saved === 'draft' ? { text: 'Saved as a draft' }
        : params.saved === 'issue-failed' ? { text: `Saved as a draft, but not approved: ${params.reason ?? ''}`, error: true } : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<null | 'issue' | 'void' | 'delete'>(null);
  const [paying, setPaying] = useState(false);
  const [more, setMore] = useState(false);

  const i = q.data;
  if (!i) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Invoice" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>{q.isError ? <Text style={f.hint}>Couldn’t load this invoice.</Text> : <ActivityIndicator color={C.brand} />}</View>
      </SafeAreaView>
    );
  }

  const overdue = isOverdue(i);
  const tag = invoiceTag(i.status, overdue);
  const due = dueText(i);
  const open = i.status === 'Issued' || i.status === 'PartiallyPaid';
  const paidPct = i.total_amount > 0 ? Math.min(1, Math.max(0, (i.total_amount - i.balance_due) / i.total_amount)) : 0;
  const canVoid = i.status === 'Issued' && i.payments.length === 0 && i.credited_amount <= 0 && i.zatca_status !== 'CLEARED' && i.zatca_status !== 'REPORTED';
  const phone = (i.customer?.whatsapp_number || i.customer?.contact_phone || '').replace(/[^0-9]/g, '');

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['dashboard', 'actions', 'invoices'] });
  };
  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setAsk(null);
    setBusy(key);
    try { await fn(); refresh(); setToast({ text: ok }); } catch (e) { setToast({ text: (e as Error).message, error: true }); } finally { setBusy(null); }
  };
  const remove = async () => {
    setAsk(null);
    setBusy('delete');
    try { await financeApi.deleteDraft(i.id); refresh(); router.back(); } catch (e) { setToast({ text: (e as Error).message, error: true }); setBusy(null); }
  };
  const share = async () => {
    try {
      const r = await Share.share({ message: shareText(i) });
      if (r.action === Share.sharedAction) { await financeApi.logSent(i.id, 'copy'); activity.refetch(); }
    } catch { /* closed */ }
  };
  const pdf = async () => {
    setBusy('pdf');
    try {
      await financeApi.shareTaxInvoicePdf(i.id, i.ref_id);
      if (i.status !== 'Draft') { await financeApi.logSent(i.id, 'copy'); activity.refetch(); }
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };
  const whatsapp = async () => {
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(shareText(i))}`;
    try { await Linking.openURL(url); await financeApi.logSent(i.id, 'whatsapp'); activity.refetch(); } catch { setToast({ text: 'WhatsApp could not open', error: true }); }
  };

  const moreActions: SheetAction[] = [
    { icon: FileDown, label: i.status === 'Draft' ? 'Preview PDF' : 'Tax invoice PDF', sub: i.status === 'Draft' ? 'A draft, without the QR code' : 'In your invoice layout — send on WhatsApp, email or save', tone: 'coral', onPress: pdf },
    ...(phone && i.status !== 'Draft' ? [{ icon: MessageCircle, label: 'Send on WhatsApp', sub: `To ${i.customer?.name}`, tone: 'green' as const, onPress: whatsapp }] : []),
    { icon: Share2, label: 'Share as text', sub: 'Lines, totals and balance', tone: 'blue', onPress: share },
    ...(canVoid ? [{ icon: Ban, label: 'Void invoice', sub: 'Cancels it and reverses its ledger entry', tone: 'bad' as const, onPress: () => setAsk('void') }] : []),
  ];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader
        title={i.ref_id ?? 'Invoice'}
        sub={i.status === 'Draft' ? 'Draft — not sent yet' : `Issued ${ymdText(riyadhYmd(i.invoice_date))}`}
        onBack={() => router.back()}
        right={<TouchableOpacity onPress={() => { tap(); setMore(true); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="More actions"><MoreHorizontal size={22} color={C.ink} /></TouchableOpacity>}
      />
      <ScrollView style={s.page} contentContainerStyle={[s.body, { paddingBottom: 40 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); activity.refetch(); }} />}>
        <Card style={{ gap: 12 }}>
          <TouchableOpacity style={s.who} onPress={() => router.push({ pathname: '/customer-details', params: { id: i.customerId } })} accessibilityRole="button">
            <Face kind="customer" name={i.customer?.name ?? ''} image={i.customer?.logo_url ?? null} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.custName} numberOfLines={1}>{i.customer?.name}</Text>
              <Text style={f.hint}>{i.customer?.payment_terms ? `Terms: ${i.customer.payment_terms}` : 'Customer'}</Text>
            </View>
            <Tag text={tag.text} tone={tag.tone} />
          </TouchableOpacity>
          <View>
            <Text style={s.label}>{open ? 'Balance due' : 'Total'}</Text>
            <Text style={[s.big, MONO, overdue && { color: C.bad }]}>{money(open ? i.balance_due : i.total_amount, i.currency, 2)}</Text>
            {open ? <Text style={f.hint}>{`of ${money(i.total_amount, i.currency, 2)}${due ? ` · ${due.text}` : ''}`}</Text> : due ? <Text style={f.hint}>{due.text}</Text> : null}
          </View>
          {open || i.status === 'Paid' ? (
            <View style={s.bar}><View style={[s.barFill, { flex: paidPct }]} /><View style={{ flex: 1 - paidPct }} /></View>
          ) : null}

          {i.status === 'Draft' ? (
            <View style={s.row}>
              <BigButton label="Edit" icon={Pencil} ghost onPress={() => router.push({ pathname: '/invoice-create', params: { id: i.id } })} />
              <BigButton label="Approve" icon={CheckCircle2} busy={busy === 'issue'} onPress={() => setAsk('issue')} />
            </View>
          ) : open ? (
            <View style={s.row}>
              <BigButton label={phone ? 'WhatsApp' : 'Share'} icon={phone ? MessageCircle : Share2} ghost onPress={phone ? whatsapp : share} />
              <BigButton label="Record payment" icon={CircleDollarSign} onPress={() => setPaying(true)} />
            </View>
          ) : i.status === 'Paid' ? (
            <View style={[s.paid]}><CheckCircle2 size={16} color={C.ok} /><Text style={s.paidText}>Paid in full</Text></View>
          ) : null}
          <View style={s.row}>
            <BigButton label={i.status === 'Draft' ? 'Preview draft PDF' : 'Tax invoice PDF'} icon={FileDown} ghost busy={busy === 'pdf'} onPress={pdf} />
          </View>
        </Card>

        {i.zatca_status ? (
          <View style={[s.zatca, i.zatca_status === 'REJECTED' ? { backgroundColor: '#FCEBEB' } : null]}>
            <ShieldCheck size={16} color={i.zatca_status === 'REJECTED' ? C.bad : C.ok} />
            <View style={{ flex: 1 }}>
              <Text style={[s.zatcaTitle, i.zatca_status === 'REJECTED' ? { color: C.bad } : null]}>
                {i.zatca_status === 'CLEARED' ? `Cleared by ZATCA${i.zatca_icv ? ` · #${i.zatca_icv}` : ''}` : i.zatca_status === 'REPORTED' ? 'Reported to ZATCA' : 'ZATCA rejected it — fix and issue again'}
              </Text>
              {i.zatca_messages?.length ? <Text style={s.zatcaText}>{i.zatca_messages.join('\n')}</Text> : null}
            </View>
          </View>
        ) : null}

        <Heading title={`Lines · ${i.rows.length}`} />
        <Card style={{ paddingVertical: 4 }}>
          {i.rows.map((l, n) => (
            <TouchableOpacity
              key={n}
              style={[s.line, n > 0 && s.lineBorder]}
              disabled={l.trips.length !== 1}
              onPress={() => l.trips.length === 1 && router.push({ pathname: '/trip-details', params: { id: l.trips[0].id } })}
              accessibilityRole={l.trips.length === 1 ? 'button' : undefined}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.lineDesc} numberOfLines={2}>{l.description}</Text>
                <Text style={s.lineSub}>
                  {[l.quantity !== 1 ? `${l.quantity} × ${sar(l.rate)}` : null, l.trips.length > 1 && l.quantity === 1 ? `${l.trips.length} trips` : null, `VAT ${l.tax_rate}%`, l.awb].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={[s.lineAmt, MONO]}>{sar(l.amount)}</Text>
            </TouchableOpacity>
          ))}
        </Card>

        <Card>
          <InfoRow label="Subtotal" value={`${i.currency} ${sar(i.subtotal)}`} />
          <InfoRow label="VAT" value={`${i.currency} ${sar(i.tax_amount)}`} />
          <InfoRow label="Total" value={`${i.currency} ${sar(i.total_amount)}`} strong last={i.status === 'Draft'} />
          {i.status !== 'Draft' ? (
            <>
              <InfoRow label="Paid" value={`${i.currency} ${sar(i.paid_amount)}`} />
              {i.credited_amount > 0 ? <InfoRow label="Credited" value={`${i.currency} ${sar(i.credited_amount)}`} /> : null}
              <InfoRow label="Balance due" value={`${i.currency} ${sar(i.balance_due)}`} strong last />
            </>
          ) : null}
        </Card>

        <Card>
          <InfoRow label="Invoice date" value={ymdText(riyadhYmd(i.invoice_date))} />
          <InfoRow label="Due date" value={i.due_date ? ymdText(riyadhYmd(i.due_date)) : '—'} last={!i.po_number} />
          {i.po_number ? <InfoRow label="PO number" value={i.po_number} last /> : null}
        </Card>

        {i.payments.length ? (
          <>
            <Heading title={`Payments · ${i.payments.length}`} />
            <Card style={{ paddingVertical: 4 }}>
              {i.payments.map((p, n) => (
                <View key={p.id} style={[s.line, n > 0 && s.lineBorder]}>
                  <View style={s.payIcon}><Banknote size={16} color={C.ok} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.lineDesc}>{ymdText(riyadhYmd(p.payment_date))}</Text>
                    <Text style={s.lineSub} numberOfLines={1}>{[p.account?.name, p.payment_method, p.reference].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={[s.lineAmt, MONO, { color: C.ok }]}>{`+${sar(p.amount)}`}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {i.notes || i.terms ? (
          <>
            <Heading title="Notes & terms" />
            <Card style={{ gap: 8 }}>
              {i.notes ? <Text style={s.note}>{i.notes}</Text> : null}
              {i.terms ? <Text style={[s.note, { color: C.sub, fontSize: 13 }]}>{i.terms}</Text> : null}
            </Card>
          </>
        ) : null}

        {activity.data?.length ? (
          <>
            <Heading title="Activity" />
            <Card style={{ paddingVertical: 6 }}>
              {activity.data.map((a, n) => (
                <View key={a.id} style={s.act}>
                  <View style={s.actRail}>
                    <View style={s.actDot} />
                    {n < activity.data!.length - 1 ? <View style={s.actLine} /> : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: 12 }}>
                    <Text style={s.actTitle}>
                      {`${ACTION_TEXT[a.action] ?? a.action.replace(/_/g, ' ').toLowerCase()}${a.details.channel ? ` · ${a.details.channel}` : ''}${a.details.amount && a.action === 'INVOICE_PAYMENT_RECORDED' ? ` · SAR ${sar(Number(a.details.amount))}` : ''}`}
                    </Text>
                    <Text style={s.lineSub}>{`${new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh' })}${a.by ? ` · ${a.by}` : ''}`}</Text>
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {i.status === 'Draft' ? (
          <TouchableOpacity style={s.delete} onPress={() => { tap(); setAsk('delete'); }} disabled={busy === 'delete'} accessibilityRole="button">
            {busy === 'delete' ? <ActivityIndicator color="#B42318" /> : <><Trash2 size={16} color="#B42318" /><Text style={s.deleteText}>Delete draft</Text></>}
          </TouchableOpacity>
        ) : null}
        {i.status === 'Void' ? (
          <View style={s.voidNote}><FilePen size={14} color={C.sub} /><Text style={[f.hint, { flex: 1, marginTop: 0 }]}>Voided — its trips can be billed again on a new invoice.</Text></View>
        ) : null}
      </ScrollView>

      <ConfirmSheet
        visible={ask === 'issue'}
        title={`Approve ${money(i.total_amount, i.currency, 2)} to ${i.customer?.name}?`}
        text="The invoice with its QR code is made. It gets its number for good, its trips are marked invoiced, and it posts to the ledger. With ZATCA e-invoicing on, ZATCA clears it first. After this it can’t be edited — corrections go through a credit note."
        yes="Approve invoice"
        onYes={() => run('issue', () => financeApi.issue(i.id), 'Invoice approved')}
        onNo={() => setAsk(null)}
      />
      <ConfirmSheet
        visible={ask === 'void'}
        title={`Void ${i.ref_id}?`}
        text="It is cancelled, its ledger entry is reversed and its trips can be billed again. This can’t be undone."
        yes="Void invoice"
        no="Keep it"
        onYes={() => run('void', () => financeApi.voidInvoice(i.id), 'Invoice voided')}
        onNo={() => setAsk(null)}
      />
      <ConfirmSheet
        visible={ask === 'delete'}
        title="Delete this draft?"
        text="The draft is removed and its trips go back to Ready to bill."
        yes="Delete"
        no="Keep it"
        onYes={remove}
        onNo={() => setAsk(null)}
      />
      <ActionSheet visible={more} title={i.ref_id ?? 'Invoice'} actions={moreActions} onClose={() => setMore(false)} />
      {paying ? <PaymentSheet
        visible
        invoice={i}
        onClose={() => setPaying(false)}
        onSaved={(amt) => { setPaying(false); refresh(); setToast({ text: `Payment of SAR ${sar(amt)} recorded` }); }}
      /> : null}
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function PaymentSheet({ visible, invoice, onClose, onSaved }: { visible: boolean; invoice: InvoiceDetail; onClose: () => void; onSaved: (amount: number) => void }) {
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState(String(invoice.balance_due));
  const [accountPick, setAccountId] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [method, setMethod] = useState('Bank Transfer');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accounts = useQuery({ queryKey: ['finance', 'payment-accounts'], queryFn: () => operatorService.paymentAccounts(), staleTime: 10 * 60_000, enabled: visible });

  // A bank account by default (most customers pay by transfer), else the first one.
  const list = accounts.data ?? [];
  const accountId = accountPick || (list.find((a) => !a.is_cash) ?? list[0])?.accountId || '';

  const A = Number(amount);
  const tooMuch = A > invoice.balance_due + 0.001;
  const ok = A > 0 && !tooMuch && !!accountId;
  const accountOptions: PickerOption[] = (accounts.data ?? []).map((a) => ({ value: a.accountId, label: a.name, sub: a.is_cash ? 'Cash' : 'Bank' }));

  const save = async () => {
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await financeApi.recordPayment(invoice.id, { amount: A, accountId, payment_date: `${day}T12:00:00+03:00`, payment_method: method, reference: ref.trim() || null });
      onSaved(A);
      setRef('');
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
          <Text style={f.sheetTitle}>{`Payment · ${invoice.ref_id ?? ''}`}</Text>
          <NumField label={`Amount received — ${sar(invoice.balance_due)} due`} value={amount} onChange={setAmount} prefix="SAR" big warn={tooMuch ? 'More than the balance due' : null} />
          <View style={s.quick}>
            {[1, 0.5].map((p) => (
              <TouchableOpacity key={p} style={s.quickBtn} onPress={() => { tap(); setAmount(String(Math.round(invoice.balance_due * p * 100) / 100)); }} accessibilityRole="button">
                <Text style={s.quickText}>{p === 1 ? 'Full balance' : 'Half'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {accounts.data && !accounts.data.length ? (
            <Text style={[f.hint, { color: C.bad }]}>No cash or bank account is set up yet. Add one on the web dashboard under Finance.</Text>
          ) : (
            <PickField label="Received into" title="Received into" value={accountId} onChange={setAccountId} options={accountOptions} placeholder={accounts.isLoading ? 'Loading…' : 'Choose an account'} />
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <DateField label="Received on" value={day} onChange={setDay} />
            <PickField label="Method" title="Method" value={method} onChange={setMethod} options={iconOptions(EXPENSE_PAYMENT_METHODS.map((m) => ({ value: m, label: m, icon: PAYMENT_METHOD_ICON[m] })))} style={{ flex: 1, minWidth: 0 }} />
          </View>
          <TextField label="Reference" value={ref} onChange={setRef} placeholder="Transfer no. or cheque no. (optional)" />
          {error ? <Text style={[f.hint, { color: C.bad }]}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <BigButton label="Cancel" ghost onPress={onClose} />
            <BigButton label="Save payment" icon={CheckCircle2} onPress={save} busy={busy} disabled={!ok} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  custName: { fontSize: 16, fontWeight: '800', color: C.ink },
  label: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  big: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5 },
  bar: { flexDirection: 'row', height: 7, borderRadius: 4, backgroundColor: C.field, overflow: 'hidden' },
  barFill: { backgroundColor: C.ok, borderRadius: 4 },
  row: { flexDirection: 'row', gap: 10 },
  paid: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.okSoft, borderRadius: 12, padding: 10 },
  paidText: { fontSize: 14, fontWeight: '800', color: C.ok },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  lineBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  lineDesc: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  lineSub: { fontSize: 12, fontWeight: '600', color: C.sub, marginTop: 2 },
  lineAmt: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  payIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.okSoft, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: 14.5, color: C.text, lineHeight: 21 },
  act: { flexDirection: 'row', gap: 10 },
  actRail: { width: 14, alignItems: 'center', paddingTop: 5 },
  actDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.brand },
  actLine: { flex: 1, width: 2, backgroundColor: C.line, marginTop: 3 },
  actTitle: { fontSize: 14, fontWeight: '700', color: C.ink, textTransform: 'capitalize' },
  delete: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FCEBEB', minHeight: 50 },
  deleteText: { color: '#B42318', fontSize: 14.5, fontWeight: '800' },
  voidNote: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 },
  quick: { flexDirection: 'row', gap: 8, marginTop: -4 },
  zatca: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: '#EAF3DE', borderRadius: 14, padding: 12 },
  zatcaTitle: { fontSize: 14, fontWeight: '800', color: '#27500A' },
  zatcaText: { fontSize: 12, color: C.sub, marginTop: 4, lineHeight: 17 },
  quickBtn: { backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  quickText: { fontSize: 12.5, fontWeight: '700', color: C.text },
});
