/**
 * /fin-vat  VAT return — the ZATCA return boxes for a quarter: VAT on sales minus VAT on
 *           purchases = what to pay (or get back). Same as the web's VAT return.
 */
import React, { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { todayIn, addDays } from '../../reports/reportModel';
import { Card, Chips, Heading, Line, ReportShell, Summary, amt, s as rs, sarWhole, ymdNice } from './finReportUi';
import { finReportsApi, type VatBox } from './finReportsApi';
import { Waterfall } from './finCharts';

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
