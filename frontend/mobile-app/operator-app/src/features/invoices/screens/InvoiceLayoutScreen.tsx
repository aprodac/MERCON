/**
 * Route: /invoice-layout — how the printed tax invoice looks (Admin). The company's own letterhead
 * artwork for the top and bottom of the page and its stamp (photos or scans, uploaded from the
 * phone), and the Arabic name, address, phone, e-mail and website printed when there is no
 * artwork. "Preview" opens the newest invoice as a PDF in this layout. Bank details come from the
 * bank accounts set up under Finance; C.R and VAT numbers from Settings.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Eye, ImagePlus, Image as ImageIcon, Landmark, Lock, Save, Stamp, X } from 'lucide-react-native';
import { api } from '@mercon/mobile-shared/lib/api';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { choosePhoto } from '@mercon/mobile-shared/lib/camera';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { tap } from '../../trips/create/components/ui';
import { C, FormHeader, Section, TextField, f } from '../../costs/formUi';
import { costsApi } from '../../costs/costsApi';
import { financeApi } from '../../finance/financeApi';
import { BigButton, Card } from '../../finance/financeUi';

interface Letterhead {
  invoiceHeaderUrl: string | null;
  invoiceFooterUrl: string | null;
  invoiceStampUrl: string | null;
  companyNameAr: string | null;
  companyAddress: string | null;
  companyPhone: string | null;
  companyEmail: string | null;
  companyWebsite: string | null;
  companyLegalName?: string;
  vatNumber?: string | null;
  crNumber?: string | null;
}
type ImageKey = 'invoiceHeaderUrl' | 'invoiceFooterUrl' | 'invoiceStampUrl';

export default function InvoiceLayoutScreen() {
  const router = useRouter();
  const { role } = useAuth();
  const q = useQuery({ queryKey: ['settings', 'letterhead'], queryFn: async () => (await api.get('/settings')).data.data as Letterhead });

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <FormHeader title="Invoice layout" sub="How the printed tax invoice looks" onBack={() => router.back()} />
      {role !== 'Admin' ? (
        <View style={[st.page, { padding: 12 }]}>
          <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
            <Lock size={22} color={C.brand} />
            <Text style={st.title}>Admins only</Text>
            <Text style={[f.hint, { textAlign: 'center' }]}>Ask your Admin to change the invoice letterhead.</Text>
          </Card>
        </View>
      ) : q.data ? (
        <LayoutForm key="form" initial={q.data} />
      ) : (
        <View style={[st.page, { alignItems: 'center', justifyContent: 'center' }]}>{q.isError ? <Text style={f.hint}>Couldn’t load the settings.</Text> : <ActivityIndicator color={C.brand} />}</View>
      )}
    </SafeAreaView>
  );
}

function LayoutForm({ initial }: { initial: Letterhead }) {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [v, setV] = useState<Letterhead>(initial);
  const [uploading, setUploading] = useState<ImageKey | null>(null);
  const [busy, setBusy] = useState<null | 'save' | 'preview'>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const set = (k: keyof Letterhead) => (val: string) => setV((x) => ({ ...x, [k]: val }));

  const pick = async (key: ImageKey) => {
    tap();
    const photo = await choosePhoto().catch(() => null);
    if (!photo) return;
    setUploading(key);
    try {
      const url = await costsApi.uploadReceipt(photo);
      setV((x) => ({ ...x, [key]: url }));
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setUploading(null);
    }
  };

  const save = async (): Promise<boolean> => {
    setBusy('save');
    try {
      const body = {
        invoiceHeaderUrl: v.invoiceHeaderUrl ?? '', invoiceFooterUrl: v.invoiceFooterUrl ?? '', invoiceStampUrl: v.invoiceStampUrl ?? '',
        companyNameAr: v.companyNameAr ?? '', companyAddress: v.companyAddress ?? '', companyPhone: v.companyPhone ?? '',
        companyEmail: v.companyEmail ?? '', companyWebsite: v.companyWebsite ?? '',
      };
      await api.put('/settings/invoice-letterhead', body);
      qc.invalidateQueries({ queryKey: ['settings'] });
      setToast({ text: 'Invoice layout saved' });
      return true;
    } catch (e: any) {
      setToast({ text: e?.response?.data?.error?.message ?? 'Could not save', error: true });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const preview = async () => {
    if (!(await save())) return;
    setBusy('preview');
    try {
      const [latest] = await financeApi.invoices({ status: 'all' });
      if (!latest) { setToast({ text: 'Make an invoice first — the preview uses the newest one', error: true }); return; }
      await financeApi.shareTaxInvoicePdf(latest.id, latest.ref_id);
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const slot = (key: ImageKey, label: string, hint: string, tall?: boolean) => {
    const url = v[key];
    return (
      <View style={{ gap: 6 }}>
        <Text style={f.label}>{label}</Text>
        {url ? (
          <View style={[st.preview, tall && { height: 140 }]}>
            <Image source={{ uri: resolveMediaUrl(url) ?? undefined }} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityLabel={label} />
            <TouchableOpacity style={st.remove} onPress={() => { tap(); setV((x) => ({ ...x, [key]: null })); }} hitSlop={8} accessibilityLabel={`Remove ${label}`}><X size={15} color={C.sub} /></TouchableOpacity>
          </View>
        ) : null}
        <TouchableOpacity style={st.upload} onPress={() => pick(key)} disabled={uploading !== null} accessibilityRole="button">
          {uploading === key ? <ActivityIndicator color={C.brand} /> : <ImagePlus size={18} color={C.brand} />}
          <View style={{ flex: 1 }}>
            <Text style={st.uploadTitle}>{url ? 'Replace' : 'Upload'}</Text>
            <Text style={f.hint}>{hint}</Text>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={st.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[st.body, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <Section icon={ImageIcon} tone="coral" title="Letterhead artwork">
          {slot('invoiceHeaderUrl', 'Top of the page', 'Logo, names, C.R / VAT line — a wide strip (crop a scan of your letterhead)')}
          {slot('invoiceFooterUrl', 'Bottom of the page', 'Address, phones, website — a wide strip')}
          <Text style={f.hint}>Without artwork, the logo, names and the details below are printed instead.</Text>
        </Section>
        <Section icon={Stamp} tone="violet" title="Stamp">
          {slot('invoiceStampUrl', 'Company stamp', 'Printed in the “Approved By” box', true)}
        </Section>
        <Section icon={Building2} tone="blue" title="Printed details">
          <TextField label="Company name in Arabic" value={v.companyNameAr ?? ''} onChange={set('companyNameAr')} placeholder="شركة ميركون للخدمات اللوجستية" />
          <TextField label="Address" value={v.companyAddress ?? ''} onChange={set('companyAddress')} placeholder="Building No. 4326, Ibn Al Ameed, Al Sulay Dist., Riyadh" multiline />
          <TextField label="Phone" value={v.companyPhone ?? ''} onChange={set('companyPhone')} placeholder="+966 54 451 4848" />
          <TextField label="E-mail" value={v.companyEmail ?? ''} onChange={set('companyEmail')} placeholder="sales@…" />
          <TextField label="Website" value={v.companyWebsite ?? ''} onChange={set('companyWebsite')} placeholder="www.…" />
          <Text style={f.hint}>{`English name, C.R and VAT come from Settings: ${initial.companyLegalName ?? '—'} · C.R ${initial.crNumber ?? '—'} · VAT ${initial.vatNumber ?? '—'}.`}</Text>
        </Section>
        <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Landmark size={18} color={C.sub} />
          <Text style={[f.hint, { flex: 1, marginTop: 0 }]}>Bank details on the invoice are the company’s bank accounts (Finance → Bank accounts on the web): name, account number and IBAN.</Text>
        </Card>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <BigButton label="Preview PDF" icon={Eye} ghost busy={busy === 'preview'} onPress={preview} />
          <BigButton label="Save" icon={Save} busy={busy === 'save'} onPress={() => { void save(); }} />
        </View>
      </ScrollView>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 12 },
  title: { fontSize: 16.5, fontWeight: '800', color: C.ink },
  preview: { height: 70, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  remove: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#F5B5A8', backgroundColor: '#FFF8F6', padding: 12 },
  uploadTitle: { fontSize: 14.5, fontWeight: '800', color: C.ink },
});
