/**
 * Route: /fin-ageing?side=ar|ap — who owes us (customers, unpaid invoices) or whom we owe
 * (suppliers, unpaid bills), split by how late: not due yet, 1–30, 31–60, 61–90, over 90 days.
 * Same figures as the web's AR / AP ageing. Tap a name for its open invoices / bills; a
 * customer's invoice opens on the phone, and a customer can be called or sent a WhatsApp
 * reminder from the row.
 */
import React, { useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, MessageCircle, Phone } from 'lucide-react-native';
import { ListSearch } from '@/components/ListSearch';
import { C } from '../../costs/formUi';
import { niceName, tap } from '../../trips/create/components/ui';
import { MONO } from '../financeUi';
import { AS_OFS, Card, Chips, ReportShell, Summary, amt, asOfOf, s as rs, sarWhole, ymdNice, type AsOfId } from './finReportUi';
import { finReportsApi, type AgeingRow, type Bucket } from './finReportsApi';
import { brandText } from '@mercon/mobile-shared/lib/brand';

const BUCKETS: { key: keyof Pick<AgeingRow, 'current' | 'days_1_30' | 'days_31_60' | 'days_61_90' | 'days_90_plus'>; doc: Bucket; label: string; color: string }[] = [
  { key: 'current', doc: 'current', label: 'Not due', color: '#4CC38A' },
  { key: 'days_1_30', doc: '1-30', label: '1–30 d', color: '#F5B85A' },
  { key: 'days_31_60', doc: '31-60', label: '31–60 d', color: '#F2965F' },
  { key: 'days_61_90', doc: '61-90', label: '61–90 d', color: '#E8644A' },
  { key: 'days_90_plus', doc: '90+', label: '90+ d', color: '#C0392B' },
];
const COLOR_OF: Record<Bucket, string> = Object.fromEntries(BUCKETS.map((b) => [b.doc, b.color])) as Record<Bucket, string>;

type Show = 'all' | 'overdue' | 'old';
const overdueOf = (r: AgeingRow) => r.days_1_30 + r.days_31_60 + r.days_61_90 + r.days_90_plus;
const digits = (p?: string | null) => (p ?? '').replace(/[^0-9]/g, '');

export default function AgeingScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ side?: string }>();
  const side: 'ar' | 'ap' = p.side === 'ap' ? 'ap' : 'ar';
  const [asOf, setAsOf] = useState<AsOfId>('today');
  const [show, setShow] = useState<Show>('all');
  const [search, setSearch] = useState('');
  const date = asOfOf(asOf);
  const q = useQuery({ queryKey: ['fin', 'ageing', side, date], queryFn: () => finReportsApi.ageing(side, date) });
  const d = q.data;

  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (d?.rows ?? [])
      .filter((r) => r.total > 0.004)
      .filter((r) => (show === 'overdue' ? overdueOf(r) > 0.004 : show === 'old' ? r.days_61_90 + r.days_90_plus > 0.004 : true))
      .filter((r) => !t || r.party_name.toLowerCase().includes(t))
      .sort((a, b) => overdueOf(b) - overdueOf(a) || b.total - a.total);
  }, [d, show, search]);

  const sum = d?.summary;
  const overdue = sum ? sum.total_1_30 + sum.total_31_60 + sum.total_61_90 + sum.total_90_plus : 0;
  const who = side === 'ar' ? 'customers' : 'suppliers';

  return (
    <ReportShell
      title={side === 'ar' ? 'Who owes us' : 'What we owe'}
      subtitle={`${side === 'ar' ? 'Unpaid invoices' : 'Unpaid bills'} · as of ${ymdNice(date)}`}
      query={q}
      top={<Chips value={asOf} onChange={setAsOf} options={AS_OFS} />}
    >
      {d && sum ? (
        <>
          <Summary
            kicker={side === 'ar' ? 'Customers owe us' : 'We owe suppliers'}
            big={sarWhole(sum.total_outstanding)}
            note={sum.total_outstanding ? `${sarWhole(overdue)} of it is overdue${sum.total_90_plus ? ` · ${sarWhole(sum.total_90_plus)} over 90 days` : ''}` : `Nothing ${side === 'ar' ? 'owed to us' : 'to pay'} right now`}
            bigTone={undefined}
          >
            <View style={st.bar}>
              {BUCKETS.map((b) => {
                const v = sum[`total_${b.key === 'current' ? 'current' : b.key.replace('days_', '')}` as keyof typeof sum] as number;
                return v > 0 ? <View key={b.key} style={{ flex: v, backgroundColor: b.color }} /> : null;
              })}
            </View>
            <View style={st.legend}>
              {BUCKETS.map((b) => {
                const v = sum[`total_${b.key === 'current' ? 'current' : b.key.replace('days_', '')}` as keyof typeof sum] as number;
                return (
                  <View key={b.key} style={st.legendItem}>
                    <View style={[st.dot, { backgroundColor: b.color }]} />
                    <Text style={st.legendLabel}>{b.label}</Text>
                    <Text style={[st.legendValue, MONO]} numberOfLines={1} adjustsFontSizeToFit>{Math.round(v).toLocaleString('en-US')}</Text>
                  </View>
                );
              })}
            </View>
          </Summary>

          <Chips value={show} onChange={setShow} options={[['all', `All ${who}`], ['overdue', 'Overdue'], ['old', 'Over 60 days']]} />
          <ListSearch value={search} onChangeText={setSearch} placeholder={side === 'ar' ? 'Search customer' : 'Search supplier'} />

          {rows.length ? (
            <Card>
              {rows.map((r, i) => (
                <Party key={r.party_id} row={r} side={side} last={i === rows.length - 1}
                  onDoc={(id) => (side === 'ar' ? router.push({ pathname: '/invoice-details', params: { id } }) : undefined)} />
              ))}
            </Card>
          ) : (
            <Text style={rs.empty}>{search || show !== 'all' ? 'Nobody matches.' : side === 'ar' ? 'No customer owes anything.' : 'No unpaid bills.'}</Text>
          )}
          <Text style={rs.empty}>Days late are counted from the due date. {side === 'ar' ? 'Record payments on the invoice.' : 'Pay bills on the web (Finance → Bills).'}</Text>
        </>
      ) : null}
    </ReportShell>
  );
}

function Party({ row: r, side, last, onDoc }: { row: AgeingRow; side: 'ar' | 'ap'; last: boolean; onDoc: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const late = overdueOf(r);
  const oldest = Math.max(0, ...r.docs.map((x) => x.days_overdue));
  const phone = digits(r.party?.phone);
  const remind = () => {
    const text = `Hello ${niceName(r.party_name)}, a friendly reminder from ${brandText('Mercon')}: ${sarWhole(r.total)} is open on your account${late > 0 ? `, of which ${sarWhole(late)} is past due` : ''}. Thank you.`;
    Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`).catch(() => {});
  };
  return (
    <View style={!last && rs.lineBorder}>
      <TouchableOpacity style={st.party} activeOpacity={0.7} onPress={() => { tap(); setOpen((o) => !o); }} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {open ? <ChevronDown size={15} color={C.sub} /> : <ChevronRight size={15} color={C.sub} />}
            <Text style={st.name} numberOfLines={1}>{niceName(r.party_name)}</Text>
          </View>
          <View style={st.miniBar}>
            {BUCKETS.map((b) => (r[b.key] > 0 ? <View key={b.key} style={{ flex: r[b.key], backgroundColor: b.color }} /> : null))}
          </View>
          <Text style={[st.sub, late > 0 && { color: C.bad }]} numberOfLines={1}>
            {late > 0 ? `${sarWhole(late)} overdue${oldest ? ` · oldest ${oldest} d late` : ''}` : 'Nothing overdue'}
            <Text style={st.subMuted}>{`  ·  ${r.docs.length || '—'} ${side === 'ar' ? 'invoice' : 'bill'}${r.docs.length === 1 ? '' : 's'}`}</Text>
          </Text>
        </View>
        <Text style={[st.total, MONO]}>{amt(r.total, 0)}</Text>
      </TouchableOpacity>

      {open ? (
        <View style={st.docs}>
          {side === 'ar' && phone ? (
            <View style={st.contact}>
              <TouchableOpacity style={st.contactBtn} onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})} accessibilityLabel={`Call ${r.party_name}`}>
                <Phone size={15} color="#1D4ED8" /><Text style={[st.contactText, { color: '#1D4ED8' }]}>Call</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.contactBtn, { backgroundColor: '#E3F7EA' }]} onPress={remind} accessibilityLabel={`Send ${r.party_name} a WhatsApp reminder`}>
                <MessageCircle size={15} color="#0F6B37" /><Text style={[st.contactText, { color: '#0F6B37' }]}>Remind on WhatsApp</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {r.docs.length ? [...r.docs].sort((a, b) => b.days_overdue - a.days_overdue).map((x) => (
            <TouchableOpacity key={x.id} style={st.doc} activeOpacity={side === 'ar' ? 0.7 : 1} disabled={side !== 'ar'} onPress={() => onDoc(x.id)}>
              <View style={[st.dot, { backgroundColor: COLOR_OF[x.bucket] ?? C.faint }]} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.docRef} numberOfLines={1}>{x.ref_id ?? (side === 'ar' ? 'Invoice' : 'Bill')}</Text>
                <Text style={st.docSub} numberOfLines={1}>
                  {x.due_date ? `Due ${ymdNice(x.due_date)}` : `Dated ${ymdNice(x.bill_date)}`}
                  {x.days_overdue > 0 ? ` · ${x.days_overdue} d late` : ' · not due yet'}
                </Text>
              </View>
              <Text style={[st.docAmt, MONO]}>{amt(x.balance)}</Text>
              {side === 'ar' ? <ChevronRight size={14} color={C.faint} /> : null}
            </TouchableOpacity>
          )) : <Text style={st.docSub}>No document list for this one.</Text>}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)', gap: 2, marginTop: 12 },
  legend: { flexDirection: 'row', marginTop: 12, gap: 4 },
  legendItem: { flex: 1, minWidth: 0, gap: 2 },
  legendLabel: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.6)' },
  legendValue: { fontSize: 13.5, fontWeight: '800', color: '#fff' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  party: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  name: { fontSize: 15, fontWeight: '700', color: C.ink, flexShrink: 1 },
  miniBar: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: '#F1F1F3', gap: 1 },
  sub: { fontSize: 12.5, fontWeight: '600', color: C.ok },
  subMuted: { color: C.sub, fontWeight: '500' },
  total: { fontSize: 15, fontWeight: '800', color: C.ink },
  docs: { marginLeft: 21, marginBottom: 10, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: '#EDEDF0', gap: 2 },
  contact: { flexDirection: 'row', gap: 8, paddingVertical: 6 },
  contactBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#E8EFFD', borderRadius: 10, paddingHorizontal: 11, height: 34 },
  contactText: { fontSize: 13, fontWeight: '700' },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8 },
  docRef: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  docSub: { fontSize: 12, color: C.sub, marginTop: 1 },
  docAmt: { fontSize: 13.5, fontWeight: '700', color: C.ink },
});
