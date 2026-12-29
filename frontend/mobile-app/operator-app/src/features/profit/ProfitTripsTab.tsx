/** Profit → Trips: every finished trip's profit; the losing and unpriced ones one tap away. */
import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Chips, s as rs, ymdNice } from '../finance/reports/finReportUi';
import type { TripProfit } from '../finance/reports/finReportsApi';
import { niceName } from '../trips/create/components/ui';
import { EarnLose, TripRow } from './profitUi';

export type Only = 'all' | 'loss' | 'unpriced';

export function ProfitTripsTab({ d, only, onOnly }: { d: TripProfit; only: Only; onOnly: (o: Only) => void }) {
  const router = useRouter();
  const t = d.summary;
  return (
    <>
      <View style={rs.hero}>
        <EarnLose earning={t.trips - t.lossTrips - t.unpricedTrips} losing={t.lossTrips} />
        <Text style={[rs.note, { marginTop: 8 }]}>Billed, less driver pay, hired truck and trip costs. Tap a trip to open it.</Text>
      </View>
      <Chips value={only} onChange={onOnly} options={[['all', `All · ${t.trips}`], ['loss', `Losing money · ${t.lossTrips}`], ['unpriced', `No price · ${t.unpricedTrips}`]]} />
      <Card>
        {d.rows.length ? d.rows.map((x, i) => (
          <TripRow key={x.id} last={i === d.rows.length - 1} onPress={() => router.push({ pathname: '/trip-details', params: { id: x.id } })}
            t={{ id: x.id, ref: x.refId, revenue: x.revenue, profit: x.margin, margin_pct: x.marginPct, line: `${niceName(x.customer)} · ${ymdNice(x.day)}\n${x.lane}` }} />
        )) : <Text style={rs.empty}>{only === 'loss' ? 'No trip lost money.' : only === 'unpriced' ? 'Every trip has a price.' : 'No finished trips in this period.'}</Text>}
      </Card>
      {d.meta.total > d.rows.length ? <Text style={rs.empty}>{`Showing ${d.rows.length} of ${d.meta.total} trips. The Excel file has them all.`}</Text> : null}
    </>
  );
}
