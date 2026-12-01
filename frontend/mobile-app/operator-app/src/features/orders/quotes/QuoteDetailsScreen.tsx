/**
 * Route: /quote-details?id= — one service quote (Multi-service round 2, phase 3), as the web: state,
 * customer and dates, the services with their amounts, totals, our cost and margin (office only),
 * and the next step in the bottom bar: Send the PDF (share sheet) and mark it sent · Accepted ·
 * Make the job order (or open it). Rejected (with the reason), Reopen, Edit and Delete sit above.
 */
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ClipboardList, Pencil, RotateCcw, Send, Share2, Trash2, X } from 'lucide-react-native';
import { quoteLook, quoteQtyText, type ServiceQuote } from '@mercon/shared-types';
import { BottomBar, Button, Card, SectionLabel, color, tone } from '@/ui';
import { SkeletonRows, fmtSar, tap } from '../../trips/create/components/ui';
import { CuePill } from '../../workers/workerBits';
import { ServiceDot } from '../orderBits';
import { Note } from '../create/orderFormUi';
import { QUOTES_KEY, quotesApi } from './quotesApi';

const dayText = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const UNIT: Record<string, string> = { Trip: '/ trip', Hour: '/ h', Day: '/ day', Job: '/ job' };

export default function QuoteDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const key = [...QUOTES_KEY, 'one', id];
  const q = useQuery({ queryKey: key, queryFn: () => quotesApi.get(String(id)), enabled: !!id });
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const x = q.data;
  const store = (n: ServiceQuote) => { qc.setQueryData(key, n); qc.invalidateQueries({ queryKey: QUOTES_KEY }); };
  const run = async (what: string, fn: () => Promise<void>) => {
    tap(); setBusy(what); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/quotes' as any));

  const sendPdf = () => run('share', async () => {
    await quotesApi.share(x!);
    if (x!.status === 'Draft') Alert.alert('Mark it sent?', `${x!.ref_id} is still a draft.`, [
      { text: 'Not yet', style: 'cancel' }, { text: 'Mark sent', onPress: () => run('send', async () => store(await quotesApi.move(x!.id, 'send'))) },
    ]);
  });
  const makeOrder = () => run('order', async () => {
    const r = await quotesApi.order(x!.id);
    store(r.data);
    qc.invalidateQueries({ queryKey: ['job-orders', 'list'] });
    router.push({ pathname: '/order-details', params: { id: r.order.id } } as any);
  });
  const remove = () => Alert.alert(`Delete ${x?.ref_id}?`, 'It is removed from the list.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => run('delete', async () => { await quotesApi.remove(x!.id); qc.invalidateQueries({ queryKey: QUOTES_KEY }); back(); }) },
  ]);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={back} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Back"><ArrowLeft size={20} color={color.ink} /></Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>{x?.ref_id ?? 'Quote'}</Text>
          <Text style={s.sub} numberOfLines={1}>{x?.customer.name ?? ' '}</Text>
        </View>
        {x ? <CuePill look={quoteLook(x.state, !!x.order)} size="md" /> : null}
      </View>
      {q.isLoading ? <View style={s.pad}><SkeletonRows rows={4} height={70} /></View>
        : q.isError || !x ? <View style={s.pad}><Note tone="bad" text={(q.error as Error)?.message ?? 'Quote not found'} /></View>
          : (
            <>
              <ScrollView contentContainerStyle={s.body}>
                {x.state === 'Expired' ? <Note text="Past its valid-until date with no answer. Edit the date and send it again, or mark the answer." /> : null}
                {x.status === 'Rejected' && x.reject_reason ? <Note tone="bad" text={`Rejected: ${x.reject_reason}`} /> : null}
                <Card style={{ gap: 6 }}>
                  {x.subject ? <Text style={s.subject}>{x.subject}</Text> : null}
                  <Fact k="Customer" v={x.customer.name} />
                  {x.contact_name ? <Fact k="Attention of" v={x.contact_name} /> : null}
                  <Fact k="Date" v={dayText(x.quote_date)} />
                  <Fact k="Valid until" v={dayText(x.valid_until)} warn={x.state === 'Expired'} />
                  {x.order ? <Fact k="Job order" v={x.order.ref_id} /> : null}
                </Card>

                <SectionLabel title="Services" count={x.lines.length} />
                <Card padded={false}>
                  {x.lines.map((l, i) => (
                    <View key={l.id} style={[s.line, i > 0 && s.sep]}>
                      <ServiceDot service={l.service} size={28} />
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={s.lineName} numberOfLines={2}>{l.description}</Text>
                        <Text style={s.lineSub} numberOfLines={2}>{[quoteQtyText(l), `SAR ${fmtSar(l.unit_price)} ${UNIT[l.rate_unit]}`, l.site_name, l.service_rate_id ? 'agreed rate' : null].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <Text style={s.amount}>{fmtSar(l.amount)}</Text>
                    </View>
                  ))}
                </Card>

                <Card style={{ gap: 6 }}>
                  <Row k="Subtotal" v={`SAR ${fmtSar(x.subtotal)}`} />
                  <Row k={`VAT ${x.tax_rate}%`} v={`SAR ${fmtSar(x.tax_amount)}`} />
                  <Row k="Total" v={`SAR ${fmtSar(x.total_amount)}`} strong />
                  <View style={s.office}>
                    <Row k="Our cost" v={`SAR ${fmtSar(x.cost)}`} />
                    <Row k="Margin" v={x.margin_pct != null ? `SAR ${fmtSar(x.subtotal - x.cost)} · ${x.margin_pct}%` : '—'} tone={x.margin_pct != null && x.margin_pct < 0 ? tone.red.fg : tone.green.fg} />
                    <Text style={s.officeNote}>Not on the PDF.</Text>
                  </View>
                </Card>

                {reason != null ? (
                  <Card style={{ gap: 8 }}>
                    <Text style={s.lineName}>Why did they say no?</Text>
                    <TextInput autoFocus value={reason} onChangeText={setReason} placeholder="Price, dates, another supplier…" placeholderTextColor={color.faint} style={s.input} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button label="Cancel" kind="secondary" onPress={() => setReason(null)} style={{ flex: 1 }} />
                      <Button label="Mark rejected" kind="primary" disabled={reason.trim().length < 2} loading={busy === 'reject'} style={{ flex: 1 }}
                        onPress={() => run('reject', async () => { store(await quotesApi.reject(x.id, reason.trim())); setReason(null); })} />
                    </View>
                  </Card>
                ) : null}

                <View style={s.more}>
                  {!x.order && x.status !== 'Rejected' ? <SmallLink icon={Pencil} label="Edit" onPress={() => router.push({ pathname: '/quote-edit', params: { id: x.id } } as any)} /> : null}
                  {(x.status === 'Draft' || x.status === 'Sent' || (x.status === 'Accepted' && !x.order)) && reason == null ? <SmallLink icon={X} label="Rejected" onPress={() => setReason('')} /> : null}
                  {!x.order && x.status !== 'Draft' ? <SmallLink icon={RotateCcw} label="Reopen" onPress={() => run('reopen', async () => store(await quotesApi.move(x.id, 'reopen')))} /> : null}
                  {!x.order ? <SmallLink icon={Trash2} label="Delete" onPress={remove} /> : null}
                </View>
              </ScrollView>
              <BottomBar note={error} noteTone="red">
                <Button label="Send PDF" kind="secondary" icon={Share2} loading={busy === 'share'} onPress={sendPdf} style={{ flex: 1 }} />
                {x.status === 'Draft' ? <Button label="Mark sent" icon={Send} loading={busy === 'send'} onPress={() => run('send', async () => store(await quotesApi.move(x.id, 'send')))} style={{ flex: 1 }} />
                  : x.status === 'Sent' ? <Button label="Accepted" icon={Check} loading={busy === 'accept'} onPress={() => run('accept', async () => store(await quotesApi.move(x.id, 'accept')))} style={{ flex: 1 }} />
                    : x.status === 'Accepted' && !x.order ? <Button label="Make job order" kind="brand" icon={ClipboardList} loading={busy === 'order'} onPress={makeOrder} style={{ flex: 1 }} />
                      : x.order ? <Button label={`Open ${x.order.ref_id}`} icon={ClipboardList} onPress={() => router.push({ pathname: '/order-details', params: { id: x.order!.id } } as any)} style={{ flex: 1 }} /> : null}
              </BottomBar>
            </>
          )}
    </SafeAreaView>
  );
}

function Fact({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return <View style={s.fact}><Text style={s.factK}>{k}</Text><Text style={[s.factV, warn && { color: tone.amber.fg }]} numberOfLines={1}>{v}</Text></View>;
}
function Row({ k, v, strong, tone: t }: { k: string; v: string; strong?: boolean; tone?: string }) {
  return <View style={s.fact}><Text style={[s.factK, strong && { color: color.ink, fontWeight: '800' }]}>{k}</Text><Text style={[s.factV, strong && { fontSize: 17, fontWeight: '900' }, t ? { color: t } : null]}>{v}</Text></View>;
}
function SmallLink({ icon: Icon, label, onPress }: { icon: typeof Pencil; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [s.small, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      <Icon size={14} color={color.muted} /><Text style={s.smallText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fff' },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12.5, fontWeight: '600', color: color.muted },
  pad: { padding: 16 },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  subject: { fontSize: 15.5, fontWeight: '800', color: color.ink, marginBottom: 2 },
  fact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  factK: { fontSize: 13.5, color: color.muted, fontWeight: '600' },
  factV: { fontSize: 14, color: color.ink, fontWeight: '700', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  lineName: { fontSize: 14.5, fontWeight: '800', color: color.ink },
  lineSub: { fontSize: 12.5, color: color.muted },
  amount: { fontSize: 14, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  office: { marginTop: 6, borderRadius: 12, backgroundColor: color.fill, padding: 10, gap: 4 },
  officeNote: { fontSize: 11.5, color: color.faint },
  input: { fontSize: 15, color: color.ink, backgroundColor: color.fill, borderRadius: 12, paddingHorizontal: 12, height: 46 },
  more: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  small: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#fff' },
  smallText: { fontSize: 13, fontWeight: '700', color: color.muted },
});
