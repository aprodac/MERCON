/**
 * Every report download goes through this first (owner, 18 Nov: "when downloading reports a
 * preview should be shown first, then download"). It shows the file as it will be — the same
 * columns and rows the server is about to put in the .xlsx (each preview endpoint builds the
 * real file, or its rows, and returns them as text) — with tabs when the file has more than
 * one sheet, then Download, which opens the share sheet.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Modal } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, X } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { tap } from '../trips/create/components/ui';
import type { ReportPreviewData } from './reportsApi';
import { reportError } from './reportFiles';

const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
const NUMERIC = new Set(['money', 'number']);

export function ReportPreview({ visible, title, sub, queryKey, load, onDownload, onClose }: {
  visible: boolean;
  title: string;
  sub?: string;
  /** Identifies this run (report + filters), so a re-open shows the cached preview. */
  queryKey: unknown[];
  load: () => Promise<ReportPreviewData>;
  /** Makes and shares the file. Throws on failure. */
  onDownload: () => Promise<void>;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['report-preview', ...queryKey], queryFn: load, enabled: visible, retry: false, staleTime: 60_000 });
  const sheets = q.data?.sheets ?? [];
  const sheet = sheets[Math.min(tab, Math.max(0, sheets.length - 1))];

  // Column widths from the longest text in each column (header included), within bounds.
  const widths = useMemo(() => (sheet ? sheet.columns.map((c, i) => {
    const longest = Math.max(c.label.length, ...sheet.rows.slice(0, 60).map((r) => (r[i] ?? '').length));
    return Math.min(260, Math.max(64, longest * 8.4 + 24));
  }) : []), [sheet]);

  const download = async () => {
    if (busy) return;
    tap();
    setBusy(true);
    setError(null);
    try {
      await onDownload();
    } catch (e) {
      setError(reportError(e));
    } finally {
      setBusy(false);
    }
  };

  const count = q.data?.rows ?? sheet?.total_rows;
  const facts = [
    count != null ? `${count} row${count === 1 ? '' : 's'}` : null,
    q.data?.amount ? `SAR ${Math.round(q.data.amount).toLocaleString('en-US')}` : null,
    q.data?.closingBalance != null ? `Closing SAR ${Math.round(q.data.closingBalance).toLocaleString('en-US')}` : null,
    q.data?.layout ?? null,
  ].filter(Boolean) as string[];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaView style={s.safe} edges={['top']}>
        <View style={s.header}>
          <View style={s.fileIcon}><FileSpreadsheet size={18} color="#1D6F42" /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title} numberOfLines={1}>{title}</Text>
            <Text style={s.sub} numberOfLines={1}>{q.data?.filename ?? sub ?? 'Preview'}</Text>
          </View>
          <TouchableOpacity onPress={() => { tap(); onClose(); }} hitSlop={10} style={s.close} accessibilityRole="button" accessibilityLabel="Close preview"><X size={20} color={Colors.charcoal} /></TouchableOpacity>
        </View>

        <View style={s.body}>
          {facts.length ? (
            <View style={s.facts}>{facts.map((f) => <View key={f} style={s.fact}><Text style={s.factText} numberOfLines={1}>{f}</Text></View>)}</View>
          ) : null}

          {sheets.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} style={{ flexGrow: 0 }}>
              {sheets.map((sh, i) => (
                <TouchableOpacity key={sh.name} onPress={() => { tap(); setTab(i); }} style={[s.tab, i === tab && s.tabOn]} accessibilityRole="button" accessibilityState={{ selected: i === tab }}>
                  <Text style={[s.tabText, i === tab && s.tabTextOn]}>{sh.name}</Text>
                  <Text style={[s.tabCount, i === tab && { color: 'rgba(255,255,255,0.7)' }]}>{sh.total_rows}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          <View style={s.sheet}>
            {q.isLoading ? (
              <View style={s.center}><ActivityIndicator color={Colors.primary} /><Text style={s.centerText}>Building the preview…</Text></View>
            ) : q.isError ? (
              <View style={s.center}><Text style={s.errTitle}>Couldn’t build the preview</Text><Text style={s.centerText}>{reportError(q.error)}</Text></View>
            ) : !sheet || sheet.rows.length === 0 ? (
              <View style={s.center}><Text style={s.errTitle}>No rows in this period</Text><Text style={s.centerText}>The file will only have the headings.</Text></View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={[s.row, s.headRow]}>
                    <Text style={[s.rowNo, s.headText]}> </Text>
                    {sheet.columns.map((c, i) => <Text key={i} style={[s.cell, s.headText, { width: widths[i] }, NUMERIC.has(c.type) && s.right]} numberOfLines={2}>{c.label}</Text>)}
                  </View>
                  <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 8 }} nestedScrollEnabled>
                    {sheet.rows.map((r, ri) => (
                      <View key={ri} style={[s.row, ri % 2 === 1 && s.zebra]}>
                        <Text style={[s.rowNo, MONO]}>{ri + 1}</Text>
                        {sheet.columns.map((c, i) => <Text key={i} style={[s.cell, { width: widths[i] }, NUMERIC.has(c.type) && [s.right, MONO]]} numberOfLines={2}>{r[i] ?? ''}</Text>)}
                      </View>
                    ))}
                  </ScrollView>
                </View>
              </ScrollView>
            )}
          </View>
          {sheet && sheet.total_rows > sheet.rows.length ? (
            <Text style={s.more}>{`Showing the first ${sheet.rows.length} of ${sheet.total_rows} rows — the file has them all.`}</Text>
          ) : sheet?.columns.length && sheet.columns.length > 4 ? <Text style={s.more}>Swipe the sheet sideways for every column.</Text> : null}
        </View>

        <View style={[s.bar, { paddingBottom: 10 + insets.bottom }]}>
          {error ? <Text style={s.error} numberOfLines={2}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity style={[s.btn, s.ghost]} onPress={() => { tap(); onClose(); }} accessibilityRole="button"><Text style={s.ghostText}>Close</Text></TouchableOpacity>
            <TouchableOpacity style={[s.btn, s.main, (busy || q.isLoading) && { opacity: 0.6 }]} disabled={busy || q.isLoading} onPress={download} accessibilityRole="button" accessibilityLabel="Download Excel">
              {busy ? <ActivityIndicator color="#fff" /> : <Download size={18} color="#fff" strokeWidth={2.5} />}
              <Text style={s.mainText}>{busy ? 'Making the file…' : 'Download Excel'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, backgroundColor: '#fff' },
  fileIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#E6F2EA', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.charcoal },
  sub: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, backgroundColor: Colors.coolGray, padding: 12, gap: 10 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  fact: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#fff' },
  factText: { fontSize: 12.5, fontWeight: '700', color: Colors.charcoal },
  tabs: { gap: 6 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff' },
  tabOn: { backgroundColor: Colors.charcoal },
  tabText: { fontSize: 13, fontWeight: '700', color: Colors.charcoal },
  tabTextOn: { color: '#fff' },
  tabCount: { fontSize: 12, fontWeight: '600', color: Colors.gray500 },
  sheet: { flex: 1, backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.gray200 },
  headRow: { backgroundColor: '#F4F6F9', borderBottomColor: Colors.gray300 },
  zebra: { backgroundColor: '#FAFBFC' },
  rowNo: { width: 34, paddingVertical: 9, textAlign: 'center', fontSize: 11, color: Colors.gray400, backgroundColor: '#F4F6F9', borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: Colors.gray200 },
  cell: { paddingHorizontal: 9, paddingVertical: 9, fontSize: 12.5, color: Colors.charcoal, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: Colors.gray200 },
  headText: { fontSize: 11.5, fontWeight: '700', color: Colors.gray600 },
  right: { textAlign: 'right' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 24 },
  centerText: { fontSize: 13, color: Colors.gray500, textAlign: 'center' },
  errTitle: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  more: { fontSize: 12, color: Colors.gray500, textAlign: 'center' },
  bar: { backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopLeftRadius: 20, borderTopRightRadius: 20, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -2 }, elevation: 8 },
  error: { fontSize: 12.5, color: Colors.danger, fontWeight: '600', textAlign: 'center' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, paddingVertical: 15 },
  ghost: { flex: 0.6, backgroundColor: Colors.gray100 },
  ghostText: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  main: { flex: 1, backgroundColor: '#1D6F42' },
  mainText: { fontSize: 16, fontWeight: '700', color: '#fff' },
});
