/**
 * The Quotations ⋯ menu, as a bottom sheet. Export comes first — the open
 * company's shown rates as a PDF or Excel (rates only, for the customer, or
 * with driver pay for us), or every company as one Excel file with a sheet
 * per company. The one destructive tool, "Remove driver payouts…", sits apart
 * at the bottom under "Manage" so it is never the first thing tapped. It opens
 * once this sheet has slid away — iOS will not present two modals at once.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, FileSpreadsheet, FileText, UserX, type LucideIcon } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { shareQuotationExcel, shareQuotationPdf } from '../services/quotationPdf';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

const INK = '#3E3C3D';
const MUTED = '#6B6B76';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The open company and the rates shown for it (search, pills and filters applied); null on the companies page. */
  company: { id: string; name: string; ids: string[]; total: number } | null;
  /** How many companies and quotations there are in all. */
  allCompanies: number;
  allQuotations: number;
  onRemovePayouts: () => void;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function QuotationsMoreSheet({ visible, onClose, company, allCompanies, allQuotations, onRemovePayouts }: Props) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, job: () => Promise<void>) => {
    if (busy) return;
    Haptics.selectionAsync().catch(() => {});
    setBusy(key);
    try {
      await job();
      onClose();
    } catch (e) {
      haptics.error(); Alert.alert('Could not make the file', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const shown = company ? (company.ids.length === company.total ? `All ${plural(company.ids.length, 'rate')}` : `These ${plural(company.ids.length, 'rate')}`) : '';
  // When every rate of the company is shown, send no ids: the file is "all of them".
  const ids = company && company.ids.length !== company.total ? company.ids : undefined;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={busy ? undefined : onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.handle} />
        <Text style={s.title}>{company ? company.name : 'Quotations'}</Text>

        {company && company.ids.length > 0 ? (
          <>
            <Text style={s.section}>Send to the customer · {shown.toLowerCase()}</Text>
            <View style={s.group}>
              <Item Icon={FileText} label="PDF rate sheet" sub="Rates and validity, no driver pay" busy={busy === 'pdf'}
                onPress={() => run('pdf', () => shareQuotationPdf({ customerId: company.id, ids: company.ids }, `rates-${company.name}`))} />
              <Item Icon={FileSpreadsheet} label="Excel rate sheet" sub="Same rates as a spreadsheet, no driver pay" busy={busy === 'xls'}
                onPress={() => run('xls', () => shareQuotationExcel({ customerId: company.id, ids, driverPay: false }, `rates-${company.name}`))} />
            </View>
            <Text style={s.section}>For our team</Text>
            <View style={s.group}>
              <Item Icon={FileSpreadsheet} label="Excel with driver pay" sub={`${shown} with driver pay and status`} busy={busy === 'xls-pay'}
                onPress={() => run('xls-pay', () => shareQuotationExcel({ customerId: company.id, ids, driverPay: true }, `quotations-${company.name}`))} />
            </View>
          </>
        ) : null}

        {allQuotations > 0 ? (
          <>
            <Text style={s.section}>All companies · one Excel file, a sheet per company</Text>
            <View style={s.group}>
              <Item Icon={FileSpreadsheet} label="Every quotation, with driver pay" sub={`${plural(allCompanies, 'company', 'companies')} · ${plural(allQuotations, 'quotation')}`} busy={busy === 'all-pay'}
                onPress={() => run('all-pay', () => shareQuotationExcel({ driverPay: true }, 'quotations-all-companies'))} />
              <Item Icon={FileSpreadsheet} label="Every quotation, rates only" sub="No driver pay" busy={busy === 'all'}
                onPress={() => run('all', () => shareQuotationExcel({ driverPay: false }, 'rates-all-companies'))} />
            </View>
          </>
        ) : null}

        <Text style={s.section}>Manage</Text>
        <View style={s.group}>
          <Item Icon={UserX} label="Remove driver payouts…" sub="Clear driver pay on a company’s quotations" danger
            onPress={() => { if (busy) return; onClose(); setTimeout(onRemovePayouts, 400); }} />
        </View>
      </View>
    </Modal>
  );
}

function Item({ Icon, label, sub, onPress, busy, danger }: { Icon: LucideIcon; label: string; sub: string; onPress: () => void; busy?: boolean; danger?: boolean }) {
  const tint = danger ? Colors.danger : INK;
  return (
    <TouchableOpacity style={s.item} activeOpacity={0.7} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[s.icon, danger && s.iconDanger]}><Icon size={18} color={tint} strokeWidth={2.2} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.label, danger && { color: Colors.danger }]} numberOfLines={1}>{label}</Text>
        <Text style={s.sub} numberOfLines={1}>{sub}</Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={INK} /> : <ChevronRight size={16} color={MUTED} strokeWidth={2.2} />}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  sheet: { maxHeight: '88%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 8, gap: 8 },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#DCDCE0' },
  title: { fontSize: 18, fontWeight: '800', color: INK, paddingTop: 4 },
  section: { fontSize: 12, fontWeight: '700', color: MUTED, letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 8 },
  group: { borderRadius: 14, backgroundColor: '#F7F7F8', overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E4E4E8' },
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  iconDanger: { backgroundColor: '#FDECEC' },
  label: { fontSize: 15, fontWeight: '600', color: INK },
  sub: { fontSize: 12.5, color: MUTED, marginTop: 1 },
});
