/**
 * /fin-vat         VAT return — the ZATCA return boxes for a quarter: VAT on sales minus VAT on
 *                  purchases = what to pay (or get back). Same as the web's VAT return.
 * /fin-trip-profit Trip profit — every trip's revenue, costs and margin; loss-making and
 *                  unpriced trips one tap away. Same as the web's Trip profitability (by trip).
 */
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { C } from '../../costs/formUi';
import { niceName, tap } from '../../trips/create/components/ui';
import { todayIn, addDays } from '../../reports/reportModel';
import { MONO } from '../financeUi';
import { Card, Chips, Heading, Line, RANGES, ReportShell, Summary, amt, rangeOf, s as rs, sarWhole, ymdNice, type RangeId } from './finReportUi';
import { finReportsApi, type VatBox } from './finReportsApi';
import { RESULT_BAD, RESULT_GOOD, SegmentedBar, Waterfall } from './finCharts';

/* ───────── VAT return ───────── */

const BOX: Record<VatBox, { no: string; label: string; hint: string }> = {
  standard_sales: { no: '1', label: 'Sales at 15%', hint: 'Invoice lines with VAT' },
  zero_sales: { no: '3–4', label: 'Zero-rated sales and exports', hint: 'Invoice lines at 0%, e.g. international freight' },
  standard_purchases: { no: '7', label: 'Purchases at 15%', hint: 'Approved bills and expenses with VAT' },
  no_vat_purchases: { no: '10–11', label: 'Purchases without VAT', hint: 'Approved bills with no VAT' },
};

/** The last 5 quarters, newest first: id "2026-Q4". */
function quarters(): { id: string; from: string; to: string; label: string }[] {
  const today = todayIn();
  let y = Number(today.slice(0, 4));
  let q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1;
  const out = [];
  for (let i = 0; i < 5; i += 1) {
    const m = (q - 1) * 3 + 1;
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const nextStart = q === 4 ? `${y + 1}-01-01` : `${y}-${String(m + 3).padStart(2, '0')}-01`;
    const end = addDays(nextStart, -1);
    out.push({ id: `${y}-Q${q}`, from, to: end > today ? today : end, label: i === 0 ? `This quarter (Q${q})` : `Q${q} ${y}` });
    q -= 1;
    if (q === 0) { q = 4; y -= 1; }
  }
  return out;
}

export function VatReturnScreen() {
  const qs = useMemo(() => quarters(), []);
  const [qid, setQid] = useState(qs[1]?.id ?? qs[0].id);
  const cur = qs.find((x) => x.id === qid) ?? qs[0];
  const q = useQuery({ queryKey: ['fin', 'vat', cur.from, cur.to], queryFn: () => finReportsApi.vatReturn(cur.from, cur.to) });
  const d = q.data;
  const pay = (d?.net_vat ?? 0) >= 0;
  return (
    <ReportShell title="VAT return" subtitle={`${ymdNice(cur.from)} – ${ymdNice(cur.to)}`} query={q}
      top={<Chips value={qid} onChange={setQid} options={qs.map((x) => [x.id, x.label] as [string, string])} />}>
      {d ? (
        <>
          <Summary
            kicker={pay ? 'VAT to pay ZATCA' : 'VAT to get back from ZATCA'}
            big={sarWhole(Math.abs(d.net_vat))}
            bigTone={pay ? undefined : 'good'}
            note="VAT on sales minus VAT on purchases"
            stats={[
              { label: 'On sales', value: amt(d.sales.vat) },
              { label: 'On purchases', value: amt(d.purchases.vat) },
              { label: 'Documents', value: String(d.documents?.length ?? 0) },
            ]}
          >
            <Waterfall
              height={170}
              hint="Tap a column for its amount"
              steps={[
                { label: 'On sales', value: d.sales.vat, kind: 'start' },
                { label: 'On purchases', value: -d.purchases.vat, kind: 'delta' },
                { label: pay ? 'To pay' : 'To reclaim', value: d.net_vat, kind: 'total' },
              ]}
            />
          </Summary>
          <Heading title="Sales" />
          <Card>
            {(['standard_sales', 'zero_sales'] as VatBox[]).map((b, i) => (
              <Line key={b} name={`Box ${BOX[b].no} · ${BOX[b].label}`} sub={`${amt(d.boxes[b]?.amount)} · ${d.boxes[b]?.docs ?? 0} doc${d.boxes[b]?.docs === 1 ? '' : 's'}${d.boxes[b]?.adjustment ? ` · adj. ${amt(d.boxes[b].adjustment)}` : ''}`}
                value={d.boxes[b]?.vat ?? 0} last={i === 1} />
            ))}
          </Card>
          <Heading title="Purchases" />
          <Card>
            {(['standard_purchases', 'no_vat_purchases'] as VatBox[]).map((b, i) => (
              <Line key={b} name={`Box ${BOX[b].no} · ${BOX[b].label}`} sub={`${amt(d.boxes[b]?.amount)} · ${d.boxes[b]?.docs ?? 0} doc${d.boxes[b]?.docs === 1 ? '' : 's'}`}
                value={d.boxes[b]?.vat ?? 0} last={i === 1} />
            ))}
          </Card>
          <Card>
            <Line name="VAT on sales" value={d.sales.vat} />
            <Line name="VAT on purchases" value={-d.purchases.vat} />
            <Line name={pay ? 'Net VAT to pay' : 'Net VAT to reclaim'} value={d.net_vat} strong last tone={pay ? undefined : 'good'} />
          </Card>
          <Text style={rs.empty}>Approved and issued documents only, by their document date. File the return on the ZATCA portal; the document list is on the web (Finance → VAT return → Download).</Text>
        </>
      ) : null}
    </ReportShell>
  );
}

/* ───────── Trip profit ───────── */

type Only = 'all' | 'loss' | 'unpriced';

export function TripProfitScreen() {
  const router = useRouter();
  const [range, setRange] = useState<RangeId>('month');
  const [only, setOnly] = useState<Only>('all');
  const r = rangeOf(range);
  const q = useQuery({
    queryKey: ['fin', 'trip-profit', r.from, r.to, only],
    queryFn: () => finReportsApi.tripProfit({ from: r.from, to: r.to, only: only === 'all' ? undefined : only, sort: only === 'loss' ? 'margin' : 'date', dir: only === 'loss' ? 'asc' : 'desc' }),
  });
  const d = q.data;
  const t = d?.summary;
  const max = Math.max(1, ...(d?.rows ?? []).map((x) => Math.abs(x.margin)));
  return (
    <ReportShell title="Trip profit" subtitle={`${ymdNice(r.from)} – ${ymdNice(r.to)}`} query={q}
      top={<Chips value={range} onChange={setRange} options={RANGES} />}>
      {d && t ? (
        <>
          <Summary
            kicker={`${t.trips} trip${t.trips === 1 ? '' : 's'} · ${r.label}`}
            big={sarWhole(t.margin)}
            bigTone={t.margin < 0 ? 'bad' : 'good'}
            note={t.marginPct == null ? 'No priced trips yet' : `${Math.round(t.marginPct)}% margin after driver pay, hired trucks and trip costs`}
            stats={[
              { label: 'Revenue', value: amt(t.revenue) },
              { label: 'Costs', value: amt(t.cost) },
              { label: 'Loss / no price', value: `${t.lossTrips} / ${t.unpricedTrips}`, tone: t.lossTrips || t.unpricedTrips ? 'warn' : 'good' },
            ]}
          >
            {t.revenue > 0 ? (
              <>
                <Text style={st.chartTitle}>Where each riyal of revenue went</Text>
                <SegmentedBar parts={[
                  { key: 'dp', label: 'Driver pay', value: t.driverPay, color: '#eb6834' },
                  { key: 'sub', label: 'Hired trucks', value: t.subcontract, color: '#eda100' },
                  { key: 'exp', label: 'Trip costs (fuel, tolls…)', value: t.expenses, color: '#e87ba4' },
                  { key: 'm', label: t.margin < 0 ? 'Loss' : 'Kept as margin', value: Math.max(0, t.margin), color: '#2a78d6' },
                ]} />
              </>
            ) : null}
          </Summary>
          <Chips value={only} onChange={setOnly} options={[['all', 'All trips'], ['loss', `Losing money${t.lossTrips ? ` · ${t.lossTrips}` : ''}`], ['unpriced', `No price${t.unpricedTrips ? ` · ${t.unpricedTrips}` : ''}`]]} />
          {d.rows.length ? (
            <Card>
              {d.rows.map((x, i) => (
                <TouchableOpacity key={x.id} activeOpacity={0.7} onPress={() => { tap(); router.push({ pathname: '/trip-details', params: { id: x.id } }); }}
                  style={[st.trip, i < d.rows.length - 1 && rs.lineBorder]}>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text style={st.tripTitle} numberOfLines={1}>{x.refId ?? 'Trip'} · {niceName(x.customer)}</Text>
                    <Text style={st.tripSub} numberOfLines={1}>{ymdNice(x.day)} · {x.lane}{x.vehicle ? ` · ${x.vehicle}` : ''}{x.thirdParty ? ' · hired' : ''}</Text>
                    <View style={st.meter}><View style={{ width: `${Math.max(3, (Math.abs(x.margin) / max) * 100)}%`, height: 4, borderRadius: 2, backgroundColor: x.margin < 0 ? RESULT_BAD : RESULT_GOOD }} /></View>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[st.margin, MONO, x.margin < 0 && { color: RESULT_BAD }]}>{amt(x.margin)}</Text>
                    <Text style={[st.tripSub, MONO]}>{x.revenue ? `${x.marginPct == null ? '—' : `${Math.round(x.marginPct)}%`} of ${Math.round(x.revenue).toLocaleString('en-US')}` : 'No price'}</Text>
                  </View>
                  <ChevronRight size={15} color={C.faint} />
                </TouchableOpacity>
              ))}
            </Card>
          ) : <Text style={rs.empty}>{only === 'loss' ? 'No trip lost money.' : only === 'unpriced' ? 'Every trip has a price.' : 'No finished trips in this period.'}</Text>}
          {d.meta.truncated || d.meta.total > d.rows.length ? <Text style={rs.empty}>Showing {d.rows.length} of {d.meta.total} trips — the full list is on the web.</Text> : null}
        </>
      ) : null}
    </ReportShell>
  );
}

const st = StyleSheet.create({
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  tripTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  tripSub: { fontSize: 12, color: C.sub },
  margin: { fontSize: 15, fontWeight: '800', color: C.ink },
  chartTitle: { fontSize: 13.5, fontWeight: '700', color: C.ink, marginBottom: 10 },
  meter: { height: 4, borderRadius: 2, backgroundColor: '#F1F1F3', overflow: 'hidden', marginTop: 2 },
});
