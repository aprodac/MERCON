/**
 * Route: /zatca — connect this company's VAT registration to ZATCA Fatoora (Phase 2) from the
 * phone, the same four steps as the web's Settings → ZATCA page: 1 business details (as on the
 * VAT registration), 2 connect with the OTP from fatoora.zatca.gov.sa (the server makes the key
 * and certificate request and gets the compliance certificate), 3 ZATCA's compliance checks,
 * 4 the production certificate. A status card on top says where it stands; the connection can be
 * reset (type RESET). Admin only — the API refuses everyone else, and the menu hides it.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, RefreshControl, KeyboardAvoidingView, Platform, Linking, Modal, Pressable } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Building2, Check, CheckCircle2, ClipboardCheck, KeyRound, Lock, MapPin, PlugZap, RotateCcw, Rocket, ShieldCheck, type LucideIcon,
} from 'lucide-react-native';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { tap } from '../trips/create/components/ui';
import { C, FormHeader, Label, NO_OUTLINE, Section, f } from '../costs/formUi';
import { BigButton, Card, Heading, InfoRow, MONO, Tag, ymdText, riyadhYmd } from '../finance/financeUi';
import { zatcaApi, ZatcaProblem, type ZatcaEnvironment, type ZatcaInvoiceTypes, type ZatcaProfileForm, type ZatcaStatus } from './zatcaApi';
import { brandText } from '@mercon/mobile-shared/lib/brand';

type StepId = 'details' | 'connect' | 'checks' | 'live';
const STEPS: { id: StepId; title: string; hint: string; icon: LucideIcon }[] = [
  { id: 'details', title: 'Business details', hint: 'As on the VAT registration', icon: Building2 },
  { id: 'connect', title: 'Connect', hint: 'OTP from Fatoora', icon: PlugZap },
  { id: 'checks', title: 'Compliance checks', hint: 'ZATCA tests samples', icon: ClipboardCheck },
  { id: 'live', title: 'Go live', hint: 'Production certificate', icon: Rocket },
];
const STEP_FOR_STATUS: Record<ZatcaStatus['status'], StepId> = {
  NotStarted: 'details', ProfileSaved: 'connect', ComplianceIssued: 'checks', ComplianceChecked: 'live', Active: 'live',
};
const ENVIRONMENTS: { value: ZatcaEnvironment; title: string; desc: string }[] = [
  { value: 'Sandbox', title: 'Sandbox', desc: 'ZATCA’s developer test system. Nothing is reported.' },
  { value: 'Simulation', title: 'Simulation', desc: 'Rehearsal with the real VAT registration. Your invoices are not sent.' },
  { value: 'Production', title: 'Production', desc: 'Live. Every invoice is cleared or reported to ZATCA.' },
];
const INVOICE_TYPES: { value: ZatcaInvoiceTypes; title: string; desc: string }[] = [
  { value: '1000', title: 'Business customers', desc: 'Standard tax invoices (B2B), cleared by ZATCA before sending' },
  { value: '0100', title: 'Consumers', desc: 'Simplified invoices (B2C), reported within 24 hours' },
  { value: '1100', title: 'Both', desc: 'Standard and simplified invoices' },
];

function statusTag(s: ZatcaStatus): { text: string; tone: 'good' | 'warn' | 'muted' | 'info' } {
  switch (s.status) {
    case 'ComplianceIssued': return { text: 'Connecting', tone: 'warn' };
    case 'ComplianceChecked': return { text: 'Checks passed', tone: 'info' };
    case 'Active': return { text: s.environment === 'Production' ? 'Live' : `Certified · ${s.environment}`, tone: 'good' };
    default: return { text: 'Not connected', tone: 'muted' };
  }
}

export default function ZatcaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { role } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['zatca'], queryFn: () => zatcaApi.status(), retry: false });
  const [viewing, setViewing] = useState<StepId | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const onStatus = (s: ZatcaStatus, msg: string) => { qc.setQueryData(['zatca'], s); setViewing(null); setToast({ text: msg }); };
  const onError = (e: unknown) => { setToast({ text: (e as Error).message, error: true }); qc.invalidateQueries({ queryKey: ['zatca'] }); };

  const s = q.data;
  const err = q.error as ZatcaProblem | null;

  let body: React.ReactNode;
  if (role !== 'Admin') {
    body = <Blocked icon={Lock} title="Admins only" text="Connecting to ZATCA changes how every invoice is issued, so only an Admin can open it. Ask your Admin." />;
  } else if (q.isLoading) {
    body = <ActivityIndicator color={C.brand} style={{ marginTop: 40 }} />;
  } else if (err) {
    body = err.code === 'MODULE_DISABLED'
      ? <Blocked icon={Lock} title="ZATCA isn’t switched on" text={brandText("The ZATCA module is off for this company. Ask the Mercon team to turn it on (Settings → Modules on the web).")} />
      : <Blocked icon={AlertTriangle} title="Couldn’t load the ZATCA connection" text={err.message} />;
  } else if (s) {
    const current = STEP_FOR_STATUS[s.status];
    const step = viewing ?? current;
    const idx = (id: StepId) => STEPS.findIndex((x) => x.id === id);
    const tag = statusTag(s);
    body = (
      <>
        <Card style={{ gap: 12 }}>
          <View style={st.headRow}>
            <View style={st.logo}><ShieldCheck size={22} color={C.brand} /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.title}>ZATCA e-invoicing</Text>
              <Text style={f.hint}>{`${s.environment} · ${s.profile.vatNumber ?? 'VAT number not set'}`}</Text>
            </View>
            <Tag text={tag.text} tone={tag.tone} />
          </View>
          <View style={st.steps}>
            {STEPS.map((x, i) => {
              const done = s.status === 'Active' || i < idx(current);
              const on = x.id === step;
              return (
                <TouchableOpacity key={x.id} style={[st.step, on && st.stepOn]} onPress={() => { tap(); setViewing(x.id === current ? null : x.id); }} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <View style={[st.stepDot, done && st.stepDone, x.id === current && s.status !== 'Active' && st.stepCurrent]}>
                    {done ? <Check size={12} color="#fff" strokeWidth={3} /> : <Text style={[st.stepNum, x.id === current && { color: '#fff' }]}>{i + 1}</Text>}
                  </View>
                  <Text style={[st.stepText, on && { color: C.ink }]} numberOfLines={2}>{x.title}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>

        {!s.encryptionKeyConfigured ? (
          <Notice tone="warn" title="This server can’t store ZATCA certificates yet" text={brandText("It has no DATA_ENCRYPTION_KEY. The Mercon team adds it on the server; connecting stays off until then.")} />
        ) : null}
        {s.certificateUnreadable ? (
          <Notice tone="bad" title="The stored certificate can’t be used on this server" text="Its encryption key changed. Reset the connection and connect again." />
        ) : null}

        {step === 'details' ? <DetailsStep status={s} onSaved={(n) => onStatus(n, 'Business details saved')} onError={setToast} /> : null}
        {step === 'connect' ? <ConnectStep status={s} onConnected={(n) => onStatus(n, 'Connected — ZATCA issued the compliance certificate')} onError={onError} /> : null}
        {step === 'checks' ? <ChecksStep status={s} onDone={(n) => onStatus(n, n.status === 'ComplianceChecked' ? (n.environment === 'Production' ? 'All checks passed — request the production certificate' : 'All checks passed') : 'Some checks failed — see the reasons')} onError={onError} /> : null}
        {step === 'live' ? <LiveStep status={s} onActivated={(n) => onStatus(n, n.environment === 'Production' ? 'Production certificate received' : 'Test certificate received')} onError={onError} /> : null}

        {s.status !== 'NotStarted' && s.status !== 'ProfileSaved' ? (
          <TouchableOpacity style={st.reset} onPress={() => { tap(); setResetOpen(true); }} accessibilityRole="button">
            <RotateCcw size={15} color="#B42318" /><Text style={st.resetText}>Reset connection</Text>
          </TouchableOpacity>
        ) : null}
      </>
    );
  }

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <FormHeader title="ZATCA" sub="Fatoora e-invoicing (Phase 2)" onBack={() => router.back()} />
      <KeyboardAvoidingView style={st.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[st.body, { paddingBottom: 60 + insets.bottom }]} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
          {body}
        </ScrollView>
      </KeyboardAvoidingView>
      {s ? <ResetSheet visible={resetOpen} live={s.environment === 'Production' && s.status === 'Active'} onClose={() => setResetOpen(false)} onDone={(n) => { setResetOpen(false); onStatus(n, 'Connection reset'); }} onError={onError} /> : null}
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

/* ───────── Step 1: business details ───────── */

const EMPTY: ZatcaProfileForm = {
  environment: 'Simulation', sellerNameAr: '', sellerNameEn: '', vatNumber: '', crNumber: '', branchName: '', businessCategory: 'Transportation',
  invoiceTypes: '1000', buildingNumber: '', streetName: '', district: '', city: '', postalCode: '', additionalNumber: '', shortAddress: '',
};

function DetailsStep({ status, onSaved, onError }: { status: ZatcaStatus; onSaved: (s: ZatcaStatus) => void; onError: (t: { text: string; error: boolean }) => void }) {
  const p = status.profile;
  const [form, setForm] = useState<ZatcaProfileForm>(() => ({
    ...EMPTY,
    environment: status.environment,
    invoiceTypes: p.invoiceTypes ?? '1000',
    sellerNameAr: p.sellerNameAr ?? '', sellerNameEn: p.sellerNameEn ?? '', vatNumber: p.vatNumber ?? '', crNumber: p.crNumber ?? '',
    branchName: p.branchName ?? '', businessCategory: p.businessCategory ?? EMPTY.businessCategory,
    buildingNumber: p.buildingNumber ?? '', streetName: p.streetName ?? '', district: p.district ?? '', city: p.city ?? '',
    postalCode: p.postalCode ?? '', additionalNumber: p.additionalNumber ?? '', shortAddress: p.shortAddress ?? '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const locked = status.profileLocked;
  const set = (k: keyof ZatcaProfileForm) => (v: string) => { setForm((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); };

  const save = async () => {
    setBusy(true);
    try { onSaved(await zatcaApi.saveProfile(form)); } catch (e) {
      const pr = e as ZatcaProblem;
      setErrors(pr.fields ?? {});
      onError({ text: Object.keys(pr.fields ?? {}).length ? 'Check the highlighted fields' : pr.message, error: true });
    } finally { setBusy(false); }
  };
  const field = (k: keyof ZatcaProfileForm, label: string, o: { placeholder?: string; numeric?: number; rtl?: boolean; caps?: boolean } = {}) => (
    <Field label={label} value={form[k]} onChange={set(k)} error={errors[k]} disabled={locked} placeholder={o.placeholder} maxLength={o.numeric} numeric={!!o.numeric} rtl={o.rtl} caps={o.caps} />
  );

  return (
    <>
      {locked ? <Notice tone="info" title="Details are locked" text="They are inside the certificate ZATCA issued. Reset the connection to change them." /> : null}
      <Section icon={ShieldCheck} tone="violet" title="ZATCA environment">
        <Choice options={ENVIRONMENTS} value={form.environment} onChange={(v) => set('environment')(v)} disabled={locked} />
        <Text style={f.hint}>Start in Simulation. Switch to Production only when invoices are ready to go live.</Text>
      </Section>
      <Section icon={Building2} tone="blue" title="Seller (as on the VAT registration)">
        {field('sellerNameAr', 'Seller name (Arabic)', { placeholder: 'شركة ميركون للخدمات اللوجستية', rtl: true })}
        {field('sellerNameEn', 'Seller name (English, optional)', { placeholder: brandText('Mercon Logistics Services Company') })}
        {field('vatNumber', 'VAT number', { placeholder: '3XXXXXXXXXXXXX3', numeric: 15 })}
        {field('crNumber', 'CR number', { placeholder: '10 digits', numeric: 10 })}
        {field('branchName', 'Branch name', { placeholder: 'Head office' })}
        {field('businessCategory', 'Business category', { placeholder: 'Transportation' })}
      </Section>
      <Section icon={ClipboardCheck} tone="amber" title="Invoices you issue">
        <Choice options={INVOICE_TYPES} value={form.invoiceTypes} onChange={(v) => set('invoiceTypes')(v)} disabled={locked} />
      </Section>
      <Section icon={MapPin} tone="green" title="National address">
        <View style={st.row2}>{field('buildingNumber', 'Building no.', { placeholder: '4326', numeric: 4 })}{field('postalCode', 'Postal code', { placeholder: '14266', numeric: 5 })}</View>
        {field('streetName', 'Street', { placeholder: 'Ibn Al Ameed' })}
        <View style={st.row2}>{field('district', 'District', { placeholder: 'Al Sulay' })}{field('city', 'City', { placeholder: 'Riyadh' })}</View>
        <View style={st.row2}>{field('additionalNumber', 'Additional no.', { placeholder: 'Optional', numeric: 4 })}{field('shortAddress', 'Short address', { placeholder: 'RRRD2929', caps: true })}</View>
      </Section>
      {!locked ? <View style={{ flexDirection: 'row' }}><BigButton label={status.status === 'NotStarted' ? 'Save and continue' : 'Save details'} icon={CheckCircle2} busy={busy} onPress={save} /></View> : null}
    </>
  );
}

/* ───────── Step 2: OTP → compliance certificate ───────── */

function ConnectStep({ status, onConnected, onError }: { status: ZatcaStatus; onConnected: (s: ZatcaStatus) => void; onError: (e: unknown) => void }) {
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  if (status.complianceIssuedAt) {
    return (
      <>
        <Heading title="Connected to ZATCA" />
        <Card>
          <InfoRow label="Compliance certificate" value={`Issued ${ymdText(riyadhYmd(status.complianceIssuedAt))}`} />
          <InfoRow label="Solution unit" value={status.egs.commonName ?? '—'} />
          <InfoRow label="Environment" value={status.environment} last />
        </Card>
      </>
    );
  }
  if (status.status === 'NotStarted') return <Notice tone="info" title="Save the business details first" text="Step 1 has to be saved before ZATCA can be connected." />;
  const sandbox = status.environment === 'Sandbox';
  const connect = async () => {
    setBusy(true);
    try { onConnected(await zatcaApi.connect(otp)); setOtp(''); } catch (e) { onError(e); } finally { setBusy(false); }
  };
  return (
    <Section icon={KeyRound} tone="coral" title="Connect with a one-time password">
      {sandbox ? (
        <Numbered n={1}>The sandbox needs no Fatoora login. ZATCA’s developer portal uses <Text style={[st.strong, MONO]}>123345</Text> as its test OTP.</Numbered>
      ) : (
        <>
          <Numbered n={1}>
            Log in to <Text style={st.link} onPress={() => Linking.openURL('https://fatoora.zatca.gov.sa').catch(() => {})}>fatoora.zatca.gov.sa</Text> with the company’s ZATCA account{status.environment === 'Simulation' ? ' and switch to the simulation portal' : ''}.
          </Numbered>
          <Numbered n={2}>Choose <Text style={st.strong}>Onboard new solution unit/device</Text> and generate an OTP. It is valid for 1 hour.</Numbered>
        </>
      )}
      <Numbered n={sandbox ? 2 : 3}>Enter it below. The server makes its private key and certificate request and sends it to ZATCA.</Numbered>
      <View>
        <Label>One-time password</Label>
        <TextInput
          value={otp}
          onChangeText={(t) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          placeholder="••••••"
          placeholderTextColor={C.faint}
          style={[st.otp, MONO, NO_OUTLINE]}
          accessibilityLabel="One-time password"
        />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <BigButton label="Connect to ZATCA" icon={PlugZap} busy={busy} disabled={otp.length !== 6 || !status.encryptionKeyConfigured} onPress={connect} />
      </View>
      {status.lastError ? <Notice tone="bad" title={`Last attempt failed${status.lastErrorAt ? ` · ${ymdText(riyadhYmd(status.lastErrorAt))}` : ''}`} text={status.lastError} /> : null}
    </Section>
  );
}

/* ───────── Step 3: compliance checks ───────── */

function ChecksStep({ status, onDone, onError }: { status: ZatcaStatus; onDone: (s: ZatcaStatus) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const types = status.profile.invoiceTypes ?? '1000';
  const required = [
    ...(types[0] === '1' ? ['Standard invoice', 'Standard credit note', 'Standard debit note'] : []),
    ...(types[1] === '1' ? ['Simplified invoice', 'Simplified credit note', 'Simplified debit note'] : []),
  ];
  const results = new Map((status.complianceChecks ?? []).map((c) => [c.documentType, c]));
  const run = async () => { setBusy(true); try { onDone(await zatcaApi.runChecks()); } catch (e) { onError(e); } finally { setBusy(false); } };
  const canRun = status.status === 'ComplianceIssued' || status.status === 'ComplianceChecked';
  return (
    <>
      <Heading title="ZATCA compliance checks" />
      <Card style={{ paddingVertical: 4 }}>
        {required.map((doc, i) => {
          const r = results.get(doc);
          return (
            <View key={doc}>
              <InfoRow label={doc} value={r ? (r.passed ? 'Passed' : 'Failed') : 'Waiting'} last={i === required.length - 1 && !(r && !r.passed && r.messages?.length)} />
              {r && !r.passed && r.messages?.length ? <Text style={[f.hint, { color: C.bad, marginTop: -4, marginBottom: 8 }]}>{r.messages.join('\n')}</Text> : null}
            </View>
          );
        })}
      </Card>
      <Text style={f.hint}>A signed sample of each document type is sent to ZATCA, which checks the format, the signature and the QR. This runs by itself right after connecting.</Text>
      {canRun ? (
        <View style={{ flexDirection: 'row' }}>
          <BigButton label={status.complianceChecks?.length ? 'Run the checks again' : 'Run the checks'} icon={ClipboardCheck} ghost={status.status === 'ComplianceChecked'} busy={busy} onPress={run} />
        </View>
      ) : null}
    </>
  );
}

/* ───────── Step 4: production certificate ───────── */

function LiveStep({ status, onActivated, onError }: { status: ZatcaStatus; onActivated: (s: ZatcaStatus) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const isTest = status.environment !== 'Production';
  const testHint = <Text style={f.hint}>{status.environment} is a test: your invoices are not sent to ZATCA. To go live, reset the connection, choose Production and connect with a new OTP from the main Fatoora portal.</Text>;
  if (status.status === 'Active') {
    return (
      <>
        <Heading title={status.environment === 'Production' ? 'Live with ZATCA' : `Certified in ${status.environment}`} />
        <Card>
          <InfoRow label={isTest ? 'Test certificate' : 'Production certificate'} value={status.productionIssuedAt ? ymdText(riyadhYmd(status.productionIssuedAt)) : '—'} />
          <InfoRow label="Expires" value={status.certificateExpiresAt ? ymdText(riyadhYmd(status.certificateExpiresAt)) : '—'} />
          <InfoRow label="Invoices signed" value={String(status.invoicesIssued)} last />
        </Card>
        {isTest ? testHint : null}
      </>
    );
  }
  const go = async () => { setBusy(true); try { onActivated(await zatcaApi.activate()); } catch (e) { onError(e); } finally { setBusy(false); } };
  return (
    <Section icon={Rocket} tone="green" title={isTest ? 'Request the test certificate' : 'Request the production certificate'}>
      <Text style={st.text}>{isTest ? 'Optional: rehearses the last step of going live. Passing the compliance checks is enough.' : 'After ZATCA accepts the sample invoices, this asks for the certificate every live invoice is signed with.'}</Text>
      {isTest ? testHint : null}
      <View style={{ flexDirection: 'row' }}>
        <BigButton label="Request certificate" icon={Rocket} busy={busy} disabled={status.status !== 'ComplianceChecked'} onPress={go} />
      </View>
      {status.status !== 'ComplianceChecked' ? <Text style={f.hint}>Opens once the compliance checks have passed.</Text> : null}
    </Section>
  );
}

/* ───────── Reset ───────── */

function ResetSheet({ visible, live, onClose, onDone, onError }: { visible: boolean; live: boolean; onClose: () => void; onDone: (s: ZatcaStatus) => void; onError: (e: unknown) => void }) {
  const insets = useSafeAreaInsets();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { onDone(await zatcaApi.reset()); setTyped(''); } catch (e) { onError(e); } finally { setBusy(false); } };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onClose} />
        <View style={[f.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={f.grab} />
          <Text style={f.sheetTitle}>Reset the ZATCA connection?</Text>
          <Text style={f.sheetText}>
            {live ? brandText('This company is live with ZATCA — only the Mercon team can reset a live production connection.') : 'The key and certificates are deleted and the connection starts again from step 2. Business details and the invoice counter are kept.'}
          </Text>
          <Label>Type RESET to confirm</Label>
          <TextInput value={typed} onChangeText={(t) => setTyped(t.toUpperCase())} autoCapitalize="characters" placeholder="RESET" placeholderTextColor={C.faint} style={[st.otp, { letterSpacing: 4 }, NO_OUTLINE]} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <BigButton label="Cancel" ghost onPress={onClose} />
            <BigButton label="Reset" icon={RotateCcw} busy={busy} disabled={typed !== 'RESET'} onPress={go} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ───────── Bits ───────── */

function Field({ label, value, onChange, error, disabled, placeholder, maxLength, numeric, rtl, caps }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean; placeholder?: string; maxLength?: number; numeric?: boolean; rtl?: boolean; caps?: boolean;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Label tone={error ? 'bad' : undefined}>{label}</Label>
      <View style={[f.field, error ? f.fieldWarn : null, disabled && { opacity: 0.6 }]}>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(numeric ? t.replace(/\D/g, '') : caps ? t.toUpperCase() : t)}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={C.faint}
          keyboardType={numeric ? 'number-pad' : 'default'}
          maxLength={maxLength ?? (caps ? 8 : undefined)}
          autoCapitalize={caps ? 'characters' : 'sentences'}
          style={[f.input, { fontSize: 15, fontWeight: '600' }, rtl && { textAlign: 'right', writingDirection: 'rtl' }, numeric && MONO, NO_OUTLINE]}
          accessibilityLabel={label}
        />
      </View>
      {error ? <Text style={f.warn}>{error}</Text> : null}
    </View>
  );
}

function Choice<T extends string>({ options, value, onChange, disabled }: { options: { value: T; title: string; desc: string }[]; value: T; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <TouchableOpacity key={o.value} disabled={disabled} onPress={() => { tap(); onChange(o.value); }} style={[st.choice, on && st.choiceOn, disabled && !on && { opacity: 0.5 }]} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }}>
            <View style={[st.radio, on && st.radioOn]}>{on ? <View style={st.radioDot} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Text style={st.choiceTitle}>{o.title}</Text>
              <Text style={f.hint}>{o.desc}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Numbered({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={st.num}><Text style={st.numText}>{n}</Text></View>
      <Text style={[st.text, { flex: 1 }]}>{children}</Text>
    </View>
  );
}

const NOTICE = { info: { bg: '#E6F1FB', fg: '#185FA5' }, warn: { bg: '#FAEEDA', fg: '#854F0B' }, bad: { bg: '#FCEBEB', fg: '#A32D2D' } };
function Notice({ tone, title, text }: { tone: keyof typeof NOTICE; title: string; text: string }) {
  const t = NOTICE[tone];
  return (
    <View style={[st.notice, { backgroundColor: t.bg }]}>
      <Text style={[st.noticeTitle, { color: t.fg }]}>{title}</Text>
      <Text style={[st.noticeText, { color: t.fg }]}>{text}</Text>
    </View>
  );
}

function Blocked({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
      <View style={st.logo}><Icon size={22} color={C.brand} /></View>
      <Text style={st.title}>{title}</Text>
      <Text style={[f.hint, { textAlign: 'center' }]}>{text}</Text>
    </Card>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16.5, fontWeight: '800', color: C.ink },
  steps: { flexDirection: 'row', gap: 6 },
  step: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 8, borderRadius: 12 },
  stepOn: { backgroundColor: C.field },
  stepDot: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  stepDone: { backgroundColor: C.ok, borderColor: C.ok },
  stepCurrent: { backgroundColor: C.brand, borderColor: C.brand },
  stepNum: { fontSize: 11.5, fontWeight: '800', color: C.sub },
  stepText: { fontSize: 11, fontWeight: '700', color: C.sub, textAlign: 'center' },
  row2: { flexDirection: 'row', gap: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, padding: 12 },
  choiceOn: { borderColor: C.brand, backgroundColor: '#FFF8F6' },
  choiceTitle: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.brand },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.brand },
  num: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { fontSize: 12, fontWeight: '800', color: C.brand },
  text: { fontSize: 14, color: C.text, lineHeight: 20 },
  strong: { fontWeight: '800', color: C.ink },
  link: { fontWeight: '800', color: C.brand, textDecorationLine: 'underline' },
  otp: { backgroundColor: C.field, borderRadius: 12, fontSize: 24, fontWeight: '800', textAlign: 'center', letterSpacing: 10, paddingVertical: 12, color: C.ink },
  notice: { borderRadius: 14, padding: 12, gap: 3 },
  noticeTitle: { fontSize: 13.5, fontWeight: '800' },
  noticeText: { fontSize: 13, fontWeight: '500', lineHeight: 18 },
  reset: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#FCEBEB', minHeight: 48 },
  resetText: { color: '#B42318', fontSize: 14.5, fontWeight: '800' },
});
