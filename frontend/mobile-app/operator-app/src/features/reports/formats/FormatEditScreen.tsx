/**
 * Route: /report-format-edit — teach the app a customer's Excel (new), or change a saved one (?id=).
 *
 * New, in four steps (a dot for each on top, Back goes one step back):
 *   1 What   — whose sheet (customer, with logos) and what it holds: Trip sheet · Statement ·
 *              Rate card, each with the columns such a sheet usually has
 *   2 Upload — their latest file from Files / iCloud / Drive / WhatsApp; the server finds the
 *              headings and matches each column ("14 columns · 11 matched by their heading")
 *   3 Columns — MappingEditor: their sheet as it looks, a chip per column, fix any column
 *   4 Finish — name (from the file name), which trips (all or one line type), the {{tokens}}
 *              their headings can hold (tap to copy), a summary, Save
 * Saved → the format's page opens, ready to try on real data.
 *
 * Edit (?id=): one page — their file (replace it; matching columns keep your choices), the
 * columns, name and filter. Leaving with changes asks first.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Braces, Check, CheckCircle2, FileSpreadsheet, FileUp, Lightbulb, ListChecks, RefreshCw, Users } from 'lucide-react-native';
import { LINE_TYPES, TRIP_SHEET_TOKENS, lineTypeLabel, type ReportSource, type TemplateLayout } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { operatorService } from '../../../lib/operator';
import { CompanyAvatar, niceName, tap, type PickerOption } from '../../trips/create/components/ui';
import { C, ConfirmSheet, FormHeader, Label, PickField, Pills, SaveBar, Section, TONES, f } from '../../costs/formUi';
import { MappingEditor } from './MappingEditor';
import { KINDS, colLetter, kindOf, layoutHealth, type ColumnSource } from './fieldCatalog';
import { formatError, formatsApi, pickExcel, type Inspection, type PickedFile, type SheetGrid } from './formatsApi';

const STEPS = ['What', 'Upload', 'Columns', 'Finish'];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '');

function layoutFrom(insp: Inspection): TemplateLayout | null {
  const s = insp.bestSheet;
  if (!s) return null;
  return {
    sheetName: s.sheetName, headerRowIdx: s.headerRowIdx, dataStartRow: s.dataStartRow, dataEndRow: s.dataEndRow, bandSize: s.bandSize,
    columns: s.columns.map((c) => ({ colIndex: c.colIndex, headerText: c.headerText, source: firstGuess(c) })),
  };
}

/** A formula in their file (VAT, a total) is kept; otherwise the field their heading matched. */
function firstGuess(c: { suggestedField: string | null; isFormula?: boolean; sameText?: string }): ColumnSource {
  if (c.isFormula) return { kind: 'formula' };
  if (c.suggestedField) return { kind: 'field', key: c.suggestedField as any };
  return c.sameText ? { kind: 'const', value: c.sameText } : { kind: 'blank' };
}

export default function FormatEditScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ id?: string; customer?: string; kind?: string }>();
  const editId = p.id || null;

  const [step, setStep] = useState(0);
  const [customerId, setCustomerId] = useState(p.customer ?? '');
  const [source, setSource] = useState<ReportSource>((KINDS.find((k) => k.value === p.kind)?.value ?? 'trips'));
  const [file, setFile] = useState<PickedFile | null>(null);
  const [grid, setGrid] = useState<SheetGrid | null>(null);
  const [samples, setSamples] = useState<Record<number, string>>({});
  const [suggestions, setSuggestions] = useState<Record<number, ColumnSource> | null>(null);
  const [layout, setLayout] = useState<TemplateLayout | null>(null);
  const [name, setName] = useState('');
  const [lineType, setLineType] = useState('');
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leave, setLeave] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [allTokens, setAllTokens] = useState(false);

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const saved = useQuery({ queryKey: ['report-format', editId], queryFn: () => formatsApi.get(editId!), enabled: !!editId });
  const sample = useQuery({ queryKey: ['report-format', editId, 'sample'], queryFn: () => formatsApi.sample(editId!), enabled: !!editId, retry: false });

  // A saved format fills the form once; its file's picture arrives separately.
  const [loaded, setLoaded] = useState(false);
  if (editId && !loaded && saved.data) {
    const t = saved.data;
    setLoaded(true);
    setSource(t.source);
    setCustomerId(t.customerId ?? '');
    setName(t.name);
    setLineType(t.rate_category ?? '');
    setLayout(JSON.parse(JSON.stringify(t.layout)));
  }
  const [sampleSeen, setSampleSeen] = useState<unknown>(null);
  if (sample.data && sample.data !== sampleSeen && !file) {
    setSampleSeen(sample.data);
    if (sample.data.grid) setGrid(sample.data.grid);
    setSamples(Object.fromEntries(Object.entries(sample.data.samples ?? {}).map(([k, v]) => [Number(k), v])));
  }

  const customer = (customers.data ?? []).find((c) => c.id === customerId);
  const customerOpts: PickerOption[] = useMemo(() => (customers.data ?? []).map((c) => ({ value: c.id, label: niceName(c.name), leading: <CompanyAvatar name={c.name} url={c.logo_url ?? null} size={30} /> })), [customers.data]);
  const kind = kindOf(source);
  const health = layout ? layoutHealth(layout) : null;
  const touch = () => setDirty(true);

  /** Reads a picked file; on a replace, columns with the same heading keep the earlier choice. */
  const read = async () => {
    setError(null);
    let picked: PickedFile | null;
    try { picked = await pickExcel(); } catch { setError('Could not open Files on this phone'); return; }
    if (!picked) return;
    if (!/\.xls[xm]$/i.test(picked.name)) { setError('That is not an Excel file. Pick their sheet saved as .xlsx.'); return; }
    if (picked.size && picked.size > 10 * 1024 * 1024) { setError('That file is over 10 MB. Save a copy with just the sheet you send them.'); return; }
    setReading(true);
    try {
      const insp = await formatsApi.inspect(picked, source);
      const fresh = layoutFrom(insp);
      if (!fresh || !insp.bestSheet) { setError('No headings found in this file. Check it has a row of column titles above the data.'); return; }
      let kept = 0;
      if (layout) {
        const before = new Map(layout.columns.map((c) => [norm(c.headerText), c.source]));
        fresh.columns = fresh.columns.map((c) => {
          const was = before.get(norm(c.headerText));
          if (was && was.kind !== 'blank') { kept++; return { ...c, source: was }; }
          return c;
        });
      }
      const matched = insp.bestSheet.columns.filter((c) => c.suggestedField || c.isFormula || c.sameText).length;
      setFile(picked);
      setLayout(fresh);
      setGrid(insp.bestSheet.grid ?? null);
      setSamples(Object.fromEntries(insp.bestSheet.columns.map((c) => [c.colIndex, c.sampleValue])));
      setSuggestions(Object.fromEntries(insp.bestSheet.columns.map((c) => [c.colIndex, firstGuess(c)])));
      if (!name.trim()) { const n = picked.name.replace(/\.xls[xm]$/i, '').replace(/[_-]+/g, ' ').trim(); setName(n.charAt(0).toUpperCase() + n.slice(1)); }
      setReadNote(editId
        ? `New file read — ${fresh.columns.length} columns, kept ${kept} of your choices`
        : `Sheet “${insp.bestSheet.sheetName}” · headings in row ${insp.bestSheet.headerRowIdx} · ${fresh.columns.length} columns · ${matched} matched by their heading`);
      touch();
      if (!editId) setStep(2);
    } catch (e) {
      setError(formatError(e, 'Could not read the file. Try again.'));
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    if (!layout || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const lt = source === 'statement' || !lineType ? null : lineType;
      const res = editId
        ? await formatsApi.update(editId, { name: name.trim(), lineType: lt, layout, file })
        : await formatsApi.create({ file: file!, name: name.trim(), customerId, source, lineType: lt, layout });
      await Promise.all([qc.invalidateQueries({ queryKey: ['report-formats'] }), qc.invalidateQueries({ queryKey: ['report-format'] }), qc.invalidateQueries({ queryKey: ['reports', 'formats'] })]);
      setDirty(false);
      router.replace({ pathname: '/report-format', params: { id: res.id, fresh: editId ? 'saved' : 'new' } });
    } catch (e) {
      setError(formatError(e, 'Could not save the format. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const back = () => {
    if (!editId && step > 0) { setStep(step - 1); return; }
    if (dirty) { setLeave(true); return; }
    router.back();
  };

  const copy = async (token: string) => {
    tap();
    try { await Clipboard.setStringAsync(`{{${token}}}`); setCopied(token); setTimeout(() => setCopied((c) => (c === token ? null : c)), 1600); } catch { /* clipboard unavailable */ }
  };

  /* ── Pieces ── */
  const fileCard = (
    <View style={s.fileCard}>
      <View style={s.xls}><FileSpreadsheet size={20} color="#1D6F42" /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.fileName} numberOfLines={1}>{file?.name ?? saved.data?.original_filename ?? 'Their Excel'}</Text>
        <Text style={s.fileSub} numberOfLines={2}>{readNote ?? (layout ? `Sheet “${layout.sheetName}” · ${layout.columns.length} columns` : '')}</Text>
      </View>
      <TouchableOpacity style={s.replace} disabled={reading} onPress={() => { tap(); read(); }} accessibilityRole="button">
        {reading ? <ActivityIndicator size="small" color={Colors.primary} /> : <RefreshCw size={14} color={Colors.primary} />}
        <Text style={s.replaceText}>{reading ? 'Reading…' : 'Replace'}</Text>
      </TouchableOpacity>
    </View>
  );

  const finish = (
    <>
      <Section icon={ListChecks} tone="violet" title="Name it">
        <View>
          <Label>Name</Label>
          <View style={f.field}>
            <TextInput style={f.input} value={name} onChangeText={(v) => { setName(v); touch(); }} placeholder={source === 'trips' ? 'e.g. Daily trip sheet' : source === 'statement' ? 'e.g. Monthly SOA' : 'e.g. Rate card 2026'} placeholderTextColor={C.faint} />
          </View>
          <Text style={f.hint}>Shown when you pick a layout in Trip sheets and on their customer page.</Text>
        </View>
        {source !== 'statement' ? (
          <View>
            <Label>{source === 'trips' ? 'Which trips' : 'Which rates'}</Label>
            <Pills value={lineType} onChange={(v) => { setLineType(v); touch(); }} options={[{ value: '', label: 'All' }, ...LINE_TYPES.map((lt) => ({ value: lt as string, label: `${lineTypeLabel(lt)} only` }))]} />
          </View>
        ) : null}
      </Section>

      <Section icon={Braces} tone="blue" title="Fill their headings too">
        <Text style={s.tokensNote}>Type one of these into any cell above or below the data in their Excel (e.g. “Period: {'{{period}}'}”) and it is filled on every download. Tap to copy.</Text>
        <View style={s.tokens}>
          {TRIP_SHEET_TOKENS.filter((t) => t.sources.includes(source)).slice(0, allTokens ? undefined : 4).map((t) => (
            <TouchableOpacity key={t.token} style={[s.token, copied === t.token && s.tokenOn]} onPress={() => copy(t.token)} accessibilityRole="button" accessibilityLabel={`Copy ${t.token}: ${t.label}`}>
              {copied === t.token ? <Check size={12} color="#27500A" /> : null}
              <Text style={[s.tokenCode, copied === t.token && { color: '#27500A' }]}>{`{{${t.token}}}`}</Text>
              <Text style={s.tokenLabel} numberOfLines={1}>{copied === t.token ? 'Copied' : t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {TRIP_SHEET_TOKENS.filter((t) => t.sources.includes(source)).length > 4 ? (
          <TouchableOpacity onPress={() => { tap(); setAllTokens((v) => !v); }} hitSlop={6} accessibilityRole="button">
            <Text style={f.link}>{allTokens ? 'Show fewer' : `Show all ${TRIP_SHEET_TOKENS.filter((t) => t.sources.includes(source)).length}`}</Text>
          </TouchableOpacity>
        ) : null}
      </Section>
    </>
  );

  /* ── Edit: one page ── */
  if (editId) {
    if (!layout) {
      return (
        <SafeAreaView style={s.safe} edges={['top']}>
          <FormHeader title="Edit format" onBack={() => router.back()} />
          <View style={{ padding: 12, gap: 10 }}><SkeletonBlock height={90} radius={16} /><SkeletonBlock height={320} radius={16} /></View>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title={name || 'Edit format'} sub={`${kind.title} · ${saved.data?.customer ? niceName(saved.data.customer.name) : 'Every company'}`} onBack={back} />
        <ScrollView style={s.page} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Section icon={FileUp} tone="green" title="Their file">{fileCard}</Section>
          <Section icon={kind.icon} tone={kind.tone} title="Columns">
            <MappingEditor layout={layout} onChange={(l) => { setLayout(l); touch(); }} source={source} grid={grid} samples={samples} suggestions={suggestions} />
          </Section>
          {finish}
          {error ? <Text style={s.error}>{error}</Text> : null}
        </ScrollView>
        <SaveBar primary={dirty ? 'Save changes' : 'No changes'} onPrimary={save} busy={saving} disabled={!dirty || !name.trim()}
          figures={health ? [{ label: 'Filled', value: `${health.filled} of ${health.total}` }, { label: 'Version', value: `v${(saved.data?.version ?? 1) + (dirty ? 1 : 0)}` }] : undefined}
          pill={health?.internal ? { text: 'Has internal pay', tone: 'bad' } : health?.empty ? { text: `${health.empty} empty`, tone: 'warn' } : { text: 'All filled', tone: 'good' }} />
        <ConfirmSheet visible={leave} title="Leave without saving?" text="Your changes to this format will be lost." yes="Leave" no="Keep editing" onYes={() => { setLeave(false); router.back(); }} onNo={() => setLeave(false)} />
      </SafeAreaView>
    );
  }

  /* ── New: four steps ── */
  const canNext = step === 0 ? !!customerId : step === 1 ? !!layout : step === 2 ? !!layout && (health?.filled ?? 0) > 0 : step === 3 ? !!name.trim() && !!file && !!layout : false;
  const primary = step === 0 ? 'Next: upload their Excel' : step === 1 ? 'Next: check the columns' : step === 2 ? 'Next: name it' : 'Save format';
  const onPrimary = () => (step === 3 ? save() : setStep(step + 1));

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="Teach a new format" sub={customer ? `${niceName(customer.name)} · ${kind.title}` : 'Their Excel, filled with your data'} onBack={back} />
      <View style={s.steps}>
        {STEPS.map((label, i) => (
          <View key={label} style={s.stepItem}>
            <View style={[s.dot, i < step && s.dotDone, i === step && s.dotOn]}>{i < step ? <Check size={11} color="#fff" strokeWidth={3} /> : <Text style={[s.dotText, i === step && { color: '#fff' }]}>{i + 1}</Text>}</View>
            <Text style={[s.stepText, i === step && { color: C.ink, fontWeight: '800' }]}>{label}</Text>
            {i < STEPS.length - 1 ? <View style={[s.stepLine, i < step && { backgroundColor: Colors.success }]} /> : null}
          </View>
        ))}
      </View>

      <ScrollView style={s.page} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {step === 0 ? (
          <>
            <Section icon={Users} tone="coral" title="Whose sheet is it?">
              <PickField label="" title="Customer" value={customerId} onChange={(v) => { setCustomerId(v); touch(); }} options={customerOpts} placeholder="Pick the customer" />
            </Section>
            <Section icon={FileSpreadsheet} tone="green" title="What does it hold?">
              {KINDS.map((k) => {
                const on = k.value === source;
                const t = TONES[k.tone];
                return (
                  <TouchableOpacity key={k.value} style={[s.kind, on && s.kindOn]} activeOpacity={0.8} onPress={() => { tap(); setSource(k.value); setLayout(null); setFile(null); touch(); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <View style={[s.kindIcon, { backgroundColor: on ? Colors.primary : t.bg }]}><k.icon size={19} color={on ? '#fff' : t.fg} /></View>
                    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                      <Text style={s.kindTitle}>{k.title}</Text>
                      <Text style={s.kindWhat}>{k.what}</Text>
                      <View style={s.kindCols}>{k.example.map((c) => <Text key={c} style={s.kindCol}>{c}</Text>)}</View>
                    </View>
                    <View style={[s.radio, on && s.radioOn]}>{on ? <Check size={12} color="#fff" strokeWidth={3} /> : null}</View>
                  </TouchableOpacity>
                );
              })}
            </Section>
          </>
        ) : step === 1 ? (
          <>
            <TouchableOpacity style={s.drop} activeOpacity={0.8} disabled={reading} onPress={() => { tap(); read(); }} accessibilityRole="button" accessibilityLabel="Upload their Excel">
              {reading ? <ActivityIndicator size="large" color={Colors.primary} /> : <View style={s.dropIcon}><FileUp size={26} color={Colors.primary} /></View>}
              <Text style={s.dropTitle}>{reading ? 'Reading their sheet…' : `Upload ${customer ? `${niceName(customer.name)}’s` : 'their'} ${kind.title.toLowerCase()}`}</Text>
              <Text style={s.dropSub}>{reading ? 'Finding the headings and matching each column' : 'From Files, iCloud, Google Drive or a WhatsApp download · .xlsx'}</Text>
            </TouchableOpacity>
            {error ? <Text style={s.error}>{error}</Text> : null}
            {layout && file ? fileCard : null}
            <Section icon={Lightbulb} tone="amber" title="Best results">
              <Tip text="Use the last sheet they accepted, with their headings and one or two example rows." />
              <Tip text="Logos, titles, totals and signatures stay exactly as they are — only the example rows are replaced." />
              <Tip text="Formulas (VAT, totals) keep working: they move down with the rows." />
            </Section>
          </>
        ) : step === 2 && layout ? (
          <>
            {fileCard}
            <MappingEditor layout={layout} onChange={(l) => { setLayout(l); touch(); }} source={source} grid={grid} samples={samples} suggestions={suggestions} />
          </>
        ) : step === 3 ? (
          <>
            <Section icon={CheckCircle2} tone="green" title="Ready to save">
              <Fact label="Customer" value={customer ? niceName(customer.name) : '—'} />
              <Fact label="Holds" value={kind.title} />
              <Fact label="File" value={file?.name ?? '—'} />
              <Fact label="Columns" value={health ? `${health.filled} filled · ${health.empty} left empty` : '—'} />
              {layout ? <Fact label="Their headings" value={layout.columns.filter((c) => c.source.kind !== 'blank').slice(0, 6).map((c) => `${colLetter(c.colIndex)} ${c.headerText}`).join(' · ')} /> : null}
            </Section>
            {finish}
            {error ? <Text style={s.error}>{error}</Text> : null}
          </>
        ) : null}
      </ScrollView>

      {step !== 1 || layout ? (
        <SaveBar primary={primary} onPrimary={onPrimary} busy={saving} disabled={!canNext}
          note={step === 2 && health && !health.filled ? 'Fill at least one column to go on.' : null}
          figures={step >= 2 && health ? [{ label: 'Filled', value: `${health.filled} of ${health.total}` }, { label: 'Empty', value: String(health.empty) }] : undefined}
          pill={step >= 2 && health ? (health.internal ? { text: 'Has internal pay', tone: 'bad' } : health.empty ? { text: 'Some empty', tone: 'warn' } : { text: 'All filled', tone: 'good' }) : null} />
      ) : null}
      <ConfirmSheet visible={leave} title="Leave without saving?" text="The format is not saved yet." yes="Leave" no="Keep going" onYes={() => { setLeave(false); router.back(); }} onNo={() => setLeave(false)} />
    </SafeAreaView>
  );
}

function Tip({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={s.tipDot} />
      <Text style={s.tip}>{text}</Text>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.fact}>
      <Text style={s.factLabel}>{label}</Text>
      <Text style={s.factValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10, paddingBottom: 220 },
  steps: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#fff' },
  stepItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 22, height: 22, borderRadius: 11, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: Colors.primary },
  dotDone: { backgroundColor: Colors.success },
  dotText: { fontSize: 11, fontWeight: '800', color: Colors.gray500 },
  stepText: { fontSize: 12, fontWeight: '600', color: Colors.gray500 },
  stepLine: { flex: 1, height: 2, borderRadius: 1, backgroundColor: Colors.gray200, marginHorizontal: 2 },
  kind: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, backgroundColor: C.field, borderWidth: 1.5, borderColor: 'transparent' },
  kindOn: { backgroundColor: Colors.primaryLight, borderColor: Colors.primary },
  kindIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  kindTitle: { fontSize: 15.5, fontWeight: '800', color: C.ink },
  kindWhat: { fontSize: 12.5, color: C.sub, lineHeight: 17 },
  kindCols: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  kindCol: { fontSize: 10.5, fontWeight: '700', color: Colors.gray600, backgroundColor: '#fff', borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: Colors.gray300, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  radioOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  drop: { alignItems: 'center', gap: 8, paddingVertical: 34, paddingHorizontal: 20, borderRadius: 18, borderWidth: 2, borderStyle: 'dashed', borderColor: '#F5B5A8', backgroundColor: '#FFF8F6' },
  dropIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  dropTitle: { fontSize: 16.5, fontWeight: '800', color: C.ink, textAlign: 'center' },
  dropSub: { fontSize: 12.5, color: C.sub, textAlign: 'center' },
  tipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#854F0B', marginTop: 7 },
  tip: { flex: 1, fontSize: 13.5, color: C.text, lineHeight: 19 },
  fileCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#fff' },
  xls: { width: 40, height: 40, borderRadius: 11, backgroundColor: '#E5F2EA', alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  fileSub: { fontSize: 12, color: C.sub, marginTop: 2 },
  replace: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9, backgroundColor: Colors.primaryLight },
  replaceText: { fontSize: 12.5, fontWeight: '800', color: Colors.primary },
  tokensNote: { fontSize: 12.5, color: C.sub, lineHeight: 17 },
  tokens: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  token: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 9, backgroundColor: C.field },
  tokenOn: { backgroundColor: '#EAF3DE' },
  tokenCode: { fontSize: 12, fontWeight: '800', color: Colors.primaryDark, fontFamily: undefined },
  tokenLabel: { fontSize: 11.5, color: C.sub, flexShrink: 1 },
  fact: { flexDirection: 'row', gap: 10 },
  factLabel: { width: 104, fontSize: 13, color: C.sub },
  factValue: { flex: 1, fontSize: 13.5, fontWeight: '700', color: C.ink },
  error: { fontSize: 13, fontWeight: '700', color: C.bad, textAlign: 'center' },
});
